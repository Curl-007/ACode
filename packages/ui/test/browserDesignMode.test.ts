import assert from "node:assert/strict";
import { test } from "node:test";
import {
  collectLiveReloadResourcePaths,
  fileUrlToLocalPath,
  liveReloadPathKey,
  resolveLiveReloadWatchDirectories,
  shouldLiveReloadForChange,
} from "../src/browser-use/browserFileLiveReloadModel.js";
import {
  browserExportFileName,
  canExportBrowserPage,
} from "../src/browser-use/browserPageExport.js";
import { joinColor, splitColor, toDesignPageKey } from "../src/browser-use/browserDesignProperties.js";
import { shouldAutoShowDesignTools } from "../src/browser-use/useBrowserDesignMode.js";
import { designSourcePath } from "../src/browser-use/useBrowserDesignSourceWriter.js";
import type { DesignPageSignals } from "@acode/design-runtime";

// 设计模式 ui 纯函数（packages/ui/specs/browser-design-mode-port.md §5）。

const SIGNALS: DesignPageSignals = {
  isDesignDocument: false,
  cssVariableNames: [],
  variants: [],
  slideCount: 0,
};

test("shouldAutoShowDesignTools：data-acode-design 标记恒显示；本机页面看变量/方案/slide", () => {
  assert.equal(
    shouldAutoShowDesignTools({ ...SIGNALS, isDesignDocument: true }, "https://example.com/"),
    true,
  );
  assert.equal(
    shouldAutoShowDesignTools({ ...SIGNALS, cssVariableNames: ["--a"] }, "file:///C:/work/a.html"),
    true,
  );
  assert.equal(
    shouldAutoShowDesignTools({ ...SIGNALS, variants: ["dark"] }, "http://localhost:5173/"),
    true,
  );
  assert.equal(
    shouldAutoShowDesignTools({ ...SIGNALS, slideCount: 3 }, "http://127.0.0.1:8080/deck.html"),
    true,
  );
  // 普通网站声明 :root 变量不触发
  assert.equal(
    shouldAutoShowDesignTools({ ...SIGNALS, cssVariableNames: ["--a"] }, "https://example.com/"),
    false,
  );
  assert.equal(shouldAutoShowDesignTools(SIGNALS, "file:///C:/work/a.html"), false);
});

test("fileUrlToLocalPath：Windows 盘符 / UNC / 非 file 协议", () => {
  assert.equal(fileUrlToLocalPath("file:///C:/work/a.html"), "C:/work/a.html");
  assert.equal(fileUrlToLocalPath("file://server/share/a.html"), "//server/share/a.html");
  assert.equal(fileUrlToLocalPath("https://example.com/"), null);
  assert.equal(fileUrlToLocalPath("not a url"), null);
});

test("designSourcePath：只有本机 .html/.htm 可写回", () => {
  assert.equal(designSourcePath("file:///C:/work/a.html"), "C:/work/a.html");
  assert.equal(designSourcePath("file:///C:/work/a.HTM"), "C:/work/a.HTM");
  assert.equal(designSourcePath("file:///C:/work/a.js"), null);
  assert.equal(designSourcePath("http://localhost:5173/"), null);
});

test("liveReloadPathKey / shouldLiveReloadForChange：大小写与分隔符归一，node_modules/.git 排除", () => {
  assert.equal(liveReloadPathKey("C:\\Work\\A.HTML"), liveReloadPathKey("c:/work/a.html"));
  assert.equal(shouldLiveReloadForChange("C:/work/node_modules/x/y.js"), false);
  assert.equal(shouldLiveReloadForChange("C:/work/.git/index"), false);
  assert.equal(shouldLiveReloadForChange("C:/work/style.css"), true);
  assert.equal(shouldLiveReloadForChange(undefined), true);
});

test("collectLiveReloadResourcePaths：主 HTML 恒第一、去重限量、只认 file://", () => {
  const paths = collectLiveReloadResourcePaths("C:/work/a.html", [
    "file:///C:/work/style.css",
    "file:///C:/work/style.css",
    "https://cdn.example.com/x.js",
    "file:///C:/work/node_modules/dep.js",
    ...Array.from({ length: 300 }, (_, i) => `file:///C:/work/f${i}.js`),
  ]);
  assert.equal(paths[0], "C:/work/a.html");
  assert.equal(paths.length, 200);
  assert.ok(paths.includes("C:/work/style.css"));
  assert.ok(!paths.some((p) => p.includes("node_modules")));
});

test("resolveLiveReloadWatchDirectories：主 HTML 目录在前、去重、≤16", () => {
  const dirs = resolveLiveReloadWatchDirectories([
    "C:/work/a.html",
    "C:/work/style.css",
    ...Array.from({ length: 30 }, (_, i) => `C:/other/d${i}/f.js`),
  ]);
  assert.equal(dirs[0], "C:/work");
  assert.equal(dirs.length, 16);
});

test("splitColor / joinColor：hex/rgba/transparent 往返", () => {
  assert.deepEqual(splitColor("#FF0000"), { hex: "#ff0000", alpha: 100 });
  assert.deepEqual(splitColor("rgba(255, 0, 0, 0.5)"), { hex: "#ff0000", alpha: 50 });
  assert.deepEqual(splitColor("transparent"), { hex: "#000000", alpha: 0 });
  assert.deepEqual(splitColor("#ff000080"), { hex: "#ff0000", alpha: 50 });
  assert.equal(joinColor("#ff0000", 100), "#FF0000");
  assert.equal(joinColor("#ff0000", 50), "rgba(255, 0, 0, 0.5)");
});

test("toDesignPageKey 忽略 hash", () => {
  assert.equal(toDesignPageKey("file:///C:/a.html#s2"), "file:///C:/a.html");
});

test("browserExportFileName：非法字符清洗、空白折叠、截断、空标题回退", () => {
  assert.equal(browserExportFileName('A/B:C*?"<>|D', "png"), "A B C D.png");
  assert.equal(browserExportFileName("  ", "pdf"), "page.pdf");
  assert.equal(browserExportFileName("x".repeat(200), "png").length, 120 + ".png".length);
});

test("canExportBrowserPage：Web/file URL 可导出，about/data 不可", () => {
  assert.equal(canExportBrowserPage("https://example.com/"), true);
  assert.equal(canExportBrowserPage("file:///C:/a.html"), true);
  assert.equal(canExportBrowserPage("about:blank"), false);
  assert.equal(canExportBrowserPage(""), false);
});