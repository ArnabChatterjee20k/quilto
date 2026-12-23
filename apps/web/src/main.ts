import "@ui-sdk/web/progress";
import { fitView, keepCanvasInView, panView, placePhotos, zoomViewAt } from "@quilto/engine";
import type { Photo, Placements, Point, View } from "@quilto/engine";
import { createRenderer, THUMBNAIL_SIZE } from "@quilto/renderer";
import type { Renderer } from "@quilto/renderer";
import { listenForFiles } from "./chosen-files.ts";
import { createPhotoImport } from "./photo-import.ts";
import { createSettings } from "./settings.ts";
import type { ThumbnailResult } from "./thumbnail-worker.ts";
import { listenForViewInput } from "./view-input.ts";

/** Main-thread time spent copying new thumbnails to the GPU in one frame, so input stays quick. */
const UPLOAD_BUDGET_MS = 4;
/** Space around the whole canvas, in CSS pixels. */
const FIT_PADDING = 32;
const CLOSEST_SCALE = 8;
/** Part of the canvas area's width and height that the collage always covers, so it can't get lost. */
const SMALLEST_VISIBLE_PART = 1 / 4;

const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
const stage = element("stage");
const canvas = element<HTMLCanvasElement>("collage");
const progress = document.querySelector("ui-progress")!;
const skipped = element<HTMLDetailsElement>("skipped");
const numbers = new Intl.NumberFormat("en");

/** In the order they were chosen. A photo keeps its place while it waits to be decoded; until then its size is a guess. */
const photos = new Map<string, Photo>();
/** Photos of the current import, by id. */
const fileNames = new Map<string, string>();
/** Decoded, waiting to be copied to the GPU. */
const decoded: ThumbnailResult[] = [];
const failedPhotoIds = new Set<string>();
let importing = { done: 0, total: 0 };
let photosEverChosen = 0;
let timesCleared = 0;

let view: View = { scale: 1, offsetX: 0, offsetY: 0 };
let viewIsFitted = true;
let layoutChanged = true;
let stageResized = true;
let frameRequested = false;

const renderer = startRenderer();
const settings = createSettings(() => {
  layoutChanged = true;
  requestFrame();
});
let shownCanvasSize = settings.collage.canvas;
const photoImport = createPhotoImport((result) => {
  decoded.push(result);
  requestFrame();
});

listenForFiles(async (files) => {
  const timesClearedBefore = timesCleared;
  const chosen = await files;
  if (timesCleared === timesClearedBefore) addPhotos(chosen);
});
listenForViewInput(canvas, { pan, zoom, fit });
element("start-over").addEventListener("click", startOver);
element("dismiss-skipped").addEventListener("click", hideSkipped);
const noteResize = () => {
  stageResized = true;
  requestFrame();
};
new ResizeObserver(noteResize).observe(stage);
addEventListener("resize", noteResize); // Also fires when only the pixel ratio changes.

// For the benchmark: open the page with ?stats to read the renderer's counters.
if (new URLSearchParams(location.search).has("stats")) Object.assign(window, { rendererStats: () => renderer.stats });

function startRenderer(): Renderer {
  try {
    return createRenderer(canvas, { onRestored: requestFrame });
  } catch (error) {
    element("empty").textContent = "Quilto needs WebGL 2, which this browser doesn’t have or has turned off.";
    throw error;
  }
}

function addPhotos(files: readonly File[]): void {
  if (files.length === 0) return;
  if (importing.total === 0) {
    performance.mark("import-started");
    hideSkipped();
  }
  // Zoom and arrow keys also work while there is nothing to see.
  if (photos.size === 0) viewIsFitted = true;
  const requests = files.map((file) => ({ photoId: `photo-${photosEverChosen++}`, file }));
  for (const { photoId, file } of requests) {
    photos.set(photoId, { id: photoId, width: THUMBNAIL_SIZE, height: THUMBNAIL_SIZE });
    fileNames.set(photoId, file.name);
  }
  importing.total += files.length;
  layoutChanged = true;
  showPhotoCount();
  announce(`Importing ${photoCountText(files.length)}`);

  // Decoding a video as a photo would read all of it into memory first.
  const mayBePhoto = ({ file }: { file: File }) => file.type === "" || file.type.startsWith("image/");
  for (const request of requests) if (!mayBePhoto(request)) decoded.push({ photoId: request.photoId, thumbnail: null });
  photoImport.add(requests.filter(mayBePhoto));
  requestFrame();
}

function startOver(): void {
  timesCleared++;
  photoImport.cancel();
  for (const { thumbnail } of decoded) thumbnail?.close();
  decoded.length = 0;
  for (const id of photos.keys()) renderer.removeThumbnail(id);
  photos.clear();
  fileNames.clear();
  failedPhotoIds.clear();
  importing = { done: 0, total: 0 };
  progress.hidden = true;
  skipped.hidden = true;
  layoutChanged = true;
  showPhotoCount();
  announce("All photos removed");
  focusCollage();
  requestFrame();
}

function pan(dx: number, dy: number): void {
  if (dx === 0 && dy === 0) return;
  view = panView(view, dx, dy);
  viewIsFitted = false;
  requestFrame();
}

function zoom(factor: number, at: Point = { x: stage.clientWidth / 2, y: stage.clientHeight / 2 }): void {
  view = zoomViewAt(view, at, factor, { min: fittedView().scale / 4, max: CLOSEST_SCALE });
  viewIsFitted = false;
  requestFrame();
}

