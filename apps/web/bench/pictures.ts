// Measures how long saving a picture takes and how much memory the whole browser uses, with photos of 12 megapixels.
// Usage: npm run bench:pictures -w @quilto/web -- [--photos 24] [--size "A3 print"] [--times 1]
import { execFileSync } from "node:child_process";
import { link, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { loadavg, tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { chromium } from "@playwright/test";
import { preview } from "vite";
import { generatePhotos } from "../e2e/generated-photos.ts";

const { values: options } = parseArgs({ options: { photos: { type: "string", default: "24" }, size: { type: "string" }, times: { type: "string", default: "1" } } });
const DISTINCT_PHOTOS = 8;
const count = Number(options.photos);
const folder = await mkdtemp(join(tmpdir(), "quilto-pictures-"));
const profile = join(folder, "profile");
const server = await preview({ root: `${import.meta.dirname}/..`, logLevel: "error", preview: { host: "127.0.0.1", port: 0 } });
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
  for (const type of ["PNG", "JPEG"])
    for (const scale of ["quick-share", "full-quality", "large-print"])
      for (let time = 0; time < Number(options.times); time++) {
        await page.waitForTimeout(1500);
        const beforeMb = memoryMb();
        let peakMb = beforeMb;
        const sampling = setInterval(() => (peakMb = Math.max(peakMb, memoryMb())), 100);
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
        const started = performance.now();
        const [download] = await Promise.all([page.waitForEvent("download", { timeout: 1_800_000 }), page.getByRole("button", { name: "Save image" }).click()]);
        const seconds = (performance.now() - started) / 1000;
        clearInterval(sampling);
        const longestFrame = await page.evaluate(() => (window as unknown as { longestFrame: number }).longestFrame);
        const fileMb = (await stat(await download.path())).size / 1e6;
        await download.delete();
        await page.waitForTimeout(1500);
        console.log(`${type} ${scale}: ${seconds.toFixed(1)} s, file ${fileMb.toFixed(1)} MB, memory ${beforeMb} / ${peakMb} / ${memoryMb()} MB before / peak / after, longest frame ${Math.round(longestFrame)} ms, load ${loadavg()[0]!.toFixed(1)}`);
      }
} finally {
  await browser.close();
  await server.close();
  await rm(folder, { recursive: true, force: true });
}

/** Memory of every process of this browser. Memory they share is counted once for each, so this is on the high side. */
function memoryMb(): number {
  const processes = execFileSync("ps", ["-eo", "pid=,ppid=,rss=,args="], { encoding: "utf8", maxBuffer: 1e8 }).trim().split("\n")
    .map((line) => /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/.exec(line)!).map(([, pid, parent, kb, command]) => ({ pid, parent, kb: Number(kb), command: command! }));
  const ours = new Set(processes.filter(({ command }) => command.includes(profile)).map(({ pid }) => pid));
  for (let size = -1; size !== ours.size;) {
    size = ours.size;
    for (const { pid, parent } of processes) if (ours.has(parent)) ours.add(pid);
  }
  return Math.round(processes.filter(({ pid }) => ours.has(pid)).reduce((sum, { kb }) => sum + kb, 0) / 1024);
}
