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
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.goto(`${server.resolvedUrls!.local[0]}test/browser/index.html`);
  await page.waitForFunction(() => "compareSaved" in window);
  const { mkdirSync, writeFileSync } = await import("node:fs");
  const folder = `${import.meta.dirname}/../../test-results/look`; mkdirSync(folder, { recursive: true });
  if (process.argv[2] !== "no times") for (const line of await page.evaluate(() => (window as never as { times(): Promise<string[]> }).times())) console.log(`time ${line}`);
  if (process.env.CI) await page.evaluate(() => void Object.assign(window, { isShort: true }));
  const count = await page.evaluate(() => (window as never as { lookCount(): Promise<number> }).lookCount());
  for (let i = 0; i < count; i++) {
    const { name, lines, pictures } = await page.evaluate((index) => (window as never as { look(index: number): Promise<{ name: string; lines: string[]; pictures: Record<string, string> }> }).look(index), i);
    console.log(`== ${name}`); for (const line of lines) console.log(`   ${line}`);
    for (const [kind, base64] of Object.entries(pictures)) { writeFileSync(`${folder}/${name.replaceAll(" ", "-")}--${kind}.png`, Buffer.from(base64, "base64")); if (process.env.CI) base64.match(/.{1,8000}/g)!.forEach((part, n) => console.log(`IMG ${name.replaceAll(" ", "-")}--${kind} ${n} ${part}`)); }
  }
  console.log("page errors", errors.join("; "));
} finally {
  await ownWindow?.close();
  await browser.close();
  await server.close();
  await rm(profile, { recursive: true, force: true });
}
