// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；B1-d 会话镜像（§17.5）：按会话共享，delta 应用与字节预算。
import {
  applyConversationDeltas,
  type ConversationRow,
  type ConversationSnapshot,
  type ConversationTopicFrame,
  type ConversationTopicWireCandidate,
} from "@acode/shared/acode-protocol-v4";
import {
  SESSION_EVENT_MAX_BYTES,
  SESSION_MIRROR_MAX_BYTES,
  isExtensionAnswerableInteraction,
  type SessionConversationEvent,
  type SessionInteractionsEvent,
  type SessionRowsEvent,
} from "@acode/shared/extension-host";
import type { ServiceLogger } from "#src/logger/serviceLogger.js";
import {
  jsonBytes,
  resetEvent,
  type SessionReadMirror,
  type SessionReadRegistration,
} from "#src/extensions/sessionReadsTypes.js";

// 镜像的投影逻辑：帧 → 行事件/状态/交互，只推真实变化。连接与订阅生命周期在 sessionReads.ts。

export interface SessionMirrorDeps {
  logger: Pick<ServiceLogger, "debug" | "info" | "warn">;
  /** 帧序号断档或组装失败时重同步；连接已释放时静默。 */
  resync(mirror: SessionReadMirror, reason: string): void;
  /** 镜像不可恢复（订阅/重同步失败）：以 unavailable 结束全部登记并释放。 */
  failMirror(mirror: SessionReadMirror, reason: string): void;
}

export interface SessionMirrorRuntime {
  deliver(mirror: SessionReadMirror, kind: SessionReadRegistration["kind"], event: unknown, only?: SessionReadRegistration): void;
  deliverRows(mirror: SessionReadMirror, event: SessionRowsEvent, only?: SessionReadRegistration): void;
  stateOf(mirror: SessionReadMirror, snapshot: ConversationSnapshot): SessionConversationEvent;
  interactionsOf(mirror: SessionReadMirror, snapshot: ConversationSnapshot): SessionInteractionsEvent;
  /** 新登记挂上已有快照时先收当前值。 */
  deliverCurrent(mirror: SessionReadMirror, registration: SessionReadRegistration): void;
  acceptWire(mirror: SessionReadMirror, wire: ConversationTopicWireCandidate): void;
}

