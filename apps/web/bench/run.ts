/**
 * Imports 1,000 photos into the built app and measures how it feels. Exits with 1 when a target is missed.
 * Give a folder to use your own photos: npm run bench -w @quilto/web -- path/to/photos
 *
 * The browser has no window here, and then it often draws with software. To measure your real graphics card, in a
 * visible window: npm run bench:gpu -w @quilto/web
 * Leave that window in front until it closes. Add "-- --pixel-ratio 3" to draw as many pixels as a phone does.
 */
import { execFileSync } from "node:child_process";
import { link, mkdir, mkdtemp, readdir, rm, stat, writeFile } from "node:fs/promises";
import { cpus, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { chromium } from "@playwright/test";
import type { Page } from "@playwright/test";
import type { RendererStats } from "@quilto/renderer";
import { build, preview } from "vite";
import { generatePhotos } from "../e2e/generated-photos.ts";

const PHOTO_COUNT = 1000;
const PHOTO = { width: 1600, height: 1200 };
const CAMERA_PHOTO_COUNT = 24;
const CAMERA_PHOTO = { width: 4000, height: 3000 };
/** Even, so a slider ends where it began and every press changes the picture. */
const SLIDER_PRESSES = 16;
/** Photos with different contents. The rest are the same files under other names, decoded just the same. */
const DISTINCT_PHOTOS = 8;
/** The targets in AGENTS.md. */
const LAYOUT_TARGET_MS = 50;
const TASK_TARGET_MS = 50;
const FRAMES_PER_SECOND_TARGET = 60;
/** Each of panning and zooming, about two seconds. */
const MOVING_FRAMES = 120;
const LOCKED_PHOTOS = 100;
/** Asks for frames like the app does but draws nothing, to show the best this browser and screen can do. */
const BLANK_PAGE = `data:text/html,<canvas id="collage"></canvas>
  <script>document.querySelector("canvas").addEventListener("wheel", () => requestAnimationFrame(() => {}))</script>`;

interface FrameRecord {
  /** The browser's time for the frame, the same for everything that runs in it. */
  readonly time: number;
  readonly started: number;
  readonly ended: number;
}
declare global {
  interface Window {
    drawnFrames: FrameRecord[];
    keyPressedAt: number;
    /** Not recorded in drawnFrames. */
    requestUnrecordedFrame: typeof requestAnimationFrame;
    rendererStats(): RendererStats;
  }
}

const { values: options, positionals } = parseArgs({
  options: { visible: { type: "boolean", default: false }, "pixel-ratio": { type: "string" } },
  allowPositionals: true,
});
const root = join(import.meta.dirname, "..");
const folder = await mkdtemp(join(tmpdir(), "quilto-bench-"));
await build({ root, logLevel: "warn" });
const server = await preview({ root, logLevel: "warn", preview: { port: 4184 } });
const browser = options.visible ? await openVisibleBrowser() : await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });
let targets: Record<string, Verdict>;
try {
  const ownFolder = positionals[0];
  const photos = ownFolder ? await photosIn(resolve(process.env.INIT_CWD ?? ".", ownFolder)) : await writePhotos("photos", PHOTO_COUNT, PHOTO);
  const cameraPhotos = await writePhotos("camera", CAMERA_PHOTO_COUNT, CAMERA_PHOTO);

  // Recording a trace takes time and memory, so those are measured in an import without one.
  const appUrl = `${server.resolvedUrls!.local[0]}?stats`;
  const page = await openPage(appUrl);
  const memoryBeforeMb = await browserMemoryMb();
  let memoryPeakMb = memoryBeforeMb;
  const memorySampling = setInterval(async () => (memoryPeakMb = Math.max(memoryPeakMb, await browserMemoryMb())), 500);
  const imported = await importPhotos(page, photos.paths);
  clearInterval(memorySampling);
  const memoryAfterMb = await browserMemoryMb();
  const layoutChangeMs: Record<string, ReturnType<typeof summary>> = {};
  for (const [layout, count] of [["Grid", "Columns"], ["Rows", "Rows"], ["Columns", "Columns"], ["One large", undefined], ["In the middle", undefined], ["Scatter", undefined], ["Mosaic", undefined]] as const) {
    await page.getByRole("radio", { name: layout }).click();
    layoutChangeMs[layout] = summary([
      ...(await pressSlider(page, layout === "Scatter" ? "Space around the edge" : "Space between photos", ["ArrowLeft", "ArrowRight"])),
      ...(count ? await pressSlider(page, count, ["ArrowRight", "ArrowLeft"]) : []),
    ]);
  }
  const panning = await framesWhile(page, "panning");
  const zooming = await framesWhile(page, "zooming");
  const draggingPhoto = { swapping: await dragPhoto(page), movingInFreeform: await dragInFreeform(page) };
  const zoomedIn = { sharpAfterMs: await zoomInUntilSharp(page), wholeBrowserMemoryMb: await browserMemoryMb() };
  const stats = await page.evaluate(() => window.rendererStats());
  const zoomingWithLocks = await zoomWithLocks(page);
  const pixelsDrawn = await page.locator("#collage").evaluate((canvas: HTMLCanvasElement) => `${canvas.width}x${canvas.height}`);
  await page.close();
  const blankPage = await openPage(BLANK_PAGE);
  const onBlankPage = await framesWhile(blankPage, "panning");
  await blankPage.close();

  const chosen = await traceImport(appUrl, photos.paths, choosePhotos);
  const dropped = await traceImport(appUrl, photos.paths, dropPhotos);
  const camera = await traceImport(appUrl, cameraPhotos.paths, choosePhotos);
  const softwareGraphics = /swiftshader|llvmpipe|software|basic render/i.test(stats.gpuName);

  const results = {
    machine: `${cpus()[0]?.model.trim()}, ${cpus().length} cores`,
    gpuName: stats.gpuName,
    graphics: softwareGraphics ? "software" : "real GPU",
    pixelsDrawn,
    browser: `Chromium ${browser.version()}`,
    import: {
      photos: photos.paths.length,
      photoSize: photos.size,
      photoFileKb: photos.averageKb,
      ...imported,
      wholeBrowserMemoryMb: { before: memoryBeforeMb, peak: memoryPeakMb, after: memoryAfterMb },
      mainThread: chosen,
      mainThreadWhenDropped: dropped,
    },
    layoutChangeMs,
    framesPerSecond: { panning: panning.perSecond, zooming: zooming.perSecond, blankPage: onBlankPage.perSecond },
    /** Per step of a drag: handling the pointer event and drawing the frame. */
    photoDragMs: draggingPhoto,
    mainThreadMsPerFrame: summary([...panning.ms, ...zooming.ms]),
    zoomingWithLocksMs: zoomingWithLocks,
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
  console.log(`\nGraphics: ${stats.gpuName} (${results.graphics})`);
  // Screens that say 60 are often a little slower, such as 59.94.
  const reachesTarget = (...rates: number[]) => Math.min(...rates) >= FRAMES_PER_SECOND_TARGET - 1;
  targets = {
    [`Layout change under ${LAYOUT_TARGET_MS} ms, every layout`]: longestLayoutChange < LAYOUT_TARGET_MS ? "met" : "not met",
    [`No main-thread task over ${TASK_TARGET_MS} ms, ${photos.paths.length} photos chosen`]: taskVerdict(chosen, softwareGraphics),
    [`No main-thread task over ${TASK_TARGET_MS} ms, ${photos.paths.length} photos dropped`]: taskVerdict(dropped, softwareGraphics),
    [`No main-thread task over ${TASK_TARGET_MS} ms, 12 MP photos`]: taskVerdict(camera, softwareGraphics),
    [`${FRAMES_PER_SECOND_TARGET} fps while panning and zooming`]:
      softwareGraphics || !reachesTarget(onBlankPage.perSecond) ? "not provable here"
      : reachesTarget(panning.perSecond, zooming.perSecond) ? "met" : "not met",
  };
} finally {
  await browser.close();
  await server.close();
  await rm(folder, { recursive: true });
}
for (const [target, verdict] of Object.entries(targets)) console.log(`${verdict.padEnd(18)} ${target}`);
if (Object.values(targets).includes("not provable here"))
  console.log("Not provable here: the browser draws with software, so frames and tasks wait for the processor, or even a blank page stays below 60 fps.");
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

/** Your own Chrome, or the browser that comes with Playwright if there is none. */
async function openVisibleBrowser() {
  const visible = { headless: false, args: ["--window-size=1440,1000"] };
  return chromium.launch({ ...visible, channel: "chrome" }).catch(() => chromium.launch(visible));
}

async function openPage(url: string): Promise<Page> {
  const pixelRatio = options["pixel-ratio"];
  const page = await browser.newPage(
    options.visible && !pixelRatio
      ? { viewport: null } // The window's own size and pixel ratio.
      : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: Number(pixelRatio ?? 1) },
  );
  await page.addInitScript(() => {
    window.drawnFrames = [];
    const request = window.requestAnimationFrame.bind(window);
    window.requestUnrecordedFrame = request;
    window.requestAnimationFrame = (callback) =>
      request((time) => {
        const started = performance.now();
        callback(time);
        window.drawnFrames.push({ time, started, ended: performance.now() });
      });
    window.addEventListener("keydown", () => (window.keyPressedAt = performance.now()), { capture: true });
  });
  await page.goto(url);
  return page;
}

