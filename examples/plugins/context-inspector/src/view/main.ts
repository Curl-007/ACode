// context-inspector 视图页面脚本：经 window.acodeView（B1-b 桥）调视图 MCP server 的工具。
// 产物内联进 dist/view.html（沙箱页面不能加载插件目录里的其他文件）。
declare global {
  interface Window {
    acodeView: {
      request(method: string, params?: Record<string, unknown>): Promise<unknown>;
    };
  }
}

async function refresh(): Promise<void> {
  const output = document.getElementById("output");
  if (!output) return;
  output.textContent = "…";
  try {
    const result = (await window.acodeView.request("tools/call", {
      name: "environment",
      arguments: {},
    })) as { content?: Array<{ text?: string }> };
    output.textContent = result.content?.[0]?.text ?? JSON.stringify(result);
  } catch (error) {
    output.textContent = error instanceof Error ? error.message : String(error);
  }
}

document.getElementById("refresh")?.addEventListener("click", () => void refresh());
void refresh();
