// Draws pictures for saving, and checks them against the preview and the saved files. In Chromium, or in the browser that
// QUILTO_BROWSER names: firefox or webkit.
// Usage: npm run check:pictures -w @quilto/web -- [part of a check's name]
import { readFile } from "node:fs/promises";
import { chromium, firefox, webkit } from "@playwright/test";
import type { BrowserType } from "@playwright/test";
import { createServer } from "vite";
import type { PictureChoices } from "../../src/picture.ts";

const server = await createServer({ root: `${import.meta.dirname}/../..`, logLevel: "error", server: { host: "127.0.0.1", port: 0 } });
await server.listen();
const { QUILTO_BROWSER } = process.env;
const kind: BrowserType = QUILTO_BROWSER ? { firefox, webkit }[QUILTO_BROWSER as "firefox" | "webkit"] : chromium;
const browser = await kind.launch(QUILTO_BROWSER ? { firefoxUserPrefs: { "webgl.force-enabled": true, "webgl.enable-webgl2": true } } : { args: ["--enable-unsafe-swiftshader"] });
try {
  const { mkdtemp } = await import("node:fs/promises");
  const page = QUILTO_BROWSER ? await (await kind.launchPersistentContext(await mkdtemp("/tmp/quilto-"), { firefoxUserPrefs: { "webgl.force-enabled": true, "webgl.enable-webgl2": true } })).newPage() : await browser.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.goto(`${server.resolvedUrls!.local[0]}test/browser/index.html`);
  await page.waitForFunction(() => "compareSaved" in window);
  console.log(await page.evaluate(() => { const gl = document.createElement("canvas").getContext("webgl2"); return gl ? String(gl.getParameter(gl.getExtension("WEBGL_debug_renderer_info")?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER)) : "no WebGL2"; }));
  for (const [name, scale] of [["grid", 1], ["grid", 0.5], ["freeform", 1]] as const)
    console.log(await page.evaluate(([what, by]) => (window as any).numbers(what, by).catch(String), [name, scale] as const));
} finally {
  setTimeout(() => process.exit(), 3000);
  await browser.close();
  await server.close();
}
