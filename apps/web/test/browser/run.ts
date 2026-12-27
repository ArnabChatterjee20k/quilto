// Draws pictures for saving, and checks them against the preview and the saved files. In Chromium, or in the browser that
// QUILTO_BROWSER names: firefox or webkit.
// Usage: npm run check:pictures -w @quilto/web -- [part of a check's name] [--part=1/2]
// Each line says how many seconds a check took. With --part, every check runs in just one of the parts, so several machines can share them.
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { chromium, firefox, webkit } from "@playwright/test";
import type { BrowserContext, BrowserType, Page } from "@playwright/test";
import { createServer } from "vite";
import { forcedWebGL, needsWindow } from "../../e2e/other-browsers.ts";
import type { PictureChoices } from "../../src/picture.ts";
import type { CheckResult } from "./page.ts";

const { values: { part: chosenPart }, positionals: [only = ""] } = parseArgs({ options: { part: { type: "string", default: "1/1" } }, allowPositionals: true });
const [part, partCount] = chosenPart.split("/").map(Number) as [number, number];
if (!(Number.isInteger(part) && Number.isInteger(partCount) && part >= 1 && part <= partCount)) throw new Error(`--part should be like 1/2, not ${chosenPart}`);

let lastAt = performance.now();
let hasFailed = false;
/** Counts the time since the last one. */
function note({ name, problem }: CheckResult): void {
  const seconds = ((performance.now() - lastAt) / 1000).toFixed(1).padStart(6);
  console.log(problem ? `FAIL ${seconds} s  ${name}\n     ${problem}` : `ok   ${seconds} s  ${name}`);
  hasFailed ||= problem !== "";
  lastAt = performance.now();
}

const server = await createServer({ root: `${import.meta.dirname}/../..`, logLevel: "error", server: { host: "127.0.0.1", port: 0 } });
await server.listen();
const { QUILTO_BROWSER } = process.env;
const kind: BrowserType = QUILTO_BROWSER ? { firefox, webkit }[QUILTO_BROWSER as "firefox" | "webkit"] : chromium;
const options = needsWindow(QUILTO_BROWSER) ? { headless: false, firefoxUserPrefs: forcedWebGL } : {};
const browser = await kind.launch(QUILTO_BROWSER ? options : { args: ["--enable-unsafe-swiftshader"] });
const profile = await mkdtemp(join(tmpdir(), "quilto-pictures-"));
let ownWindow: BrowserContext | undefined;
try {
  // An ordinary window: WebKit stores no files in a private one.
  ownWindow = QUILTO_BROWSER ? await kind.launchPersistentContext(profile, options) : undefined;
  const page = await (ownWindow ?? browser).newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.goto(`${server.resolvedUrls!.local[0]}test/browser/index.html`);
  await page.waitForFunction(() => "compareSaved" in window);
  const names = await page.evaluate(() => window.checkNames());
  // Neighbors take about as long, so they go to the parts in turns.
  const chosen = names.filter((name) => name.includes(only)).filter((_, i) => i % partCount === part - 1);
  console.log(`${chosen.length} of ${names.length} checks${partCount > 1 ? ` in part ${part} of ${partCount}` : ""}`);
  lastAt = performance.now();
  for (const name of chosen) note(await page.evaluate((name) => window.runCheck(name), name));
  if (part === 1) await checkSavedFiles(page);
  note({ name: "the page has no errors", problem: errors.join("\n") });
  if (hasFailed) process.exitCode = 1;
} finally {
  await ownWindow?.close();
  await browser.close();
  await server.close();
  await rm(profile, { recursive: true, force: true });
}

/** These share the page and its files, and the last ones stop the graphics card, so they stay together. */
async function checkSavedFiles(page: Page): Promise<void> {
  // Firefox takes no notice of the smoothing that is asked for, and skips pixels.
  const skipping = await browser.newPage();
  await skipping.addInitScript(() => Reflect.deleteProperty(OffscreenCanvasRenderingContext2D.prototype, "imageSmoothingQuality"));
  await skipping.goto(page.url());
  await skipping.waitForFunction(() => "compareSaved" in window);
  for (const name of "shrinks".includes(only) ? (await skipping.evaluate(() => window.checkNames())).filter((name) => name.includes("shrinks")) : [])
    note({ name: `${name}, without smoothing`, problem: (await skipping.evaluate((name) => window.runCheck(name), name)).problem });
  await skipping.close();
  for (const { isStyled, ...choices } of [
    { format: "png", scale: 1 }, { format: "jpeg", scale: 2 }, { format: "png", scale: 0.5 }, { format: "png", scale: 1, isStyled: true }, { format: "jpeg", scale: 2, isStyled: true },
  ] as (PictureChoices & { isStyled?: boolean })[]) {
    const [download, outcome] = await Promise.all([page.waitForEvent("download"), page.evaluate(([chosen, styled]) => window.save(chosen, styled), [choices, isStyled] as const)]);
    const base64 = (await readFile(await download.path())).toString("base64");
    const problem = outcome === "saved" ? await page.evaluate(([file, chosen, styled]) => window.compareSaved(file, chosen, styled), [base64, choices, isStyled] as const) : JSON.stringify(outcome);
    note({ name: `saves ${download.suggestedFilename()} at ${choices.scale}${isStyled ? " with shadows and frames" : ""} with the drawn pixels`, problem });
  }
  for (const [format, expected] of [["png", "0,0,0,0"], ["jpeg", "255,255,255,255"]] as const) {
    const [download] = await Promise.all([page.waitForEvent("download"), page.evaluate((chosen) => window.saveOnClear(chosen), format)]);
    const corner = await page.evaluate((file) => window.cornerOf(file), (await readFile(await download.path())).toString("base64"));
    note({ name: `a clear background is ${format === "png" ? "clear" : "white"} in a ${format}`, problem: corner === expected ? "" : `it is ${corner}` });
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
  note({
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
  note({ name: "three more pictures don't replace a saved one", problem: kept ? "" : "it is gone or cut off" });
  // Last, because the browser may refuse to draw with the graphics card afterwards.
  // Only Chromium can be told to stop them.
  if (!QUILTO_BROWSER) {
    const browserSession = await browser.newBrowserCDPSession();
    await page.exposeFunction("stopGraphics", () => browserSession.send("Browser.crashGpuProcess").catch(() => {}));
  }
  for (const isStyled of QUILTO_BROWSER ? [] : [false, true]) {
    const said = await page.evaluate((styled) => window.drawWithoutGraphics(styled), isStyled);
    note({ name: `says so when the graphics card stops while ${isStyled ? "shadows are" : "the background is"} drawn`, problem: said.includes("graphics card stopped") ? "" : said });
  }
}
