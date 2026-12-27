// Measures keeping a collage: how long an import takes until everything is stored, how the page feels meanwhile, and
// how fast the collage is back at the next visit.
// Usage: npm run bench:keeping -w @quilto/web -- [--photos 1000]
import { link, mkdtemp, rm, writeFile } from "node:fs/promises";
import { loadavg, tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { chromium } from "@playwright/test";
import type { Page } from "@playwright/test";
import { build, preview } from "vite";
import { generatePhotos } from "../e2e/generated-photos.ts";

const { values: options } = parseArgs({ options: { photos: { type: "string", default: "1000" } } });
const count = Number(options.photos);
const DISTINCT_PHOTOS = 8;
const root = `${import.meta.dirname}/..`;
const folder = await mkdtemp(join(tmpdir(), "quilto-keeping-"));
await build({ root, logLevel: "warn" });
const server = await preview({ root, logLevel: "error", preview: { host: "127.0.0.1", port: 0 } });
const url = server.resolvedUrls!.local[0]!;
// A profile on disk, as people have.
const openBrowser = () => chromium.launchPersistentContext(join(folder, "profile"), { args: ["--enable-unsafe-swiftshader"], viewport: { width: 1440, height: 900 }, serviceWorkers: "block" });
let browser = await openBrowser();
try {
  let page = await browser.newPage();
  const files = await generatePhotos(page, Array.from({ length: Math.min(count, DISTINCT_PHOTOS) }, (_, i) => ({
    name: `${i}.jpg`, width: 1600, height: 1200, color: `hsl(${i * 45} 50% 45%)`, topColor: `hsl(${i * 45 + 30} 60% 65%)`, noisy: true,
  })));
  const paths = Array.from({ length: count }, (_, i) => join(folder, `${i}.jpg`));
  for (const [i, path] of paths.entries()) await (i < files.length ? writeFile(path, files[i]!.buffer) : link(paths[i % files.length]!, path));
  console.log(`${count} photos, ${Math.round(files.reduce((sum, { buffer }) => sum + buffer.length, 0) / files.length / 1000)} KB each, load ${loadavg()[0]!.toFixed(1)}`);

  await page.goto(url);
  await page.locator("#keeping").waitFor({ state: "attached" });
  await page.waitForTimeout(1000);
  await watchFrames(page);
  const started = performance.now();
  await page.locator("#choose-photos").setInputFiles(paths);
  await page.waitForFunction(() => performance.getEntriesByName("import-finished").length > 0, undefined, { polling: 100, timeout: 600_000 });
  const importedAfter = performance.now() - started;
  const importFrame = await longestFrame(page);
  await page.waitForFunction(() => document.querySelector("#keeping")!.textContent === "Kept on this device", undefined, { polling: 100, timeout: 600_000 });
  console.log(`import ${ms(importedAfter)}, longest frame ${ms(importFrame)}; all kept ${ms(performance.now() - started - importedAfter)} later, longest frame ${ms(await longestFrame(page))}`);

  await page.reload();
  console.log(`after a reload: ${await opening(page)}`);
  await browser.close();
  browser = await openBrowser();
  page = await browser.newPage();
  await page.goto(url);
  console.log(`after starting the browser again: ${await opening(page)}`);
  console.log(`load ${loadavg()[0]!.toFixed(1)}`);
} finally {
  await browser.close();
  await server.close();
  await rm(folder, { recursive: true, force: true });
}

/** From the start of the navigation. */
async function opening(page: Page): Promise<string> {
  await page.waitForFunction(() => performance.getEntriesByName("import-finished").length > 0, undefined, { polling: 50, timeout: 120_000 });
  const [back, all, longest] = await page.evaluate(() => {
    const at = (name: string) => performance.getEntriesByName(name)[0]!.startTime;
    return [at("collage-back"), at("import-finished"), Math.max(0, ...performance.getEntriesByType("longtask").map(({ duration }) => duration))] as const;
  });
  return `collage there after ${ms(back)}, every small copy after ${ms(all)}${longest ? `, longest task ${ms(longest)}` : ""}`;
}

/** The longest time without a drawn frame since the last call. */
async function watchFrames(page: Page): Promise<void> {
  await page.evaluate(() => {
    let last = performance.now();
    const measured = window as unknown as { longestFrame: number };
    measured.longestFrame = 0;
    requestAnimationFrame(function next() {
      const now = performance.now();
      measured.longestFrame = Math.max(measured.longestFrame, now - last);
      last = now;
      requestAnimationFrame(next);
    });
  });
}

function longestFrame(page: Page): Promise<number> {
  return page.evaluate(() => {
    const measured = window as unknown as { longestFrame: number };
    const longest = measured.longestFrame;
    measured.longestFrame = 0;
    return longest;
  });
}

function ms(value: number): string {
  return value < 1000 ? `${Math.round(value)} ms` : `${(value / 1000).toFixed(1)} s`;
}
