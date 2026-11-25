// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；B5-b Gen UI 服务公开面。
export { IGenUiService, type GenUiPrepareParams } from "./contract.js";
export type { GenUiStateStorage } from "./app/ports.js";
export {
  GEN_UI_INITIAL_STATE_ELEMENT_ID,
  GEN_UI_INNER_KIT_PLACEHOLDER,
  GEN_UI_OUTPUT_DIRECTORY,
  GEN_UI_RUNTIME_PLACEHOLDER,
  GEN_UI_STYLES_PLACEHOLDER,
  createGenUiService,
} from "./adapters/service.js";
export { assertGenUiFragment, readGenUiDocument } from "./adapters/files.js";
export { createGenUiStateStorage } from "./adapters/stateStorage.js";
