/**
 * Imports 1,000 photos into the built app and measures how it feels. Exits with 1 when a target is missed.
 * Give a folder to use your own photos: npm run bench -w @quilto/web -- path/to/photos
 *
 * Imports are also measured without drawing. With software graphics most of a long task is waiting for the picture, so
 * only that shows whether a pause is the app's own. What misses a target for its tasks is measured twice more, and the middle
 * one of the three counts.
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
import type { Renderer, RendererStats } from "@quilto/renderer";
import { build, preview } from "vite";
import { adjusting } from "../e2e/adjusting.ts";
import { generatePhotos } from "../e2e/generated-photos.ts";
import { measureUntilSure } from "./judging.ts";
import type { Verdict } from "./judging.ts";
import { calculateReference, drawReference } from "./reference.ts";
import { timeWords } from "./shape.ts";

const PHOTO_COUNT = 1000;
const PHOTO = { width: 1600, height: 1200 };
const SOME_PHOTO_COUNT = 300;
const CAMERA_PHOTO_COUNT = 24;
const SOME_MORE_PHOTOS = 20;
const CAMERA_PHOTO = { width: 4000, height: 3000 };
/** Even, so a slider ends where it began and every press changes the picture. */
const SLIDER_PRESSES = 16;
/** Right after an import. */
const STEPS_RIGHT_AFTER = 40;
/** Photos with different contents. The rest are the same files under other names, decoded just the same. */
const DISTINCT_PHOTOS = 8;
/** The targets in AGENTS.md. */
const LAYOUT_TARGET_MS = 50;
/** Of all layout changes that are measured, more than this many held up ones are no accident. */
const MOST_HELD_UP_CHANGES = 2;
const TASK_TARGET_MS = 50;
const FRAMES_PER_SECOND_TARGET = 60;
/** Of our own work for one step of moving a photo. A phone is several times slower, and all of it has to fit into a frame. */
const MOVING_STEP_TARGET_MS = 8;
/**
 * What a frame and a change of the layout may cost, in times of the fixed work in reference.ts. Twelve runs on six machines at GitHub, with five
 * kinds of processors, gave 0.50 to 0.59 for a frame and 3.8 to 4.7 for the layouts. With the shapes in every photo's shader (#1464), a frame
 * took 0.59 to 0.77. Until December 2026, zooming followed panning by the wheel, which left the collage aside, so half of the frames were
 * mostly empty. Now all of them show the collage: two runs gave 1.39 and 1.43, and the version before takes as long when it is measured
 * like this. Raise one only for something that is worth it, and say so.
 */