async function choosePhotos(page: Page, paths: readonly string[]): Promise<void> {
  await page.locator("#choose-photos").setInputFiles(paths);
}

async function dropPhotos(page: Page, paths: readonly string[]): Promise<void> {
  const session = await page.context().newCDPSession(page);
  const data = { items: [], files: [...paths], dragOperationsMask: 1 };
  for (const type of ["dragEnter", "dragOver", "drop"] as const)
    await session.send("Input.dispatchDragEvent", { type, x: 300, y: 300, data });
}

async function importPhotos(page: Page, paths: readonly string[], give = choosePhotos) {
  await give(page, paths);
  await page.waitForFunction(() => performance.getEntriesByName("import-finished").length > 0, undefined, { polling: 100, timeout: 120_000 });
  const times = await page.evaluate(() => {
    const at = (name: string) => performance.getEntriesByName(name)[0]!.startTime;
    return { first: at("first-thumbnail") - at("import-started"), all: at("import-finished") - at("import-started") };
  });
  return { firstThumbnailMs: round(times.first), allThumbnailsMs: round(times.all) };
}

/** Memory of every browser process. Memory they share is counted once for each, so this is on the high side. */
async function browserMemoryMb(): Promise<number> {
  if (process.platform === "win32") return NaN; // It has no ps.
  const session = await browser.newBrowserCDPSession();
  const { processInfo } = await session.send("SystemInfo.getProcessInfo");
  await session.detach();
  const residentKb = execFileSync("ps", ["-o", "rss=", "-p", processInfo.map(({ id }) => id).join(",")], { encoding: "utf8" });
  return Math.round(residentKb.trim().split("\n").reduce((sum, kb) => sum + Number(kb), 0) / 1024);
}

