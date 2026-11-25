// 项目数据彻底删除 CLI 执行面（上游 v4 B2-b 移植，v4/storage/sessionData/*）。
// measure 汇总附属后代；purge 运行中/被引用整棵保留；先删文件再删行；失败可重试。
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  measureSessionDataWith,
  purgeSessionDataWith,
  type SessionDataHost,
} from "../src/acode-protocol-v4/session-data/index.js";
import type { SessionId } from "@acode/contracts";

function host(overrides: {
  trees?: Map<string, string[]>;
  referrers?: Map<string, string[]>;
  busy?: Set<string>;
  sizes?: Map<string, number>;
  failRemove?: Set<string>;
}): {
  host: SessionDataHost;
  purged: string[];
  removed: string[];
  forgotten: string[];
  released: string[];
} {
  const purged: string[] = [];
  const removed: string[] = [];
  const forgotten: string[] = [];
  const released: string[] = [];
  const trees = overrides.trees ?? new Map();
  const sizes = overrides.sizes ?? new Map();
  return {
    host: {
      store: {
        listOwnedSessionTrees: async (ids) =>
          new Map(ids.map((id) => [id, (trees.get(id) ?? []) as SessionId[]])),
        listArtifactReferrers: async () =>
          new Map(
            [...(overrides.referrers ?? new Map())].map(([k, v]) => [
              k as SessionId,
              v as SessionId[],
            ]),
          ),
        purgeSessions: async (ids) => {
          purged.push(...ids);
        },
      },
      files: {
        measureSession: async (id) => sizes.get(id) ?? 0,
        removeSession: async (id) => {
          if (overrides.failRemove?.has(id)) throw Object.assign(new Error("EACCES"), { code: "EACCES" });
          removed.push(id);
          return sizes.get(id) ?? 0;
        },
        measureMemory: async () => 7,
        removeMemory: async () => 7,
      },
      residency: (id) => (overrides.busy?.has(id) ? "busy" : "idle"),
      release: async (id) => {
        released.push(id);
      },
      forgetIndexed: (id) => {
        forgotten.push(id);
      },
    },
    purged,
    removed,
    forgotten,
    released,
  };
}

describe("session data measure/purge", () => {
  it("measure 汇总根与附属后代的文件字节；目录记忆单独测", async () => {
    const h = host({
      trees: new Map([["root", ["root", "child"]]]),
      sizes: new Map([["root", 10], ["child", 5]]),
    });
    const result = await measureSessionDataWith(h.host, {
      sessionIds: ["root"],
      directories: [{ workspacePath: "/work/a" }],
    });
    assert.deepEqual(result.sessions, [{ sessionId: "root", bytes: 15 }]);
    assert.deepEqual(result.memory, [{ workspacePath: "/work/a", bytes: 7 }]);
  });

  it("purge：运行中整棵保留；先删文件再删行再 forget；释放空闲驻留", async () => {
    const h = host({
      trees: new Map([
        ["live", ["live", "live-child"]],
        ["dead", ["dead"]],
      ]),
      busy: new Set(["live-child"]),
      sizes: new Map([["dead", 42]]),
    });
    const result = await purgeSessionDataWith(h.host, {
      sessionIds: ["live", "dead"],
      directories: [],
    });
    assert.deepEqual(result.kept, [{ sessionId: "live", reason: "running" }]);
    assert.deepEqual(result.deleted, [{ sessionId: "dead", bytes: 42 }]);
    assert.deepEqual(h.purged, ["dead"]);
    assert.deepEqual(h.removed, ["dead"]);
    assert.deepEqual(h.forgotten, ["dead"]);
    assert.deepEqual(h.released, ["dead"]);
  });

  it("purge：附件被范围外会话引用的树整棵保留（含传递引用）", async () => {
    const h = host({
      trees: new Map([
        ["source", ["source"]],
        ["fork", ["fork"]],
      ]),
      // fork（不在删除范围）引用 source 的附件
      referrers: new Map([["source", ["fork"]]]),
    });
    const result = await purgeSessionDataWith(h.host, {
      sessionIds: ["source"],
      directories: [],
    });
    assert.deepEqual(result.kept, [{ sessionId: "source", reason: "referenced" }]);
    assert.deepEqual(h.purged, []);
  });

  it("purge：文件删除失败不删行不 forget，记入 failed 可重试", async () => {
    const h = host({
      trees: new Map([["root", ["root"]]]),
      failRemove: new Set(["root"]),
    });
    const result = await purgeSessionDataWith(h.host, {
      sessionIds: ["root"],
      directories: [],
    });
    assert.equal(result.deleted.length, 0);
    assert.deepEqual(result.failed, [{ sessionId: "root", code: "EACCES" }]);
    assert.deepEqual(h.purged, []);
    assert.deepEqual(h.forgotten, []);
  });

  it("purge：库里已不存在的根按自身 ID 清理残留文件（0 字节成功）", async () => {
    const h = host({ trees: new Map() });
    const result = await purgeSessionDataWith(h.host, {
      sessionIds: ["ghost"],
      directories: [],
    });
    assert.deepEqual(result.deleted, [{ sessionId: "ghost", bytes: 0 }]);
    assert.deepEqual(h.purged, ["ghost"]);
  });
});