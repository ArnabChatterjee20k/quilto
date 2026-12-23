/**
 * Imports 1,000 photos into the built app and measures how it feels. Exits with 1 when over budget.
 * A slow machine can raise the budgets with BENCH_LAYOUT_MS and BENCH_TASK_MS; the output says so.
 */
import { link, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { cpus, tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import type { Page } from "@playwright/test";
import type { RendererStats } from "@quilto/renderer";
import { build, preview } from "vite";
import { generatePhotos } from "../e2e/generated-photos.ts";

const PHOTO_COUNT = 1000;
const PHOTO = { width: 1600, height: 1200 };
const CAMERA_PHOTO_COUNT = 24;
const CAMERA_PHOTO = { width: 4000, height: 3000 };
/** Photos with different contents. The rest are the same files under other names, decoded just the same. */
const DISTINCT_PHOTOS = 8;
const DEFAULT_LAYOUT_MS = 50;
const DEFAULT_TASK_MS = 50;
const layoutBudgetMs = Number(process.env.BENCH_LAYOUT_MS ?? DEFAULT_LAYOUT_MS);
const taskBudgetMs = Number(process.env.BENCH_TASK_MS ?? DEFAULT_TASK_MS);

interface FrameRecord {
  readonly started: number;
  readonly ended: number;
}
declare global {
  interface Window {
    drawnFrames: FrameRecord[];
    keyPressedAt: number;
    rendererStats(): RendererStats;
  }
}

const root = join(import.meta.dirname, "..");
const folder = await mkdtemp(join(tmpdir(), "quilto-bench-"));
await build({ root, logLevel: "warn" });
const server = await preview({ root, logLevel: "warn", preview: { port: 4184, strictPort: true } });
const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });
let overBudget: string[] = [];
try {
  const photos = await writePhotos("photos", PHOTO_COUNT, PHOTO);
  const cameraPhotos = await writePhotos("camera", CAMERA_PHOTO_COUNT, CAMERA_PHOTO);

  const page = await openApp();
  const imported = await importPhotos(page, photos);
  const layoutChangeMs = [...(await pressSlider(page, "Gap", 15)), ...(await pressSlider(page, "Columns", 15))];
  const moving = await panAndZoom(page);
  const stats = await page.evaluate(() => window.rendererStats());
  await page.close();

  const cameraPage = await openApp();
  const camera = await importPhotos(cameraPage, cameraPhotos);

  const results = {
    machine: `${cpus()[0]?.model.trim()}, ${cpus().length} cores`,
    gpuName: stats.gpuName,
    browser: `Chromium ${browser.version()}`,
    import: {
      photos: PHOTO_COUNT,
      photoSize: `${PHOTO.width}x${PHOTO.height}`,
      photoFileKb: photos.averageKb,
      fileHandoverMs: imported.fileHandoverMs,
      firstThumbnailMs: imported.firstThumbnailMs,
      allThumbnailsMs: imported.allThumbnailsMs,
      longestTaskMs: imported.longestTaskMs,
      longestTaskWithoutCanvasCopyMs: imported.longestTaskWithoutCanvasCopyMs,
    },
    layoutChangeMs: summary(layoutChangeMs),
    panAndZoom: { mainThreadMsPerFrame: summary(moving.frameMs), framesPerSecond: moving.framesPerSecond },
    drawCalls: stats.drawCalls,
    thumbnails: stats.thumbnailCount,
    textureMb: round(stats.textureBytes / 1e6),
    cameraPhotos: {
      photos: CAMERA_PHOTO_COUNT,
      photoSize: `${CAMERA_PHOTO.width}x${CAMERA_PHOTO.height}`,
      photoFileKb: cameraPhotos.averageKb,
      firstThumbnailMs: camera.firstThumbnailMs,
      allThumbnailsMs: camera.allThumbnailsMs,
      photosPerSecond: round((CAMERA_PHOTO_COUNT * 1000) / camera.allThumbnailsMs),
      longestTaskMs: camera.longestTaskMs,
      longestTaskWithoutCanvasCopyMs: camera.longestTaskWithoutCanvasCopyMs,
    },
    budgets: { layoutChangeMs: layoutBudgetMs, longestTaskMs: taskBudgetMs },
  };
  await mkdir(join(root, "bench-results"), { recursive: true });
  await writeFile(join(root, "bench-results", "latest.json"), JSON.stringify(results, null, 2));
  console.log(JSON.stringify(results, null, 2));

  if (/swiftshader|llvmpipe|software/i.test(stats.gpuName))
    console.log("Software rendering: frames per second say nothing about a real GPU. The budget covers the longest task as measured, which here includes waiting for the software canvas copy.");
  if (layoutBudgetMs !== DEFAULT_LAYOUT_MS || taskBudgetMs !== DEFAULT_TASK_MS)
    console.log(`Budgets were changed with environment variables. The targets are ${DEFAULT_LAYOUT_MS} ms and ${DEFAULT_TASK_MS} ms.`);
  overBudget = [
    results.layoutChangeMs.longest > layoutBudgetMs && `Layout change took ${results.layoutChangeMs.longest} ms, over ${layoutBudgetMs} ms`,
    imported.longestTaskMs > taskBudgetMs && `Longest task during import took ${imported.longestTaskMs} ms, over ${taskBudgetMs} ms`,
    camera.longestTaskMs > taskBudgetMs && `Longest task importing 12 MP photos took ${camera.longestTaskMs} ms, over ${taskBudgetMs} ms`,
  ].filter((message) => message !== false);
} finally {
  await browser.close();
  await server.close();
  await rm(folder, { recursive: true });
}
console.log(overBudget.length === 0 ? "Within budget." : overBudget.join("\n"));
process.exitCode = overBudget.length === 0 ? 0 : 1;