function fit(): void {
  viewIsFitted = true;
  requestFrame();
}

function fittedView(): View {
  return fitView(settings.collage.canvas, { width: stage.clientWidth, height: stage.clientHeight }, FIT_PADDING);
}

function requestFrame(): void {
  if (frameRequested) return;
  frameRequested = true;
  requestAnimationFrame(drawFrame);
}

/** The only place that uploads, places photos and draws. */
function drawFrame(): void {
  frameRequested = false;
  if (stageResized) {
    renderer.resize(stage.clientWidth, stage.clientHeight, devicePixelRatio);
    stageResized = false;
  }
  if (decoded.length > 0) copyDecodedToGpu();
  if (layoutChanged) placeAll();
  view = viewIsFitted
    ? fittedView()
    : keepCanvasInView(view, settings.collage.canvas, { width: stage.clientWidth, height: stage.clientHeight }, SMALLEST_VISIBLE_PART);
  renderer.setView(view);
  renderer.draw();
  element("zoom-level").textContent = `${Math.round(view.scale * 100)}%`;
  if (decoded.length > 0) requestFrame();
}

function copyDecodedToGpu(): void {
  const started = performance.now();
  let copied = 0;
  while (copied < decoded.length && (copied === 0 || performance.now() - started < UPLOAD_BUDGET_MS)) {
    const result = decoded[copied++]!;
    if (result.thumbnail === null) {
      failedPhotoIds.add(result.photoId);
      continue;
    }
    renderer.setThumbnail(result.photoId, result.thumbnail);
    result.thumbnail.close();
    photos.set(result.photoId, { id: result.photoId, width: result.width, height: result.height });
  }
  decoded.splice(0, copied);
  if (importing.done === 0) performance.mark("first-thumbnail");
  importing.done += copied;
  if (importing.done === importing.total) finishImport();
  else showProgress();
}

/** Real sizes and removed files change the layout once, here, instead of once per photo. */
function finishImport(): void {
  const skippedNames = [...fileNames].filter(([id]) => failedPhotoIds.has(id)).map(([, name]) => name);
  for (const id of failedPhotoIds) photos.delete(id);
  fileNames.clear();
  failedPhotoIds.clear();
  const addedCount = importing.total - skippedNames.length;
  const news = addedCount > 0 ? [`Added ${photoCountText(addedCount)}`] : [];
  importing = { done: 0, total: 0 };
  layoutChanged = true;
  progress.hidden = true;
  showPhotoCount();
  if (skippedNames.length > 0) news.push(showSkipped(skippedNames));
  announce(news.join(". "));
  performance.mark("import-finished");
}

function placeAll(): void {
  layoutChanged = false;
  const placed = [...photos.values()];
  const { collage } = settings;
  const placements = placePhotos(placed, collage);
  renderer.setCollage(collage, placed.map((photo) => photo.id), placements);
  settings.showPlaced(placed.length, photosInFirstRow(placements));
  if (collage.canvas !== shownCanvasSize) viewIsFitted = true;
  shownCanvasSize = collage.canvas;
}

function photosInFirstRow(placements: Placements): number {
  let count = 1; // Also with no photos: a slider starts at 1.
  while (count * 4 < placements.length && placements[count * 4 + 1] === placements[1]) count++;
  return count;
}

function showPhotoCount(): void {
  const isEmpty = photos.size === 0;
  const goingAway = isEmpty ? [canvas, element("zoom"), element("start-over")] : [element("empty")];
  const focusIsGoingAway = goingAway.some((part) => part.contains(document.activeElement));
  element("empty").hidden = !isEmpty;
  canvas.hidden = isEmpty;
  element("zoom").hidden = isEmpty;
  element<HTMLButtonElement>("start-over").disabled = isEmpty;
  element("photo-count").textContent = isEmpty ? "" : photoCountText(photos.size);
  canvas.ariaLabel = `Collage of ${photoCountText(photos.size)}`;
  if (focusIsGoingAway) focusCollage();
}

/** For when the control that has focus goes away. Without a collage, focuses the button that starts one. */
function focusCollage(): void {
  const target = photos.size > 0 ? canvas : document.querySelector<HTMLElement>("#empty button")!;
  target.focus({ preventScroll: true });
}

function showProgress(): void {
  progress.hidden = false;
  progress.max = importing.total;
  progress.value = importing.done;
  element("import-count").textContent = `${numbers.format(importing.done)} of ${numbers.format(importing.total)}`;
}

/** Lists the files that could not be opened, and returns the summary. */
function showSkipped(names: readonly string[]): string {
  const summary = `Couldn’t open ${names.length === 1 ? "1 file" : `${numbers.format(names.length)} files`}`;
  skipped.querySelector("summary")!.textContent = summary;
  skipped.querySelector("ul")!.replaceChildren(
    ...names.map((name) => {
      const item = document.createElement("li");
      item.textContent = name;
      return item;
    }),
  );
  skipped.open = true;
  skipped.hidden = false;
  return summary;
}

function hideSkipped(): void {
  const hadFocus = skipped.contains(document.activeElement);
  skipped.hidden = true;
  if (hadFocus) focusCollage();
}

function announce(text: string): void {
  element("status").textContent = text;
}

function photoCountText(count: number): string {
  return count === 1 ? "1 photo" : `${numbers.format(count)} photos`;
}