async function traceImport(url: string, paths: readonly string[], give: typeof choosePhotos): Promise<MainThreadUse> {
  const page = await openPage(url);
  await browser.startTracing(page, { categories: ["devtools.timeline", "disabled-by-default-devtools.timeline", "blink.user_timing", "gpu"] });
  await importPhotos(page, paths, give);
  const trace = JSON.parse((await browser.stopTracing()).toString()) as { traceEvents: TraceEvent[] };
  await page.close();
  return mainThreadUse(trace.traceEvents);
}

/** Times are in microseconds. `tts` and `tdur` are `ts` and `dur` in processor time. */
interface TraceEvent {
  readonly name: string;
  readonly pid: number;
  readonly tid: number;
  readonly ts: number;
  readonly dur?: number;
  readonly tts?: number;
  readonly tdur?: number;
  readonly args?: { readonly data?: { readonly type?: string } };
}

type Moment = Required<Pick<TraceEvent, "ts" | "tts">>;

interface TaskTime {
  readonly wallMs: number;
  /** Time spent working, not waiting for graphics or for a free processor core. */
  readonly processorMs: number;
  readonly waitingForGraphicsMs: number;
}

interface MainThreadUse {
  /**
   * The browser's work before it tells the page about the files. A blank page has it too, so it isn't held against
   * the target. The rest of that task is: it counts as a task of its own below.
   */
  readonly fileHandover: TaskTime;
  readonly appPartOfHandoverTask: TaskTime;
  readonly longestTasks: readonly TaskTime[];
  readonly tasksOverTarget: number;
  readonly mostProcessorMs: number;
}