async function writePhotos(name: string, count: number, size: { width: number; height: number }) {
  const page = await browser.newPage();
  const specs = Array.from({ length: DISTINCT_PHOTOS }, (_, i) => ({
    ...size, name: `${i}.jpg`, color: `hsl(${i * 45} 50% 45%)`, topColor: `hsl(${i * 45 + 30} 60% 65%)`, noisy: true,
  }));
  const files = await generatePhotos(page, specs);
  await page.close();
  await mkdir(join(folder, name));
  const paths: string[] = [];
  for (let i = 0; i < count; i++) {
    const path = join(folder, name, `${i}.jpg`);
    if (i < files.length) await writeFile(path, files[i]!.buffer);
    else await link(paths[i % files.length]!, path);
    paths.push(path);
  }
  return { paths, averageKb: Math.round(files.reduce((sum, file) => sum + file.buffer.length, 0) / files.length / 1000) };
}

async function openApp(): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.addInitScript(() => {
    window.drawnFrames = [];
    const request = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback) =>
      request((time) => {
        const started = performance.now();
        callback(time);
        window.drawnFrames.push({ started, ended: performance.now() });
      });
    window.addEventListener("keydown", () => (window.keyPressedAt = performance.now()), { capture: true });
  });
  await page.goto(`${server.resolvedUrls!.local[0]}?stats`);
  return page;
}

async function importPhotos(page: Page, { paths }: { paths: string[] }) {
  await browser.startTracing(page, { categories: ["disabled-by-default-devtools.timeline", "blink.user_timing", "gpu"] });
  await page.locator("#choose-photos").setInputFiles(paths);
  await page.waitForFunction(() => performance.getEntriesByName("import-finished").length > 0, undefined, { polling: 100, timeout: 120_000 });
  const trace = JSON.parse((await browser.stopTracing()).toString()) as { traceEvents: TraceEvent[] };
  const times = await page.evaluate(() => {
    const at = (name: string) => performance.getEntriesByName(name)[0]!.startTime;
    return { first: at("first-thumbnail") - at("import-started"), all: at("import-finished") - at("import-started") };
  });
  return { firstThumbnailMs: round(times.first), allThumbnailsMs: round(times.all), ...longestTask(trace.traceEvents) };
}