const MOST_FRAME_COST = 1.65;
const MOST_LAYOUT_COST = 5.3;
/** In times of the middle one of all layouts, because one that got slower hardly shows in their sum. In 8 runs on two kinds of machines, the slowest took 1.23 times as long. */
const MOST_FOR_ONE_LAYOUT = 1.5;
/** Each of panning and zooming, about two seconds. */
const MOVING_FRAMES = 120;
const LOCKED_PHOTOS = 100;
/** On 10 pages. */
const PHOTOS_ON_PAGES = 60;
/** Asks for frames like the app does but draws nothing, to show the best this browser and screen can do. */
const BLANK_PAGE = `data:text/html,<canvas id="collage"></canvas>
  <script>for (const type of ["wheel", "keydown"]) document.querySelector("canvas").addEventListener(type, () => requestAnimationFrame(() => {}))</script>`;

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
    /** No frame has started since the last key. */
    isKeyToShow: boolean;
    /** Not recorded in drawnFrames. */
    requestUnrecordedFrame: typeof requestAnimationFrame;
    rendererStats(): RendererStats;
    renderer: Renderer;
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
  const workBefore = await processorSeconds();
  const imported = await importPhotos(page, photos.paths);
  const workAfter = await processorSeconds();
  clearInterval(memorySampling);
  const memoryAfterMb = await browserMemoryMb();
  const drawsInSoftware = isSoftware((await page.evaluate(() => window.rendererStats())).gpuName);
  const layoutChangeMs: Record<string, ReturnType<typeof summary> & { readonly processorMsOfLongest: number; readonly usualProcessorMs: number }> = {};
  const longLayoutChanges: string[] = []; // Of all runs, for the end.
  const layoutVerdicts: Verdict[] = [];
  let heldUpChanges = 0;
  let usualLayoutMs = 0; // Of the processor, for one change of each layout.
  /** The first run is the one that is reported. A single change among hundreds can also be long by chance, so a layout that misses the target is measured twice more. */
  const measureChanges = async (layout: string, press: () => Promise<readonly number[]>) => {
    const { runs, verdicts } = await measureUntilSure(async () => {
      await browser.startTracing(page, { categories: ["blink.user_timing"] }); // Only the marks, which take next to no time.
      const wallMs = await press();
      const processorMs = processorMsBetween(await stopTracing(), "key-pressed", "change-drawn");
      if (processorMs.length !== wallMs.length) throw new Error(`The trace misses changes of ${layout}`);
      return { wallMs, processorMs, long: processorMs.filter((_, i) => wallMs[i]! >= LAYOUT_TARGET_MS) };
    }, ({ long }) => ({ [layout]: changesVerdict(long, drawsInSoftware) }));
    const { wallMs, processorMs, long } = runs[0]!;
    layoutChangeMs[layout] = { ...summary(wallMs), processorMsOfLongest: round(processorMs[wallMs.indexOf(Math.max(...wallMs))]!), usualProcessorMs: summary(processorMs).median };
    if (!layout.includes("Graffiti")) usualLayoutMs += summary(processorMs).median;
    if (runs.length === 1) heldUpChanges += long.length;
    else longLayoutChanges.push(`${layout}: ${runs.map((run) => run.long.map(round).join(" and ") || "none").join(", ")}`);
    layoutVerdicts.push(verdicts[layout]!);
  };
  for (const [layout, count] of [["Grid", "Columns"], ["Rows", "Rows"], ["Columns", "Columns"], ["Large photos", undefined], ["In the middle", undefined], ["Scatter", undefined], ["Patchwork", undefined]] as const) {
    await page.getByRole("radio", { name: layout, exact: true }).click();
    await measureChanges(layout, async () => [
      ...(await pressSlider(page, layout === "Scatter" ? "Padding" : "Gap", ["ArrowLeft", "ArrowRight"])),
      ...(count ? await pressSlider(page, count, ["ArrowRight", "ArrowLeft"]) : []),
    ]);
  }
  await page.locator("aside > details > summary", { hasText: "Background" }).click();
  await page.locator("#pattern-on-top > summary").click();
  await page.locator("#patterns-on-top label", { hasText: "Graffiti" }).click();
  await page.waitForTimeout(5000); // Until it is loaded and built.
  await measureChanges("Graffiti's own sliders", async () => { // Each press draws the pattern again.
    const wallMs: number[] = [];
    for (const name of ["Strength", "Size", "Turn"]) wallMs.push(...(await pressSlider(page, name, name === "Turn" ? ["ArrowRight", "ArrowLeft"] : ["ArrowLeft", "ArrowRight"])));
    return wallMs;
  });
  await page.locator("aside > details > summary", { hasText: "Layout" }).first().click(); // The next ones choose a layout.
  await page.getByRole("radio", { name: "Grid", exact: true }).click();
  await measureChanges("Grid with Graffiti on top", async () => [...(await pressSlider(page, "Gap", ["ArrowLeft", "ArrowRight"])), ...(await pressSlider(page, "Columns", ["ArrowRight", "ArrowLeft"]))]);
  const [firstWord, ...words] = timeWords(PHOTO_COUNT);
  const longestWordPartMs = Math.max(...words.map(({ longestPartMs }) => longestPartMs));
  const withGraffiti = { panning: await framesWhile(page, "panning"), zooming: await framesWhile(page, "zooming"), swapping: await dragPhoto(page) };
  // Everything from here on is without a pattern and with the last layout from above, as before there were patterns, so that all runs can be compared.
  await page.locator("aside > details > summary", { hasText: "Background" }).click();
  await page.locator("#patterns-on-top label", { hasText: "None" }).click();
  await page.locator("aside > details > summary", { hasText: "Layout" }).first().click();
  await page.getByRole("radio", { name: "Patchwork", exact: true }).click();
  await page.getByRole("button", { name: "Fit" }).click();
  await page.waitForTimeout(500);
  const secondsBefore = (await processorSeconds()).graphics;
  const panning = await framesWhile(page, "panning");
  const zooming = await framesWhile(page, "zooming");
  const graphicsMsPerFrame = (((await processorSeconds()).graphics - secondsBefore) * 1000) / (2 * MOVING_FRAMES);
  const draggingPhoto = { swapping: await dragPhoto(page), movingInFreeform: await dragInFreeform(page) };
  const zoomedIn = { sharpAfterMs: await zoomInUntilSharp(page), wholeBrowserMemoryMb: await browserMemoryMb() };
  const stats = await page.evaluate(() => window.rendererStats());
  const zoomingWithLocks = await zoomWithLocks(page);
  const pixelsDrawn = await page.locator("#collage").evaluate((canvas: HTMLCanvasElement) => `${canvas.width}x${canvas.height}`);
  await page.close();
  const blankPage = await openPage(BLANK_PAGE);
  const onBlankPage = await framesWhile(blankPage, "panning");
  const beforeReference = (await processorSeconds()).graphics;
  await drawReference(blankPage, 2 * MOVING_FRAMES);
  const reference = { graphicsMsPerFrame: (((await processorSeconds()).graphics - beforeReference) * 1000) / (2 * MOVING_FRAMES), calculatingMs: await calculateReference(blankPage) };
  await blankPage.close();
  /** In times of what the reference takes, which is about the same on every machine. */
  const slowestFirst = Object.entries(layoutChangeMs).flatMap(([layout, { usualProcessorMs }]) => (layout.includes("Graffiti") ? [] : [{ layout, ms: usualProcessorMs }])).toSorted((a, b) => b.ms - a.ms);
  const slowestLayout = slowestFirst[0]!.layout, slowestShare = Math.round((slowestFirst[0]!.ms / slowestFirst[slowestFirst.length >> 1]!.ms) * 100) / 100;
  const cost = { frame: graphicsMsPerFrame / reference.graphicsMsPerFrame, layoutChanges: usualLayoutMs / reference.calculatingMs };

  const withPagesMs = await openPages(appUrl, photos.paths.slice(0, PHOTOS_ON_PAGES));
  const softwareGraphics = drawsInSoftware;
  const taskTargets: Record<string, Verdict> = {};
  /** What counts is the first run, or the middle one of three. All of them are printed at the end. */
  const repeated: string[] = [];
  /** `targets` name the parts that have one. */
  const traceSurely = async <Use>(trace: () => Promise<Use>, targets: Readonly<Record<string, (use: Use) => TaskSummary>>) => {
    const { runs, verdicts } = await measureUntilSure(trace, (use) => Object.fromEntries(Object.entries(targets).map(([target, part]) => [target, taskVerdict(part(use), softwareGraphics)])));
    Object.assign(taskTargets, verdicts);
    const longest = ({ longestTasks: [task], mostProcessorMs }: TaskSummary) => `${task?.wallMs ?? 0} ms (${mostProcessorMs} ms of work)`;
    if (runs.length > 1) for (const [target, part] of Object.entries(targets)) repeated.push(`${target}: ${runs.map((use) => longest(part(use))).join(", ")}`);
    return runs;
  };
  const [allPhotos, somePhotos, bigPhotos] = [`${photos.paths.length} photos`, `${Math.min(SOME_PHOTO_COUNT, photos.paths.length)} photos`, `${CAMERA_PHOTO_COUNT} 12 MP photos`];
  const mainTask = `No main-thread task over ${TASK_TARGET_MS} ms`, ownTask = `No task of our own over ${TASK_TARGET_MS} ms`;
  const somePaths = photos.paths.slice(0, SOME_PHOTO_COUNT);
  const whole = (use: TaskSummary) => use, rightAfter = (use: MainThreadUse) => use.rightAfter;
  const chosen = await traceSurely(() => traceImport(appUrl, photos.paths, choosePhotos), { [`${mainTask}, ${allPhotos} chosen`]: whole, [`${mainTask}, slider right after importing ${allPhotos}`]: rightAfter });
  const dropped = await traceSurely(() => traceImport(appUrl, photos.paths, dropPhotos), { [`${mainTask}, ${allPhotos} dropped`]: whole });
  const letters = await traceSurely(() => traceLetters(appUrl, photos.paths), {
    [`${ownTask} while writing letters made of ${allPhotos}`]: ({ writing }) => writing,
    [`${ownTask}, Gap slider with such letters`]: ({ gap }) => gap,
    [`${ownTask}, Padding slider with such letters`]: ({ padding }) => padding,
    [`${ownTask}, ${SOME_MORE_PHOTOS} more photos in such letters`]: ({ adding }) => adding,
  });
  const camera = await traceSurely(() => traceImport(appUrl, cameraPhotos.paths, choosePhotos), { [`${mainTask}, ${bigPhotos}`]: whole, [`${mainTask}, slider right after importing ${bigPhotos}`]: rightAfter });
  const some = await traceSurely(() => traceImport(appUrl, somePaths, choosePhotos), { [`${mainTask}, slider right after importing ${somePhotos}`]: rightAfter });
  const withoutDrawing: Record<string, readonly MainThreadUse[]> = {};
  for (const [name, paths] of [[allPhotos, photos.paths], [somePhotos, somePaths], [bigPhotos, cameraPhotos.paths]] as const)
    withoutDrawing[name] = await traceSurely(() => traceImport(appUrl, paths, choosePhotos, false), { [`${ownTask}, ${name}`]: whole, [`${ownTask}, slider right after importing ${name}`]: rightAfter });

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
      processorSeconds: { page: round(workAfter.page - workBefore.page), graphics: round(workAfter.graphics - workBefore.graphics) },
      wholeBrowserMemoryMb: { before: memoryBeforeMb, peak: memoryPeakMb, after: memoryAfterMb },
      mainThread: chosen,
      mainThreadWhenDropped: dropped,
    },
    somePhotos: { photos: Math.min(SOME_PHOTO_COUNT, photos.paths.length), mainThread: some },
    mainThreadWithoutDrawing: withoutDrawing,
    layoutChangeMs,
    /** All work for a word of photos with people. The page does it in parts. */
    wordProcessorMs: { first: round(firstWord!.allMs), others: summary(words.map(({ allMs }) => allMs)), longestPartOfFirst: round(firstWord!.longestPartMs), longestPartOfOthers: round(longestWordPartMs) },
    letters,
    /** Until the next frame was drawn. Opening a page is meant to take no longer than another layout there. */
    withPagesMs,
    framesPerSecond: { panning: panning.perSecond, zooming: zooming.perSecond, blankPage: onBlankPage.perSecond },
    graphicsMsPerFrame: round(graphicsMsPerFrame),
    usualLayoutChangesMs: round(usualLayoutMs),
    reference: { graphicsMsPerFrame: round(reference.graphicsMsPerFrame), calculatingMs: Math.round(reference.calculatingMs * 100) / 100 },
    cost: { frame: Math.round(cost.frame * 100) / 100, layoutChanges: Math.round(cost.layoutChanges * 100) / 100 },
    /** Per step of a drag: handling the pointer event and drawing the frame. */
    photoDragMs: draggingPhoto,
    withGraffitiOnTop: { framesPerSecond: { panning: withGraffiti.panning.perSecond, zooming: withGraffiti.zooming.perSecond }, swappingMs: withGraffiti.swapping },
    mainThreadMsPerFrame: summary([...panning.ms, ...zooming.ms]),
    zoomingWithLocksMs: zoomingWithLocks,
    zoomedIn: { ...zoomedIn, sharperCopies: stats.sharperCopyCount },
    drawCalls: stats.drawCalls,
    thumbnails: stats.thumbnailCount,
    textureMb: round(stats.textureBytes / 1e6),
    finishedBackgroundMb: round(stats.finishedBackgroundBytes / 1e6),
    cameraPhotos: { photos: CAMERA_PHOTO_COUNT, photoSize: cameraPhotos.size, photoFileKb: cameraPhotos.averageKb, mainThread: camera },
  };
  await mkdir(join(root, "bench-results"), { recursive: true });
  await writeFile(join(root, "bench-results", "latest.json"), JSON.stringify(results, null, 2));
  console.log(JSON.stringify(results, null, 2));

  console.log(`\nGraphics: ${stats.gpuName} (${results.graphics})`);
  if (longLayoutChanges.length > 0) console.log(`\nThe layout changes over ${LAYOUT_TARGET_MS} ms in all three runs, where one missed the target, in ms of work:\n${longLayoutChanges.join("\n")}`);
  if (repeated.length > 0) console.log(`\nThe longest tasks of all three runs, where one missed a target. The middle one counts:\n${repeated.join("\n")}`);
  // Screens that say 60 are often a little slower, such as 59.94.
  const reachesTarget = (...rates: number[]) => Math.min(...rates) >= FRAMES_PER_SECOND_TARGET - 1;
  targets = {
    [`Layout change under ${LAYOUT_TARGET_MS} ms, every layout`]: layoutVerdicts.includes("not met") || heldUpChanges > MOST_HELD_UP_CHANGES ? "not met" : layoutVerdicts.includes("not provable here") ? "not provable here" : "met",
    [`No part over ${TASK_TARGET_MS} ms for letters made of ${PHOTO_COUNT} photos with people`]: Math.max(firstWord!.longestPartMs, longestWordPartMs) < TASK_TARGET_MS ? "met" : "not met",
    ...taskTargets,
    [`Moving a photo in Freeform under ${MOVING_STEP_TARGET_MS} ms per step, ${PHOTO_COUNT} photos`]: draggingPhoto.movingInFreeform.median < MOVING_STEP_TARGET_MS ? "met" : "not met",
    [`${FRAMES_PER_SECOND_TARGET} fps while panning and zooming`]:
      softwareGraphics || !reachesTarget(onBlankPage.perSecond) ? "not provable here"
      : reachesTarget(panning.perSecond, zooming.perSecond) ? "met" : "not met",
    ...(softwareGraphics && !ownFolder && !options["pixel-ratio"] && { // What they were measured with.
      [`A frame costs at most ${MOST_FRAME_COST} times the reference: ${results.cost.frame}`]: results.cost.frame <= MOST_FRAME_COST ? "met" : "not met",
      [`Layout changes cost at most ${MOST_LAYOUT_COST} times the reference: ${results.cost.layoutChanges}`]: results.cost.layoutChanges <= MOST_LAYOUT_COST ? "met" : "not met",
      [`No layout takes more than ${MOST_FOR_ONE_LAYOUT} times as long as the middle one: ${slowestLayout} ${slowestShare}`]: slowestShare <= MOST_FOR_ONE_LAYOUT ? "met" : "not met",
    }),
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

/** With software graphics a long task can be all waiting. One that is long by its own work misses the target anywhere. */
function isSoftware(gpuName: string): boolean {
  return /swiftshader|llvmpipe|software|basic render/i.test(gpuName);
}

/** The machine may stop for a moment. A change that is long by its own work misses the target anywhere, and so do several. */
function changesVerdict(processorMsOfLong: readonly number[], softwareGraphics: boolean): Verdict {
  if (processorMsOfLong.length === 0) return "met";
  return softwareGraphics && processorMsOfLong.length <= MOST_HELD_UP_CHANGES && processorMsOfLong.every((ms) => ms < LAYOUT_TARGET_MS) ? "not provable here" : "not met";
}

function taskVerdict({ longestTasks, mostProcessorMs }: TaskSummary, softwareGraphics: boolean): Verdict {
  if (longestTasks.length === 0 || longestTasks[0]!.wallMs <= TASK_TARGET_MS) return "met";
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

async function openPages(url: string, paths: readonly string[]): Promise<Record<"openingPage" | "otherLayout", ReturnType<typeof summary>>> {
  const page = await openPage(url);
  await importPhotos(page, paths);
  await page.evaluate(() => (document.querySelector<HTMLDetailsElement>("#pages-section")!.open = true));
  await page.locator("#pages-switch").getByRole("radio", { name: "Several pages" }).click();
  await page.locator("#page-strip").waitFor();
  const more = page.locator("#more-pages");
  while (await more.isEnabled()) await more.click();
  await page.waitForTimeout(5000); // Until the pictures of all pages are drawn.
  const timesOf = (selector: string) => page.evaluate(async (selector) => {
    const buttons = [...document.querySelectorAll<HTMLElement>(selector)];
    const times: number[] = [];
    for (let i = 1; i <= 2 * buttons.length; i++) {
      const pressedAt = performance.now();
      buttons[i % buttons.length]!.click();
      await new Promise(requestAnimationFrame);
      await new Promise((resolve) => setTimeout(resolve)); // The frame is drawn then.
      times.push(performance.now() - pressedAt);
      await new Promise((resolve) => setTimeout(resolve, 1000)); // For what follows in quiet.
    }
    return times;
  }, selector);
  const otherLayout = summary(await timesOf("#layout :is([value=grid], [value=justified], [value=masonry], [value=mosaic])"));
  const openingPage = summary(await timesOf("#page-strip li button"));
  await page.close();
  return { openingPage, otherLayout };
}

async function openPage(url: string): Promise<Page> {
  const pixelRatio = options["pixel-ratio"];
  const page = await browser.newPage(
    options.visible && !pixelRatio
      ? { viewport: null, serviceWorkers: "block" } // The window's own size and pixel ratio.
      : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: Number(pixelRatio ?? 1), serviceWorkers: "block" }, // Keeping files would be measured, too.
  );
  await page.addInitScript(() => {
    window.drawnFrames = [];
    const request = window.requestAnimationFrame.bind(window);
    window.requestUnrecordedFrame = request;
    window.requestAnimationFrame = (callback) =>
      request((time) => {
        const started = performance.now();
        const showsChange = window.isKeyToShow;
        window.isKeyToShow = false;
        callback(time);
        window.drawnFrames.push({ time, started, ended: performance.now() });
        if (showsChange) performance.mark("change-drawn");
      });
    window.addEventListener("keydown", () => {
      performance.mark("key-pressed");
      window.keyPressedAt = performance.now();
      window.isKeyToShow = true;
    }, { capture: true });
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

/**
 * How long processors have worked so far: for the page with its workers, and for graphics. Times by the clock grow with
 * whatever else the machine does, so this is what shows whether an import has become more work.
 */
async function processorSeconds(): Promise<{ page: number; graphics: number }> {
  const session = await browser.newBrowserCDPSession();
  const { processInfo } = await session.send("SystemInfo.getProcessInfo");
  await session.detach();
  const secondsOf = (type: string) => processInfo.reduce((sum, process) => (process.type === type ? sum + process.cpuTime : sum), 0);
  return { page: secondsOf("renderer"), graphics: secondsOf("GPU") };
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

/** The slider moves as soon as the import is done, when a person would start to edit. */
async function traceImport(url: string, paths: readonly string[], give: typeof choosePhotos, isDrawing = true): Promise<MainThreadUse> {
  const page = await openPage(url);
  if (!isDrawing) await page.evaluate(() => (window.renderer.draw = () => {}));
  await page.waitForTimeout(1000); // A person takes at least that long. The page gets its shaders ready meanwhile.
  await browser.startTracing(page, { categories: ["devtools.timeline", "disabled-by-default-devtools.timeline", "blink.user_timing", "gpu"] });
  const { slider } = await adjusting(page, "Gap");
  await importPhotos(page, paths, give);
  await slider.focus();
  for (let i = 0; i < STEPS_RIGHT_AFTER; i++) await page.keyboard.press(i < STEPS_RIGHT_AFTER / 2 ? "ArrowRight" : "ArrowLeft");
  const events = await stopTracing();
  await page.close();
  return mainThreadUse(events);
}

/** Writes letters one after the other, each once the photos form the ones before, and then moves the Gap slider. Without drawing, which would hide what is the app's own. */
async function traceLetters(url: string, paths: readonly string[]) {
  const page = await openPage(url);
  await page.evaluate(() => (window.renderer.draw = () => {}));
  await importPhotos(page, paths);
  await page.getByRole("radio", { name: "Shape", exact: true }).click();
  await page.locator("#shape-form").getByRole("radio", { name: "Number or letters", exact: true }).click();
  await page.waitForTimeout(3000); // The previews follow.
  const field = page.getByLabel("Your number or letters");
  await field.focus();
  const trace = () => browser.startTracing(page, { categories: ["devtools.timeline", "disabled-by-default-devtools.timeline", "blink.user_timing", "gpu"] });
  await trace();
  const shownAfterMs: number[] = [];
  for (const letter of "2026") {
    await page.evaluate(() => (window.drawnFrames = []));
    await page.keyboard.press(letter);
    // Frames go on while the photos are still being laid. The one that shows them is the first with other places.
    shownAfterMs.push(await page.evaluate(async () => {
      while (performance.getEntriesByName("photos-laid-in-shape").every(({ startTime }) => startTime < window.keyPressedAt)) await new Promise((resolve) => setTimeout(resolve, 5));
      return performance.getEntriesByName("photos-laid-in-shape").at(-1)!.startTime - window.keyPressedAt;
    }));
    await page.waitForTimeout(700); // As somebody who looks at it.
  }
  const writing = summaryOf(tasksIn(await stopTracing()));
  const moving = [];
  for (const name of ["Gap", "Padding"] as const) {
    const { slider } = await adjusting(page, name);
    await slider.focus();
    await trace();
    for (let i = 0; i < SLIDER_PRESSES; i++) await page.keyboard.press(i < SLIDER_PRESSES / 2 ? "ArrowLeft" : "ArrowRight");
    await page.waitForTimeout(1500); // Until the exact places are found.
    moving.push(summaryOf(tasksIn(await stopTracing())));
  }
  await trace();
  await page.evaluate(() => (performance.clearMarks("import-finished"), performance.mark("key-pressed")));
  await importPhotos(page, paths.slice(0, SOME_MORE_PHOTOS));
  await page.waitForTimeout(1500);
  const adding = summaryOf(tasksIn(await stopTracing()));
  await page.close();
  return { shownAfterMs: shownAfterMs.map(round), writing, gap: moving[0]!, padding: moving[1]!, adding };
}

/** All tasks on the page's main thread. */
function tasksIn(events: readonly TraceEvent[]): TaskTime[] {
  const mark = events.find(({ name }) => name === "key-pressed");
  if (!mark) throw new Error("The trace has no key in it");
  return events.filter(({ name, pid, tid, dur = 0 }) => name === "RunTask" && pid === mark.pid && tid === mark.tid && dur >= 1000)
    .map(({ dur, tdur }) => ({ wallMs: round(dur! / 1000), processorMs: round(tdur! / 1000), waitingForGraphicsMs: 0 }));
}

async function stopTracing(): Promise<readonly TraceEvent[]> {
  return (JSON.parse((await browser.stopTracing()).toString()) as { traceEvents: TraceEvent[] }).traceEvents;
}

/** The processor time between each two marks that follow each other. For a change that is from its key to the end of the frame that shows it. */
function processorMsBetween(events: readonly TraceEvent[], from: string, to: string): number[] {
  const marks = events.filter(({ name }) => name === from || name === to).sort((a, b) => a.ts - b.ts);
  return marks.flatMap((mark, i) => (mark.name === to && marks[i - 1]?.name === from ? [(startOf(mark).tts - startOf(marks[i - 1]!).tts) / 1000] : []));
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

interface MainThreadUse extends TaskSummary {
  /**
   * The browser's work before it tells the page about the files. A blank page has it too, so it isn't held against
   * the target. The rest of that task is: it counts as a task of its own below.
   */
  readonly fileHandover: TaskTime;
  readonly appPartOfHandoverTask: TaskTime;
  readonly framesWhileImporting: number;
  /** All work of the main thread from the files to the last photo. */
  readonly importProcessorMs: number;
  /** While a slider moves, from the last photo until it is let go. */
  readonly rightAfter: TaskSummary;
}

interface TaskSummary {
  readonly longestTasks: readonly TaskTime[];
  readonly tasksOverTarget: number;
  readonly mostProcessorMs: number;
}

/** The tasks on the page's main thread, from the event that gives it the files. */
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
    .filter(({ name, ts, dur = 0 }) => name === "RunTask" && dur >= 1000 && ts + dur >= filesArrive.ts) // The browser gives no processor time for the tiniest.
    .map((task) => ({ from: startOf(task), to: { ts: task.ts + task.dur!, tts: startOf(task).tts + task.tdur! } }));
  if (!handoverTask || handoverTask.from.ts > filesArrive.ts) throw new Error("The trace has no task in which the files arrive");
  const appPartOfHandoverTask = taskTime(startOf(filesArrive), handoverTask.to);
  const whileImporting = laterTasks.filter(({ from }) => from.ts <= end.ts);
  const timesOf = (tasks: typeof laterTasks) => tasks.map(({ from, to }) => taskTime(from, to));
  return {
    fileHandover: taskTime(handoverTask.from, startOf(filesArrive)),
    appPartOfHandoverTask,
    framesWhileImporting: mainThread.filter(({ name, ts }) => name === "FireAnimationFrame" && ts <= end.ts).length,
    importProcessorMs: Math.round(appPartOfHandoverTask.processorMs + whileImporting.reduce((sum, { from, to }) => sum + (to.tts - from.tts) / 1000, 0)),
    ...summaryOf([appPartOfHandoverTask, ...timesOf(whileImporting)]),
    rightAfter: summaryOf(timesOf(laterTasks.filter(({ from }) => from.ts > end.ts))),
  };
}

function summaryOf(tasks: readonly TaskTime[]): TaskSummary {
  return {
    longestTasks: tasks.toSorted((a, b) => b.wallMs - a.wallMs).slice(0, 3),
    tasksOverTarget: tasks.filter((task) => task.wallMs > TASK_TARGET_MS).length,
    mostProcessorMs: Math.max(0, ...tasks.map((task) => task.processorMs)),
  };
}

function startOf({ name, ts, tts }: TraceEvent): Moment {
  if (tts === undefined) throw new Error(`The trace has no processor time for ${name}`);
  return { ts, tts };
}

/** Presses the keys in turn. From each key press to the end of the frame that draws its result, which includes waiting for that frame. */
async function pressSlider(page: Page, name: string, keys: readonly string[]): Promise<number[]> {
  const durations: number[] = [];
  await (name === "Padding" || name === "Gap" ? (await adjusting(page, name)).slider : page.getByRole("slider", { name }).and(page.locator(":visible"))).focus();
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
      canvas.dispatchEvent(movement === "panning"
        // Around in a square, by keys: the wheel leaves a collage that fits where it is.
        ? new KeyboardEvent("keydown", { key: ["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp"][i % 4]!, bubbles: true, cancelable: true })
        // About 20 times closer, and back.
        : new WheelEvent("wheel", { deltaY: i < steps / 2 ? -5 : 5, ctrlKey: true, ...middle, bubbles: true, cancelable: true }));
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
  await page.getByRole("radio", { name: "Scatter", exact: true }).click();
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
  await page.getByRole("radio", { name: "Freeform", exact: true }).click();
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
  await browser.startTracing(page, { categories: ["blink.user_timing"] });
  const steps = await page.evaluate(async ({ middle, count }) => {
    const canvas = document.querySelector("#collage")!;
    const nextFrame = () => new Promise(window.requestUnrecordedFrame);
    await nextFrame();
    const steps: number[] = [];
    for (let i = 0; i < count; i++) {
      window.drawnFrames = [];
      const turn = (i / count) * 2 * Math.PI;
      performance.mark("step-started");
      const started = performance.now();
      canvas.dispatchEvent(new PointerEvent("pointermove", {
        pointerId: 1, pointerType: "mouse", buttons: 1, clientX: middle.x + 150 * Math.sin(turn), clientY: middle.y + 150 * (1 - Math.cos(turn)), bubbles: true,
      }));
      const handled = performance.now() - started;
      await nextFrame();
      await nextFrame();
      performance.mark("step-ended");
      steps.push(handled + window.drawnFrames.reduce((sum, frame) => sum + frame.ended - frame.started, 0));
    }
    return steps;
  }, { middle, count: MOVING_FRAMES });
  const processorMs = processorMsBetween(await stopTracing(), "step-started", "step-ended");
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await page.keyboard.press("Escape");
  return { ...summary(steps), processorMsOfLongest: round(processorMs[steps.indexOf(Math.max(...steps))]!) };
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
