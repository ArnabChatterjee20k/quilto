/**
 * Imports 1,000 photos into the built app and measures how it feels. Exits with 1 when a target is missed.
 * Give a folder to use your own photos: npm run bench -w @quilto/web -- path/to/photos
 */
import { execFileSync } from "node:child_process";
import { link, mkdir, mkdtemp, readdir, rm, stat, writeFile } from "node:fs/promises";
import { cpus, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "@playwright/test";
import type { Page } from "@playwright/test";
import type { RendererStats } from "@quilto/renderer";
import { build, preview } from "vite";
import { generatePhotos } from "../e2e/generated-photos.ts";

const PHOTO_COUNT = 1000;
const PHOTO = { width: 1600, height: 1200 };
const CAMERA_PHOTO_COUNT = 24;
const CAMERA_PHOTO = { width: 4000, height: 3000 };
const SLIDER_PRESSES = 15;
/** Photos with different contents. The rest are the same files under other names, decoded just the same. */
const DISTINCT_PHOTOS = 8;
/** The targets in AGENTS.md. */
const LAYOUT_TARGET_MS = 50;
const TASK_TARGET_MS = 50;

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
let targets: Record<string, Verdict>;
try {
  const ownFolder = process.argv[2];
  const photos = ownFolder ? await photosIn(resolve(process.env.INIT_CWD ?? ".", ownFolder)) : await writePhotos("photos", PHOTO_COUNT, PHOTO);
  const cameraPhotos = await writePhotos("camera", CAMERA_PHOTO_COUNT, CAMERA_PHOTO);

  // Recording a trace takes time and memory, so those are measured in an import without one.
  const page = await openApp();
  const memoryBeforeMb = await browserMemoryMb();
  let memoryPeakMb = memoryBeforeMb;
  const memorySampling = setInterval(async () => (memoryPeakMb = Math.max(memoryPeakMb, await browserMemoryMb())), 500);
  const imported = await importPhotos(page, photos.paths);
  clearInterval(memorySampling);
  const memoryAfterMb = await browserMemoryMb();
  const layoutChangeMs: Record<string, ReturnType<typeof summary>> = {};
  for (const [layout, count] of [["Grid", "Columns"], ["Rows", "Rows"], ["Columns", "Columns"], ["Mosaic", undefined]] as const) {
    await page.getByRole("radio", { name: layout }).click();
    layoutChangeMs[layout] = summary([
      ...(await pressSlider(page, "Space between photos", ["ArrowLeft", "ArrowRight"])),
      ...(count ? await pressSlider(page, count, ["ArrowRight", "ArrowLeft"]) : []),
    ]);
  }
  const moving = await panAndZoom(page);
  const zoomedIn = { sharpAfterMs: await zoomInUntilSharp(page), wholeBrowserMemoryMb: await browserMemoryMb() };
  const stats = await page.evaluate(() => window.rendererStats());
  await page.close();

  const mainThread = await traceImport(photos.paths);
  const camera = await traceImport(cameraPhotos.paths);
  const softwareGraphics = /swiftshader|llvmpipe|software/i.test(stats.gpuName);

  const results = {
    machine: `${cpus()[0]?.model.trim()}, ${cpus().length} cores`,
    gpuName: stats.gpuName,
    browser: `Chromium ${browser.version()}`,
    import: {
      photos: photos.paths.length,
      photoSize: photos.size,
      photoFileKb: photos.averageKb,
      ...imported,
      wholeBrowserMemoryMb: { before: memoryBeforeMb, peak: memoryPeakMb, after: memoryAfterMb },
      mainThread,
    },
    layoutChangeMs,
    panAndZoom: { mainThreadMsPerFrame: summary(moving.frameMs), framesPerSecond: moving.framesPerSecond },
    zoomedIn: { ...zoomedIn, sharperCopies: stats.sharperCopyCount },
    drawCalls: stats.drawCalls,
    thumbnails: stats.thumbnailCount,
    textureMb: round(stats.textureBytes / 1e6),
    cameraPhotos: { photos: CAMERA_PHOTO_COUNT, photoSize: cameraPhotos.size, photoFileKb: cameraPhotos.averageKb, mainThread: camera },
  };
  await mkdir(join(root, "bench-results"), { recursive: true });
  await writeFile(join(root, "bench-results", "latest.json"), JSON.stringify(results, null, 2));
  console.log(JSON.stringify(results, null, 2));

  const longestLayoutChange = Math.max(...Object.values(layoutChangeMs).map(({ longest }) => longest));
  targets = {
    [`Layout change under ${LAYOUT_TARGET_MS} ms, every layout`]: longestLayoutChange < LAYOUT_TARGET_MS ? "met" : "not met",
    [`No main-thread task over ${TASK_TARGET_MS} ms, ${photos.paths.length} photos`]: taskVerdict(mainThread, softwareGraphics),
    [`No main-thread task over ${TASK_TARGET_MS} ms, 12 MP photos`]: taskVerdict(camera, softwareGraphics),
    "60 fps while panning and zooming": softwareGraphics ? "not provable here" : moving.framesPerSecond >= 59 ? "met" : "not met",
  };
} finally {
  await browser.close();
  await server.close();
  await rm(folder, { recursive: true });
}
for (const [target, verdict] of Object.entries(targets)) console.log(`${verdict.padEnd(18)} ${target}`);
if (Object.values(targets).includes("not provable here"))
  console.log("Not provable here: this machine draws with software, on the processor. Frames and tasks wait for that, which a real GPU avoids.");
process.exitCode = Object.values(targets).includes("not met") ? 1 : 0;

type Verdict = "met" | "not met" | "not provable here";

/** With software graphics a long task can be all waiting. One that is long by its own work misses the target anywhere. */
function taskVerdict({ longestTasks, mostProcessorMs }: MainThreadUse, softwareGraphics: boolean): Verdict {
  if (longestTasks[0]!.wallMs <= TASK_TARGET_MS) return "met";
  return softwareGraphics && mostProcessorMs <= TASK_TARGET_MS ? "not provable here" : "not met";
}

async function photosIn(path: string) {
  const names = (await readdir(path)).filter((name) => !name.startsWith(".")).sort();
  const paths = names.map((name) => join(path, name));
  const bytes = await Promise.all(paths.map(async (path) => (await stat(path)).size));
  return { paths, size: "mixed", averageKb: Math.round(bytes.reduce((sum, size) => sum + size, 0) / paths.length / 1000) };
}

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
  return { paths, size: `${size.width}x${size.height}`, averageKb: Math.round(files.reduce((sum, file) => sum + file.buffer.length, 0) / files.length / 1000) };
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

async function importPhotos(page: Page, paths: readonly string[]) {
  await page.locator("#choose-photos").setInputFiles(paths);
  await page.waitForFunction(() => performance.getEntriesByName("import-finished").length > 0, undefined, { polling: 100, timeout: 120_000 });
  const times = await page.evaluate(() => {
    const at = (name: string) => performance.getEntriesByName(name)[0]!.startTime;
    return { first: at("first-thumbnail") - at("import-started"), all: at("import-finished") - at("import-started") };
  });
  return { firstThumbnailMs: round(times.first), allThumbnailsMs: round(times.all) };
}

/** Memory of every browser process. Memory they share is counted once for each, so this is on the high side. */
async function browserMemoryMb(): Promise<number> {
  const session = await browser.newBrowserCDPSession();
  const { processInfo } = await session.send("SystemInfo.getProcessInfo");
  await session.detach();
  const residentKb = execFileSync("ps", ["-o", "rss=", "-p", processInfo.map(({ id }) => id).join(",")], { encoding: "utf8" });
  return Math.round(residentKb.trim().split("\n").reduce((sum, kb) => sum + Number(kb), 0) / 1024);
}

async function traceImport(paths: readonly string[]): Promise<MainThreadUse> {
  const page = await openApp();
  await browser.startTracing(page, { categories: ["disabled-by-default-devtools.timeline", "blink.user_timing", "gpu"] });
  await importPhotos(page, paths);
  const trace = JSON.parse((await browser.stopTracing()).toString()) as { traceEvents: TraceEvent[] };
  await page.close();
  return mainThreadUse(trace.traceEvents);
}

/** Times are in microseconds. `tdur` is the processor time in `dur`. */
interface TraceEvent {
  readonly name: string;
  readonly pid: number;
  readonly tid: number;
  readonly ts: number;
  readonly dur?: number;
  readonly tdur?: number;
}

interface TaskTime {
  readonly wallMs: number;
  /** Time spent working, not waiting for graphics or for a free processor core. */
  readonly processorMs: number;
  readonly waitingForGraphicsMs: number;
}

interface MainThreadUse {
  /** The task that hands the files over. A blank page has it too, so it isn't held against the target. */
  readonly fileHandover: TaskTime;
  /** The three longest after that. The numbers below leave the handover out too. */
  readonly longestTasks: readonly TaskTime[];
  readonly tasksOverTarget: number;
  readonly mostProcessorMs: number;
}

/** The tasks on the page's main thread, from the one in which the files arrive until the last photo is in. */
function mainThreadUse(events: readonly TraceEvent[]): MainThreadUse {
  const start = events.find((event) => event.name === "import-started");
  const end = events.find((event) => event.name === "import-finished");
  if (!start || !end) throw new Error("The trace has no import in it");
  const during = events.filter(
    ({ pid, tid, ts, dur = 0 }) => pid === start.pid && tid === start.tid && ts + dur >= start.ts && ts <= end.ts,
  );
  const graphicsWaits = during.filter(({ name }) => name === "ImplementationBase::WaitForCmd");
  const [fileHandover, ...tasks] = during
    .filter(({ name, dur = 0 }) => name === "RunTask" && dur >= 1000) // The browser gives no processor time for the tiniest.
    .sort((a, b) => a.ts - b.ts)
    .map(({ ts, dur = 0, tdur }): TaskTime => {
      if (tdur === undefined) throw new Error("The trace has no processor times in it");
      const waiting = graphicsWaits.reduce((sum, wait) => (wait.ts >= ts && wait.ts < ts + dur ? sum + (wait.dur ?? 0) : sum), 0);
      return { wallMs: round(dur / 1000), processorMs: round(tdur / 1000), waitingForGraphicsMs: round(waiting / 1000) };
    });
  if (!fileHandover || tasks.length === 0) throw new Error("The trace has no main-thread tasks in it");
  return {
    fileHandover,
    longestTasks: tasks.toSorted((a, b) => b.wallMs - a.wallMs).slice(0, 3),
    tasksOverTarget: tasks.filter((task) => task.wallMs > TASK_TARGET_MS).length,
    mostProcessorMs: Math.max(...tasks.map((task) => task.processorMs)),
  };
}

/** Presses the keys in turn. From each key press to the end of the frame that draws its result, which includes waiting for that frame. */
async function pressSlider(page: Page, name: string, keys: readonly string[]): Promise<number[]> {
  const durations: number[] = [];
  await page.getByRole("slider", { name }).focus();
  for (let i = 0; i < SLIDER_PRESSES; i++) {
    await page.evaluate(() => (window.drawnFrames = []));
    await page.keyboard.press(keys[i % keys.length]!);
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

/** From the last zoom step until every photo on screen has all the pixels it can get. */
async function zoomInUntilSharp(page: Page): Promise<number> {
  await page.waitForTimeout(500); // Lets what came before finish.
  const level = await page.locator("#zoom-level").textContent();
  await page.keyboard.down("Control");
  for (let i = 0; i < 8; i++) await page.mouse.wheel(0, -25);
  await page.keyboard.up("Control");
  await page.waitForFunction((before) => document.querySelector("#zoom-level")!.textContent !== before, level);
  const zoomedAt = await page.evaluate(() => (performance.clearMarks("photos-sharp"), performance.now()));
  await page.waitForFunction(() => performance.getEntriesByName("photos-sharp").length > 0, undefined, { polling: 50, timeout: 60_000 });
  return round((await page.evaluate(() => performance.getEntriesByName("photos-sharp")[0]!.startTime)) - zoomedAt);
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
