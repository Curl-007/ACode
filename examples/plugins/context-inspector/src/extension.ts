// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename（engines.acode）；B1-b 面（context.get/TPS 随 B1-c，
// 本示例先演示 env/settings/composer.status/视图四种宿主能力）。
// context-inspector 示例扩展：composer.status 显示界面语言，点击打开运行环境视图。
import type { ExtensionContext } from "@acode/shared/extension-host";

export function activate(ctx: ExtensionContext): void {
  const updateLocale = (locale: string) => {
    ctx.slots.update("locale", { text: locale, tooltip: "ACode locale" });
  };
  // 订阅后的第一个事件是当前值（Renderer 已报告过时），之后只在变化时推。
  ctx.env.onDidChange((env) => updateLocale(env.locale));
  // 还没有报告过时取不到可信值，按 host-unavailable 忽略（订阅会补第一帧）。
  void ctx.env.get().then(
    (env) => updateLocale(env.locale),
    () => undefined,
  );
  ctx.commands.register("open-context", () => ctx.views.open("context"));
  ctx.views.register("context", {
    entry: "./dist/view.html",
    tools: {
      environment: {
        description: "Read the current app locale and this plugin's settings",
        inputSchema: { type: "object", properties: {} },
        run: async () => {
          const [env, settings] = await Promise.all([
            ctx.env.get().catch(() => null),
            ctx.settings.get().catch(() => null),
          ]);
          return JSON.stringify({ env, settings });
        },
      },
    },
  });
  ctx.log.info("context-inspector activated");
}
