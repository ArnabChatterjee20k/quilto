// Measures how long saving a picture takes and how much memory the whole browser uses, with photos of 12 megapixels.
// Usage: npm run bench:pictures -w @quilto/web -- [--photos 24] [--size "A3 print"] [--times 1]
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { link, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { loadavg, tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { chromium } from "@playwright/test";
import { preview } from "vite";
import { generatePhotos } from "../e2e/generated-photos.ts";

const { values: options } = parseArgs({ options: { photos: { type: "string", default: "24" }, size: { type: "string" }, times: { type: "string", default: "1" }, build: { type: "string" } } });
const DISTINCT_PHOTOS = 8;
const count = Number(options.photos);
const folder = await mkdtemp(join(tmpdir(), "quilto-pictures-"));
const profile = join(folder, "profile");
const server = await preview({ root: `${import.meta.dirname}/..`, logLevel: "error", build: { outDir: options.build }, preview: { host: "127.0.0.1", port: 0 } });
// A profile on disk, as people have. Without one, the browser keeps the site's private files in memory.
const browser = await chromium.launchPersistentContext(profile, { args: ["--enable-unsafe-swiftshader"], viewport: { width: 1440, height: 900 } });
try {
  const page = await browser.newPage();
  const files = await generatePhotos(page, Array.from({ length: Math.min(count, DISTINCT_PHOTOS) }, (_, i) => ({
    name: `${i}.jpg`, width: 4000, height: 3000, color: `hsl(${i * 45} 50% 45%)`, topColor: `hsl(${i * 45 + 30} 60% 65%)`, noisy: true,
  })));
  const paths = Array.from({ length: count }, (_, i) => join(folder, `${i}.jpg`));
  for (const [i, path] of paths.entries()) await (i < files.length ? writeFile(path, files[i]!.buffer) : link(paths[i % files.length]!, path));
  console.log(`${count} photos of 4000 x 3000, ${(files.reduce((sum, { buffer }) => sum + buffer.length, 0) / files.length / 1e6).toFixed(1)} MB each`);

  await page.goto(server.resolvedUrls!.local[0]!);
  await page.locator("#choose-photos").setInputFiles(paths);
  await page.waitForFunction(() => performance.getEntriesByName("import-finished").length > 0, undefined, { polling: 200, timeout: 600_000 });
  if (options.size) {
    await page.locator("aside > details > summary", { hasText: "Size" }).click();
    await page.getByRole("radio", { name: options.size }).click();
  }
  await page.waitForTimeout(3000);
  await page.locator("#photo-colors-section > summary").click();
  await page.waitForTimeout(5000);
  const all: Record<string, { wall: number; cpu: number }[]> = {};
  const order = ["none", "old-paper", "glow"];
  // The first round only warms up. The order changes from round to round.
  for (let round = 0; round <= 3; round++) for (let i = 0; i < order.length; i++) {
    const effect = order[(i + round * 2) % order.length]!;
    await page.locator(`#photo-looks [value=${effect === "filter" ? "bright" : "original"}]`).click();
    await page.locator(`#photo-effects ui-segmented-control-item[value=${effect === "filter" ? "none" : effect}]`).click();
    await page.waitForTimeout(4000);
    await page.getByRole("button", { name: "Export" }).click();
    await page.locator("#export-scale [value=full-quality]").click();
    await page.getByRole("radio", { name: "JPEG" }).click();
    await page.waitForTimeout(1000);
    const [started, before] = [performance.now(), cpuSeconds()];
    const [download] = await Promise.all([page.waitForEvent("download", { timeout: 600_000 }), page.getByRole("button", { name: "Save image" }).click()]);
    const [wall, cpu] = [(performance.now() - started) / 1000, cpuSeconds() - before];
    const size = (await stat(await download.path())).size;
    await download.delete();
    console.log(`round ${round} ${effect}: ${wall.toFixed(2)} s, processor ${cpu.toFixed(2)} s, file ${(size / 1e6).toFixed(2)} MB, load ${loadavg()[0]!.toFixed(1)}`);
    if (round > 0) (all[effect] ??= []).push({ wall, cpu });
    await page.keyboard.press("Escape");
    await page.waitForTimeout(500);
  }
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
  const [wallNone, cpuNone] = [mean(all.none!.map(({ wall }) => wall)), mean(all.none!.map(({ cpu }) => cpu))];
  for (const effect of order) {
    const [wall, cpu] = [mean(all[effect]!.map(({ wall }) => wall)), mean(all[effect]!.map(({ cpu }) => cpu))];
    console.log(`MEAN ${effect}: ${wall.toFixed(2)} s (${((wall / wallNone - 1) * 100).toFixed(1)} %), processor ${cpu.toFixed(2)} s (${((cpu / cpuNone - 1) * 100).toFixed(1)} %)`);
  }
} finally {
  await browser.close();
  await server.close();
  await rm(folder, { recursive: true, force: true });
}

/** Of every process of this browser, in hundredths. */
function cpuSeconds(): number {
  const processes = execFileSync("ps", ["-eo", "pid=,ppid=,args="], { encoding: "utf8", maxBuffer: 1e8 }).trim().split("\n").map((line) => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line)!);
  const ours = new Set(processes.filter((found) => found[3]!.includes(profile)).map((found) => found[1]!));
  for (let size = -1; size !== ours.size;) {
    size = ours.size;
    for (const found of processes) if (ours.has(found[2]!)) ours.add(found[1]!);
  }
  let ticks = 0;
  for (const pid of ours) try {
    const fields = readFileSync(`/proc/${pid}/stat`, "utf8").replace(/^.*\) /s, "").split(" ");
    ticks += Number(fields[11]) + Number(fields[12]);
  } catch { /* It has ended. */ }
  return ticks / 100;
}
