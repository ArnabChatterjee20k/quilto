// Draws pictures for saving, and checks them against the preview and the saved files. In Chromium, or in the browser that
// QUILTO_BROWSER names: firefox or webkit.
// Usage: npm run check:pictures -w @quilto/web -- [part of a check's name]
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, firefox, webkit } from "@playwright/test";
import type { BrowserContext, BrowserType } from "@playwright/test";
import { createServer } from "vite";
import type { PictureChoices } from "../../src/picture.ts";

const server = await createServer({ root: `${import.meta.dirname}/../..`, logLevel: "error", server: { host: "127.0.0.1", port: 0 } });
await server.listen();
const { QUILTO_BROWSER } = process.env;
const kind: BrowserType = QUILTO_BROWSER ? { firefox, webkit }[QUILTO_BROWSER as "firefox" | "webkit"] : chromium;
const browser = await kind.launch(QUILTO_BROWSER ? {} : { args: ["--enable-unsafe-swiftshader"] });
const profile = await mkdtemp(join(tmpdir(), "quilto-pictures-"));
let ownWindow: BrowserContext | undefined;
try {
  // An ordinary window: WebKit stores no files in a private one.
  ownWindow = QUILTO_BROWSER ? await kind.launchPersistentContext(profile) : undefined;
  const page = await (ownWindow ?? browser).newPage();
  const errors: string[] = [];
  page.on("console", (m) => /^yy|font/.test(m.text()) && console.log(m.text()));
  page.on("requestfailed", (r) => console.log("yy failed", r.url(), r.failure()?.errorText));
  page.on("response", (r) => r.url().includes("woff2") && console.log("yy response", r.status(), r.url().split("/").at(-1), r.headers()["content-type"]));
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.goto(`${server.resolvedUrls!.local[0]}test/browser/index.html`);
  await page.waitForFunction(() => "compareSaved" in window);
  const results = await page.evaluate((only) => window.runChecks(only), process.argv[2] ?? "");
  // Firefox takes no notice of the smoothing that is asked for, and skips pixels.
  const skipping = await browser.newPage();
  await skipping.addInitScript(() => Reflect.deleteProperty(OffscreenCanvasRenderingContext2D.prototype, "imageSmoothingQuality"));
  await skipping.goto(page.url());
  await skipping.waitForFunction(() => "compareSaved" in window);
  if ("shrinks".includes(process.argv[2] ?? ""))
    results.push(...(await skipping.evaluate(() => window.runChecks("shrinks"))).map(({ name, problem }) => ({ name: `${name}, without smoothing`, problem })));
  await skipping.close();
  for (const { isStyled, ...choices } of [
    { format: "png", scale: 1 }, { format: "jpeg", scale: 2 }, { format: "png", scale: 0.5 }, { format: "png", scale: 1, isStyled: true }, { format: "jpeg", scale: 2, isStyled: true },
  ] as (PictureChoices & { isStyled?: boolean })[]) {
    const [download, outcome] = await Promise.all([page.waitForEvent("download"), page.evaluate(([chosen, styled]) => window.save(chosen, styled), [choices, isStyled] as const)]);
    const base64 = (await readFile(await download.path())).toString("base64");
    const problem = outcome === "saved" ? await page.evaluate(([file, chosen, styled]) => window.compareSaved(file, chosen, styled), [base64, choices, isStyled] as const) : JSON.stringify(outcome);
    results.push({ name: `saves ${download.suggestedFilename()} at ${choices.scale}${isStyled ? " with shadows and frames" : ""} with the drawn pixels`, problem });
  }
  for (const [format, expected] of [["png", "0,0,0,0"], ["jpeg", "255,255,255,255"]] as const) {
    const [download] = await Promise.all([page.waitForEvent("download"), page.evaluate((chosen) => window.saveOnClear(chosen), format)]);
    const corner = await page.evaluate((file) => window.cornerOf(file), (await readFile(await download.path())).toString("base64"));
    results.push({ name: `a clear background is ${format === "png" ? "clear" : "white"} in a ${format}`, problem: corner === expected ? "" : `it is ${corner}` });
  }
  // The page draws for a worker without WebGL2, as in WebKit on Linux and Safari before version 17.
  await page.route(/picture-worker/, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: `${await response.text()}
      const { getContext } = OffscreenCanvas.prototype;
      OffscreenCanvas.prototype.getContext = function (kind, ...options) { return kind === "webgl2" ? null : getContext.call(this, kind, ...options); };` });
  });
  const choices = { format: "png", scale: 1 } as const;
  const [ofPage, saved] = await Promise.all([page.waitForEvent("download"), page.evaluate((chosen) => window.save(chosen, true), choices)]);
  results.push({
    name: "saves shadows and frames from a worker without WebGL2",
    problem: await page.evaluate(([file, chosen, most]) => window.compareSaved(file, chosen, true, most), [(await readFile(await ofPage.path())).toString("base64"), choices, QUILTO_BROWSER ? 2 : 1] as const) || (saved === "saved" ? "" : `it ended with ${saved}`),
  });
  await page.unroute(/picture-worker/);
  // The browser may still be copying a picture when the next ones are saved.
  const kept = await page.evaluate(async () => {
    const written = async () => {
      const files = [];
      for await (const handle of (await navigator.storage.getDirectory() as unknown as { values(): AsyncIterable<FileSystemFileHandle> }).values()) files.push(await handle.getFile());
      return files.sort((a, b) => b.lastModified - a.lastModified);
    };
    const [last] = await written();
    const bytes = last!.size;
    for (let i = 0; i < 3; i++) await window.save({ format: "jpeg", scale: 0.5 });
    return (await last!.arrayBuffer().catch(() => undefined))?.byteLength === bytes;
  });
  results.push({ name: "three more pictures don't replace a saved one", problem: kept ? "" : "it is gone or cut off" });
  // Last, because the browser may refuse to draw with the graphics card afterwards.
  // Only Chromium can be told to stop them.
  if (!QUILTO_BROWSER) {
    const browserSession = await browser.newBrowserCDPSession();
    await page.exposeFunction("stopGraphics", () => browserSession.send("Browser.crashGpuProcess").catch(() => {}));
  }
  for (const isStyled of QUILTO_BROWSER ? [] : [false, true]) {
    const said = await page.evaluate((styled) => window.drawWithoutGraphics(styled), isStyled);
    results.push({ name: `says so when the graphics card stops while ${isStyled ? "shadows are" : "the background is"} drawn`, problem: said.includes("graphics card stopped") ? "" : said });
  }
  results.push({ name: "the page has no errors", problem: errors.join("\n") });
  for (const { name, problem } of results) console.log(problem ? `FAIL ${name}\n     ${problem}` : `ok   ${name}`);
  if (results.some(({ problem }) => problem)) process.exitCode = 1;
} finally {
  await ownWindow?.close();
  await browser.close();
  await server.close();
  await rm(profile, { recursive: true, force: true });
}