/** The tasks on the page's main thread, from the event that gives it the files until the last photo is in. */
function mainThreadUse(events: readonly TraceEvent[]): MainThreadUse {
  const end = events.find((event) => event.name === "import-finished");
  const mainThread = events.filter(({ pid, tid }) => pid === end?.pid && tid === end.tid).sort((a, b) => a.ts - b.ts);
  // Choosing files also fires "input", just before "change".
  const filesArrive = mainThread.find(({ name, args }) => name === "EventDispatch" && /^(input|change|drop)$/.test(args?.data?.type ?? ""));
  if (!end || !filesArrive) throw new Error("The trace has no import in it");
  const graphicsWaits = mainThread.filter(({ name }) => name === "ImplementationBase::WaitForCmd");
  const taskTime = (from: Moment, to: Moment): TaskTime => {
    const waiting = graphicsWaits.reduce((sum, wait) => (wait.ts >= from.ts && wait.ts < to.ts ? sum + (wait.dur ?? 0) : sum), 0);
    return { wallMs: round((to.ts - from.ts) / 1000), processorMs: round((to.tts - from.tts) / 1000), waitingForGraphicsMs: round(waiting / 1000) };
  };
  const [handoverTask, ...laterTasks] = mainThread
    .filter(({ name, ts, dur = 0 }) => name === "RunTask" && dur >= 1000 && ts + dur >= filesArrive.ts && ts <= end.ts) // The browser gives no processor time for the tiniest.
    .map((task) => ({ from: startOf(task), to: { ts: task.ts + task.dur!, tts: startOf(task).tts + task.tdur! } }));
  if (!handoverTask || handoverTask.from.ts > filesArrive.ts) throw new Error("The trace has no task in which the files arrive");
  const appPartOfHandoverTask = taskTime(startOf(filesArrive), handoverTask.to);
  const tasks = [appPartOfHandoverTask, ...laterTasks.map(({ from, to }) => taskTime(from, to))];
  return {
    fileHandover: taskTime(handoverTask.from, startOf(filesArrive)),
    appPartOfHandoverTask,
    longestTasks: tasks.toSorted((a, b) => b.wallMs - a.wallMs).slice(0, 3),
    tasksOverTarget: tasks.filter((task) => task.wallMs > TASK_TARGET_MS).length,
    mostProcessorMs: Math.max(...tasks.map((task) => task.processorMs)),
  };
}

