// Measures how long adding photos of 12 megapixels and saving a picture take, and how much processor time and memory the whole browser uses.
// Usage: npm run bench:pictures -w @quilto/web -- [--photos 24] [--size "A3 portrait"] [--times 1] [--phone] [--scale full-quality]
// Another build of the app can be measured too: node bench/pictures.ts --build path/to/dist
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { link, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { loadavg, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { chromium } from "@playwright/test";
import { preview } from "vite";
import { generatePhotos } from "../e2e/generated-photos.ts";

const { values: options } = parseArgs({ options: { photos: { type: "string", default: "24" }, size: { type: "string" }, times: { type: "string", default: "1" }, phone: { type: "boolean", default: false }, scale: { type: "string" }, build: { type: "string" } } });
const DISTINCT_PHOTOS = 8;
const count = Number(options.photos);
const folder = await mkdtemp(join(tmpdir(), "quilto-pictures-"));
const profile = join(folder, "profile");
const server = await preview({ root: `${import.meta.dirname}/..`, ...(options.build && { build: { outDir: resolve(options.build) } }), logLevel: "error", preview: { host: "127.0.0.1", port: 0 } });
// A profile on disk, as people have. Without one, the browser keeps the site's private files in memory.
const browser = await chromium.launchPersistentContext(profile, { args: ["--enable-unsafe-swiftshader"], ...(options.phone ? { viewport: { width: 412, height: 780 }, deviceScaleFactor: 2.625, hasTouch: true, isMobile: true } : { viewport: { width: 1440, height: 900 } }) });
try {
  const page = await browser.newPage();
  const files = await generatePhotos(page, Array.from({ length: Math.min(count, DISTINCT_PHOTOS) }, (_, i) => ({
    name: `${i}.jpg`, width: 4000, height: 3000, color: `hsl(${i * 45} 50% 45%)`, topColor: `hsl(${i * 45 + 30} 60% 65%)`, noisy: true,
  })));
  const paths = Array.from({ length: count }, (_, i) => join(folder, `${i}.jpg`));
  for (const [i, path] of paths.entries()) await (i < files.length ? writeFile(path, files[i]!.buffer) : link(paths[i % files.length]!, path));
  console.log(`${count} photos of 4000 x 3000, ${(files.reduce((sum, { buffer }) => sum + buffer.length, 0) / files.length / 1e6).toFixed(1)} MB each`);

  await page.goto(server.resolvedUrls!.local[0]!);
  page.on("console", (m) => m.text().startsWith("TIMES") && console.log(m.text()));
  await page.waitForTimeout(1500);
  const adding = watch();
  await page.locator("#choose-photos").setInputFiles(paths);
  await page.waitForFunction(() => performance.getEntriesByName("import-finished").length > 0, undefined, { polling: 50, timeout: 600_000 });
  const [first, all] = await page.evaluate(() => ["first-thumbnail", "import-finished"].map((name) => (performance.getEntriesByName(name)[0]!.startTime - performance.getEntriesByName("import-started")[0]!.startTime) / 1000));
  await page.waitForFunction(() => document.querySelector("#keeping")!.textContent !== "Keeping a copy…", undefined, { timeout: 600_000 });
  console.log(`Adding: first ${first!.toFixed(1)} s, all ${all!.toFixed(1)} s. Until all are kept: ${adding.stop()}`);
  if (options.size) {
    await page.locator(`ui-segmented-control-item[value="${options.size}"]`).evaluate((item: HTMLElement) => item.click()); // On a phone, its settings are closed.
  }
  await page.waitForTimeout(3000);
  for (const type of ["PNG", "JPEG"])
    for (const scale of options.scale ? [options.scale] : ["quick-share", "full-quality", "large-print"])
      for (let time = 0; time < Number(options.times); time++) {
        await page.waitForTimeout(1500);
        await page.getByRole("button", { name: "Export" }).click();
        await page.locator(`#export-scale [value=${scale}]`).click(); // Their names depend on the size. It can choose another type.
        await page.getByRole("radio", { name: type }).click();
        // The longest the page goes without drawing a frame.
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
        const saving = watch();
        const [download] = await Promise.all([page.waitForEvent("download", { timeout: 1_800_000 }), page.getByRole("button", { name: "Save image" }).click()]);
        const took = saving.stop();
        const longestFrame = await page.evaluate(() => (window as unknown as { longestFrame: number }).longestFrame);
        const fileMb = (await stat(await download.path())).size / 1e6;
        await download.delete();
        await page.waitForTimeout(1500);
        console.log(`${type} ${scale}: ${took}, file ${fileMb.toFixed(1)} MB, longest frame ${Math.round(longestFrame)} ms, load ${loadavg()[0]!.toFixed(1)}`);
      }
} finally {
  await browser.close();
  await server.close();
  await rm(folder, { recursive: true, force: true });
}

/** What passes until `stop`: time, processor time, and memory before and at its peak. */
function watch(): { stop(): string } {
  const before = usedNow();
  const started = performance.now();
  let peakMb = before.memoryMb;
  const sampling = setInterval(() => (peakMb = Math.max(peakMb, usedNow().memoryMb)), 250);
  return {
    stop() {
      clearInterval(sampling);
      return `${((performance.now() - started) / 1000).toFixed(1)} s, processor ${(usedNow().processorSeconds - before.processorSeconds).toFixed(1)} s, memory ${before.memoryMb} MB, at most ${peakMb} MB`;
    },
  };
}

/** Of every process of this browser. Memory they share is counted once for each, so that is on the high side. */
function usedNow(): { memoryMb: number; processorSeconds: number } {
  const processes = execFileSync("ps", ["-eo", "pid=,ppid=,rss=,args="], { encoding: "utf8", maxBuffer: 1e8 }).trim().split("\n")
    .map((line) => /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/.exec(line)!).map(([, pid, parent, kb, command]) => ({ pid: pid!, parent: parent!, kb: Number(kb), command: command! }));
  const ours = new Set(processes.filter(({ command }) => command.includes(profile)).map(({ pid }) => pid));
  for (let size = -1; size !== ours.size;) {
    size = ours.size;
    for (const { pid, parent } of processes) if (ours.has(parent)) ours.add(pid);
  }
  return {
    memoryMb: Math.round(processes.filter(({ pid }) => ours.has(pid)).reduce((sum, { kb }) => sum + kb, 0) / 1024),
    processorSeconds: [...ours].reduce((sum, pid) => sum + secondsOf(pid), 0),
  };
}

/** Linux only: 0 elsewhere, and for one that has just ended. */
function secondsOf(pid: string): number {
  try {
    const fields = readFileSync(`/proc/${pid}/stat`, "utf8").split(") ")[1]!.split(" ");
    return (Number(fields[11]) + Number(fields[12])) / 100;
  } catch {
    return 0;
  }
}