export function createSessionMirrorRuntime(deps: SessionMirrorDeps): SessionMirrorRuntime {
  const { logger } = deps;

  const deliver: SessionMirrorRuntime["deliver"] = (mirror, kind, event, only) => {
    for (const registration of only ? [only] : mirror.registrations) {
      if (registration.kind !== kind || registration.disposed) continue;
      (registration.listener as (event: unknown) => void)(event);
    }
  };

  /** 行事件超过单个事件上限时改推 stale，插件用 readRows 补读。 */
  const deliverRows: SessionMirrorRuntime["deliverRows"] = (mirror, event, only) => {
    const sized =
      jsonBytes(event) > SESSION_EVENT_MAX_BYTES
        ? { kind: "stale" as const, logEpoch: event.logEpoch, revision: event.revision }
        : event;
    deliver(mirror, "rows", sized, only);
    logger.debug(
      undefined,
      `session rows ${sized.kind} session=${mirror.target.sessionId} rows=${
        sized.kind === "reset"
          ? sized.rows.length
          : sized.kind === "rows"
            ? sized.upserted.length
            : 0
      }`,
    );
  };

  const stateOf: SessionMirrorRuntime["stateOf"] = (mirror, snapshot) => ({
    sessionId: mirror.target.sessionId,
    logEpoch: snapshot.logEpoch,
    revision: snapshot.revision,
    phase: snapshot.control.phase,
  });

  /** 交互投影：只留工具审批与提问（§17.12）；Hook 信任审查与插件安装确认不给插件看。 */
  const interactionsOf: SessionMirrorRuntime["interactionsOf"] = (mirror, snapshot) => ({
    sessionId: mirror.target.sessionId,
    logEpoch: snapshot.logEpoch,
    revision: snapshot.revision,
    mode: snapshot.config.mode,
    interactions: snapshot.pendingInteractions.filter((interaction) =>
      isExtensionAnswerableInteraction(interaction.kind),
    ),
  });

  const publishState = (mirror: SessionReadMirror, snapshot: ConversationSnapshot) => {
    const state = stateOf(mirror, snapshot);
    const key = `${state.logEpoch}\0${state.revision}\0${state.phase}`;
    if (key !== mirror.stateKey) {
      mirror.stateKey = key;
      deliver(mirror, "conversation", state);
    }
    const interactions = interactionsOf(mirror, snapshot);
    const interactionsKey = JSON.stringify([interactions.mode, interactions.interactions]);
    if (interactionsKey === mirror.interactionsKey) return;
    mirror.interactionsKey = interactionsKey;
    deliver(mirror, "interactions", interactions);
  };

  /** 按窗口里各行的 JSON 字节控制镜像大小：超过预算时从最旧的行丢起（仍可经 readRows 读到）。 */
  const fitBudget = (
    mirror: SessionReadMirror,
    snapshot: ConversationSnapshot,
    changed?: Set<number>,
  ): ConversationSnapshot => {
    if (!changed) {
      mirror.rowBytes.clear();
      mirror.totalBytes = 0;
    }
    for (const row of snapshot.rows.window) {
      if (changed && !changed.has(row.rowId)) continue;
      const bytes = jsonBytes(row);
      mirror.totalBytes += bytes - (mirror.rowBytes.get(row.rowId) ?? 0);
      mirror.rowBytes.set(row.rowId, bytes);
    }
    let drop = 0;
    const window = snapshot.rows.window;
    while (mirror.totalBytes > SESSION_MIRROR_MAX_BYTES && drop < window.length - 1) {
      const row = window[drop]!;
      mirror.totalBytes -= mirror.rowBytes.get(row.rowId) ?? 0;
      mirror.rowBytes.delete(row.rowId);
      drop += 1;
    }
    if (drop === 0) return snapshot;
    logger.debug(undefined, `session mirror trimmed session=${mirror.target.sessionId} rows=${drop}`);
    return { ...snapshot, rows: { ...snapshot.rows, window: window.slice(drop) } };
  };

  const applyFrame = (mirror: SessionReadMirror, frame: ConversationTopicFrame) => {
    if (frame.payload.kind === "snapshot") {
      const next = frame.payload.snapshot;
      if (next.sessionId !== mirror.target.sessionId) return;
      mirror.subscriptionId ??= frame.subscriptionId;
      mirror.phase = "live";
      const snapshot = fitBudget(mirror, next);
      mirror.snapshot = snapshot;
      deliverRows(mirror, resetEvent(snapshot));
      publishState(mirror, snapshot);
      return;
    }
    // 重同步期间的增量跟不上镜像水位，等下一个 snapshot。
    const current = mirror.snapshot;
    if (mirror.phase !== "live" || !current) return;
    if (frame.fromSeq !== current.seq || frame.toSeq <= frame.fromSeq) {
      deps.resync(mirror, "sequence gap");
      return;
    }
    const changed = new Set<number>();
    let removed = false;
    for (const delta of frame.payload.deltas) {
      if (delta.op === "row.appended" || delta.op === "row.upserted") changed.add(delta.row.rowId);
      else if (delta.op === "row.delta") changed.add(delta.rowId);
      else if (delta.op === "row.removed") removed = true;
    }
    const applied = { ...applyConversationDeltas(current, frame.payload.deltas), seq: frame.toSeq };
    const snapshot = fitBudget(mirror, applied, removed ? undefined : changed);
    mirror.snapshot = snapshot;
    if (removed) {
      // 行被删除（回退、压缩改写）：不单独推删除，整窗 reset。
      deliverRows(mirror, resetEvent(snapshot));
    } else if (changed.size > 0) {
      const upserted: ConversationRow[] = snapshot.rows.window.filter((row) =>
        changed.has(row.rowId),
      );
      if (upserted.length > 0)
        deliverRows(mirror, {
          kind: "rows",
          logEpoch: snapshot.logEpoch,
          revision: snapshot.revision,
          upserted,
        });
    }
    publishState(mirror, snapshot);
  };

  const acceptWire: SessionMirrorRuntime["acceptWire"] = (mirror, wire) => {
    if (mirror.phase === "closed") return;
    if (mirror.subscriptionId && wire.subscriptionId !== mirror.subscriptionId) return;
    for (const event of mirror.assembler.accept(wire)) {
      if (event.kind === "fault") {
        logger.warn(
          undefined,
          `session mirror frame rejected session=${mirror.target.sessionId} reason=${event.fault.reasonCode}`,
        );
        deps.resync(mirror, "assembly fault");
        return;
      }
      applyFrame(mirror, event.frame);
    }
  };

  const deliverCurrent: SessionMirrorRuntime["deliverCurrent"] = (mirror, registration) => {
    const snapshot = mirror.snapshot;
    if (!snapshot || (mirror.phase !== "live" && mirror.phase !== "resyncing")) return;
    if (registration.kind === "rows") deliverRows(mirror, resetEvent(snapshot), registration);
    else if (registration.kind === "interactions")
      deliver(mirror, "interactions", interactionsOf(mirror, snapshot), registration);
    else deliver(mirror, "conversation", stateOf(mirror, snapshot), registration);
  };

  return { deliver, deliverRows, stateOf, interactionsOf, deliverCurrent, acceptWire };
}