function startOf({ name, ts, tts }: TraceEvent): Moment {
  if (tts === undefined) throw new Error(`The trace has no processor time for ${name}`);
  return { ts, tts };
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

/**
 * Moves the view one step in every frame, from inside the page. Playwright's own wheel input takes about two frames
 * for each step, which would keep even a blank page at 30 fps.
 */
async function framesWhile(page: Page, movement: "panning" | "zooming") {
  const frames = await page.evaluate(async ({ movement, steps }) => {
    const canvas = document.querySelector("#collage")!;
    const box = canvas.getBoundingClientRect();
    const middle = { clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 };
    const nextFrame = () => new Promise(window.requestUnrecordedFrame);
    await nextFrame();
    window.drawnFrames = [];
    for (let i = 0; i < steps; i++) {
      const turn = (i / steps) * 2 * Math.PI;
      const step = movement === "panning"
        ? { deltaX: 20 * Math.cos(turn), deltaY: 20 * Math.sin(turn) } // Around in a circle.
        : { deltaY: i < steps / 2 ? -5 : 5, ctrlKey: true }; // About 20 times closer, and back.
      canvas.dispatchEvent(new WheelEvent("wheel", { ...step, ...middle, bubbles: true, cancelable: true }));
      await nextFrame();
    }
    await nextFrame();
    return window.drawnFrames;
  }, { movement, steps: MOVING_FRAMES });
  const times = [...new Set(frames.map((frame) => frame.time))];
  if (times.length < 2) throw new Error("Nothing was drawn");
  return {
    ms: frames.map((frame) => frame.ended - frame.started),
    perSecond: round(((times.length - 1) * 1000) / (times.at(-1)! - times[0]!)),
  };
}

/** Every padlock is drawn in every frame, on a corner that no other photo covers. */
async function zoomWithLocks(page: Page) {
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Fit" }).click();
  await page.getByRole("radio", { name: "Scatter" }).click();
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  let locked = 0;
  for (let i = 0; i < LOCKED_PHOTOS; i++) {
    await page.keyboard.press(i % 20 === 19 ? "ArrowDown" : i % 40 < 20 ? "ArrowRight" : "ArrowLeft");
    // Finds and clicks in one step: the button of a locked photo says "Unlock".
    locked += await page.evaluate(async () => {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const lock = document.querySelector<HTMLElement>('[aria-label="Lock place"]');
      if (!lock?.checkVisibility()) return 0;
      lock.click();
      return 1;
    });
  }
  await page.locator("#collage").focus();
  await page.keyboard.press("Escape");
  return { locked, ...summary((await framesWhile(page, "zooming")).ms) };
}

async function dragInFreeform(page: Page) {
  await page.getByRole("radio", { name: "Freeform" }).click();
  return dragPhoto(page);
}

/** Moves the photo in the middle around in a circle, one step in every frame. */
async function dragPhoto(page: Page) {
  await page.getByRole("button", { name: "Fit" }).click();
  await page.waitForTimeout(500); // Lets what came before finish.
  const box = (await page.locator("#collage").boundingBox())!;
  const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(middle.x, middle.y);
  await page.mouse.down();
  const steps = await page.evaluate(async ({ middle, count }) => {
    const canvas = document.querySelector("#collage")!;
    const nextFrame = () => new Promise(window.requestUnrecordedFrame);
    await nextFrame();
    const steps: number[] = [];
    for (let i = 0; i < count; i++) {
      window.drawnFrames = [];
      const turn = (i / count) * 2 * Math.PI;
      const started = performance.now();
      canvas.dispatchEvent(new PointerEvent("pointermove", {
        pointerId: 1, pointerType: "mouse", buttons: 1, clientX: middle.x + 150 * Math.sin(turn), clientY: middle.y + 150 * (1 - Math.cos(turn)), bubbles: true,
      }));
      const handled = performance.now() - started;
      await nextFrame();
      await nextFrame();
      steps.push(handled + window.drawnFrames.reduce((sum, frame) => sum + frame.ended - frame.started, 0));
    }
    return steps;
  }, { middle, count: MOVING_FRAMES });
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await page.keyboard.press("Escape");
  return summary(steps);
}

/** From the last zoom step until every photo on screen has all the pixels it can get. */
async function zoomInUntilSharp(page: Page): Promise<number> {
  await page.waitForTimeout(500); // Lets what came before finish.
  await page.getByRole("button", { name: "Fit" }).click();
  for (let i = 0; i < 9; i++) await page.getByRole("button", { name: "Zoom in" }).click();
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
