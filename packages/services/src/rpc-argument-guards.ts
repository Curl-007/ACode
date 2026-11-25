// RPC descriptor 参数校验共用小工具（ARCH-01 迁移门禁：每个 wire 方法必须登记校验器）。
// 只做形状级守卫（参数个数/类型），值域语义由服务实现校验；与 acodeAgent.ts 本地
// requireSingleParamsObject 同语义，供 B2/A1 新 descriptor 复用。
import type { RpcArgumentValidator } from "@acode/rpc";

/** 恰一个非空对象参数（params 对象形方法）。 */
export const requireSingleParamsObject: RpcArgumentValidator = (args) => {
  if (args.length !== 1) throw new Error("expected exactly one params object");
  const value = args[0];
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("expected a non-null params object");
  }
};

/** 0 或 1 个参数；有参时必须是非空对象（params 可选形方法）。 */
export const requireOptionalParamsObject: RpcArgumentValidator = (args) => {
  if (args.length === 0) return;
  requireSingleParamsObject(args);
};

/** 首参字符串 + 可选 hostId 字符串（id, hostId? 形方法）。 */
export const requireIdWithOptionalHost: RpcArgumentValidator = (args) => {
  if (args.length < 1 || args.length > 2 || typeof args[0] !== "string") {
    throw new Error("expected (id: string, hostId?: string)");
  }
  if (args.length === 2 && args[1] !== undefined && typeof args[1] !== "string") {
    throw new Error("expected hostId to be a string");
  }
};

/** 首参字符串数组 + 可选 hostId 字符串（ids, hostId? 形方法）。 */
export const requireIdsWithOptionalHost: RpcArgumentValidator = (args) => {
  if (
    args.length < 1 ||
    args.length > 2 ||
    !Array.isArray(args[0]) ||
    (args[0] as unknown[]).some((id) => typeof id !== "string")
  ) {
    throw new Error("expected (ids: string[], hostId?: string)");
  }
  if (args.length === 2 && args[1] !== undefined && typeof args[1] !== "string") {
    throw new Error("expected hostId to be a string");
  }
};

/** 无参方法。 */
export const requireNoArgs: RpcArgumentValidator = (args) => {
  if (args.length !== 0) throw new Error("expected no arguments");
};