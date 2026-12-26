/**
 * Makes a video with the photos in a folder and says how long it took, how large it is and how much memory it needed.
 * node apps/web/trials/moving-collage/measure.ts path/to/photos where/to/save.mp4 "?preset=prints&title=2026"
 */
import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium } from "@playwright/test";
import { build, preview } from "vite";

const [folder = ".", saveAt = "video.mp4", choices = ""] = process.argv.slice(2);
const root = import.meta.dirname, outDir = join(root, "dist-mine");
await build({ root, configFile: false, base: "./", logLevel: "error", worker: { format: "es" }, build: { outDir, target: "esnext" } });
const server = await preview({ root, configFile: false, build: { outDir }, logLevel: "error", preview: { port: 4185 } });
const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader"], ...(process.env.BROWSER && { executablePath: process.env.BROWSER }) });
try {
  const page = await browser.newPage();
  page.on("console", (message) => console.log("page:", message.text()));
  await page.goto(`${server.resolvedUrls!.local[0]}${choices}`);
  const before = memoryMb();
  let most = before;
  const watching = setInterval(() => (most = Math.max(most, memoryMb())), 500);
  await page.locator("#photos").setInputFiles(readdirSync(folder).filter((name) => /\.(jpe?g|png)$/i.test(name)).sort().map((name) => resolve(folder, name)));
  await page.waitForFunction(() => "result" in window, undefined, { timeout: 540_000 });
  clearInterval(watching);
  console.log(await page.locator("#news").textContent());
  console.log(`Memory of the whole browser: ${before} MB before, ${most} MB at most`);
  const save = page.waitForEvent("download");
  await page.evaluate(() => Object.assign(document.createElement("a"), { href: document.querySelector("video")!.src, download: "video.mp4" }).click());
  await (await save).saveAs(resolve(saveAt));
} finally {
  await browser.close();
  await server.close();
}

/** Of all processes of this browser. What they share counts once. */
function memoryMb(): number {
  const all = execFileSync("ps", ["-eo", "pid=,ppid=,pss="], { encoding: "utf8" }).trim().split("\n").map((line) => line.trim().split(/\s+/).map(Number) as [number, number, number]);
  const ours = new Set([process.pid]);
  for (let hasGrown = true; hasGrown;) {
    const { size } = ours;
    for (const [pid, parent] of all) if (ours.has(parent)) ours.add(pid);
    hasGrown = ours.size > size;
  }
  ours.delete(process.pid);
  return Math.round(all.reduce((sum, [pid, , kb]) => sum + (ours.has(pid) ? kb : 0), 0) / 1000);
}