interface TraceEvent {
  readonly name: string;
  readonly pid: number;
  readonly tid: number;
  readonly ts: number;
  readonly dur?: number;
}

/**
 * The longest task on the page's main thread from the moment the files arrive, in ms.
 * With software rendering the browser also waits in that task to copy the drawn canvas back from the GPU process,
 * which it doesn't do with a real GPU, so the longest task is given without that copy too.
 * Handing 1,000 files to a page takes the browser a while before any page code runs, even on a blank page,
 * so that part is given on its own.
 */
function longestTask(events: readonly TraceEvent[]) {
  const start = events.find((event) => event.name === "import-started");
  const end = events.find((event) => event.name === "import-finished");
  if (!start || !end) throw new Error("The trace has no import in it");
  const during = events.filter(
    ({ pid, tid, ts, dur = 0 }) => pid === start.pid && tid === start.tid && ts + dur >= start.ts && ts <= end.ts,
  );
  const canvasCopies = during.filter(({ name }) => name === "GLES2::ReadPixels");
  const tasks = during.filter(({ name }) => name === "RunTask").map(({ ts, dur = 0 }) => ({
    whole: ts + dur - Math.max(ts, start.ts),
    beforeImport: Math.max(0, start.ts - ts),
    withoutCopy: ts + dur - Math.max(ts, start.ts) - canvasCopies.reduce((sum, copy) => (copy.ts >= ts && copy.ts < ts + dur ? sum + (copy.dur ?? 0) : sum), 0),
  }));
  if (tasks.length === 0) throw new Error("The trace has no main-thread tasks in it");
  return {
    fileHandoverMs: round(Math.max(...tasks.map((task) => task.beforeImport)) / 1000),
    longestTaskMs: round(Math.max(...tasks.map((task) => task.whole)) / 1000),
    longestTaskWithoutCanvasCopyMs: round(Math.max(...tasks.map((task) => task.withoutCopy)) / 1000),
  };
}

/** From each key press to the end of the frame that draws its result, which includes waiting for that frame. */
async function pressSlider(page: Page, name: string, times: number): Promise<number[]> {
  const durations: number[] = [];
  await page.getByRole("slider", { name }).focus();
  for (let i = 0; i < times; i++) {
    await page.evaluate(() => (window.drawnFrames = []));
    await page.keyboard.press(i % 2 ? "ArrowLeft" : "ArrowRight");
    await page.waitForFunction(() => window.drawnFrames.some((frame) => frame.started >= window.keyPressedAt), undefined, { polling: 20 });
    durations.push(await page.evaluate(() => window.drawnFrames.find((frame) => frame.started >= window.keyPressedAt)!.ended - window.keyPressedAt));
  }
  return durations;
}

async function panAndZoom(page: Page) {
  await page.mouse.move(500, 400);
  await page.evaluate(() => (window.drawnFrames = []));
  for (let i = 0; i < 40; i++) await page.mouse.wheel(i % 2 ? 30 : -20, 15);
  await page.keyboard.down("Control");
  for (let i = 0; i < 80; i++) await page.mouse.wheel(0, i < 40 ? -10 : 10);
  await page.keyboard.up("Control");
  const frames = await page.evaluate(() => window.drawnFrames);
  const seconds = (frames.at(-1)!.ended - frames[0]!.started) / 1000;
  return { frameMs: frames.map((frame) => frame.ended - frame.started), framesPerSecond: round((frames.length - 1) / seconds) };
}

function summary(values: readonly number[]) {
  const sorted = values.toSorted((a, b) => a - b);
  return {
    samples: sorted.length,
    median: round(sorted[Math.floor(sorted.length / 2)]!),
    longest: round(sorted.at(-1)!),
  };
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}
