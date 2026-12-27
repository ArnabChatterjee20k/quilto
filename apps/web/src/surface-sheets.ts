import { wholeCanvas } from "@quilto/engine";
import type { Collage } from "@quilto/engine";
import { sheetSide } from "@quilto/renderer";
import type { DrawSheet, SheetRequest, SurfaceSheet } from "@quilto/renderer";
import { surfaceWorker } from "./parts.ts";
import { GraphicsStopped } from "./picture-problem.ts";
import type { PictureSize } from "./picture.ts";
import type { SurfaceAnswer, SurfaceNews, SurfaceRequest } from "./surface-worker.ts";

/** Without a new request, the worker goes and frees its memory. */
const WORKER_WAITS_MS = 60_000;

/** For a video: at most 30 MB, and no side longer than all graphics can hold. A photo hides most of the surface where the picture is closer. */
const [MOST_PIXELS_FOR_VIDEO, LONGEST_FOR_VIDEO] = [7_500_000, 4096];

const waiting = new Map<number, { readonly done: (sheet: SurfaceAnswer["sheet"]) => void; readonly failed: (error: unknown) => void; readonly onGoingOn: (() => void) | undefined }>();
let lastId = 0;
let worker: Promise<Worker> | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;

/** Draws a surface in a worker: working it out can take seconds, and the page would stand still for as long. */
export const drawSheet: DrawSheet = (request) => {
  const began = performance.now(), before = waiting.size;
  return sheetOf(request).finally(() => console.log("PICTURE surface", request.background.surface, request.side, request.isForScreen ? "screen" : "preview", request.isQuick, "behind", before, Math.round(performance.now() - began), "ms"));
};

const sheetOf = (request: SheetRequest, onGoingOn?: () => void) => new Promise<SurfaceAnswer["sheet"]>((done, failed) => {
  const id = ++lastId;
  waiting.set(id, { done, failed, onGoingOn });
  clearTimeout(timer);
  (worker ??= start()).then((worker) => worker.postMessage({ ...request, id, wantsNews: onGoingOn !== undefined } satisfies SurfaceRequest), fail);
});

/** The one on the screen, when a file of this size can use it. It is drawn only once then, also when it isn't finished yet. */
export async function sheetForPicture(collage: Collage, size: PictureSize): Promise<SurfaceSheet | undefined> {
  const { background } = collage, canvas = wholeCanvas(collage);
  if (!("kind" in background) || background.kind !== "surface") return undefined;
  const side = sheetSide(canvas);
  if (Math.max(size.width, size.height) > side) return undefined;
  const sheet = await drawSheet({ background, canvas, side, isQuick: false, isForScreen: false } satisfies SheetRequest).catch(() => undefined);
  return sheet === "impossible" ? undefined : sheet; // Whoever saves can draw it as well.
}

/** For each picture of a video, however close it goes. Working it out anew each time would take minutes. Rejects when it can't be drawn. `closest` is asked only for a surface. */
export async function sheetForVideo(collage: Collage, size: PictureSize, closest: () => number, onGoingOn: () => void): Promise<SurfaceSheet | undefined> {
  const { background } = collage;
  if (!("kind" in background) || background.kind !== "surface") return undefined;
  const { width, height } = size;
  const largest = Math.min(LONGEST_FOR_VIDEO, Math.floor(Math.max(width, height) * Math.sqrt(MOST_PIXELS_FOR_VIDEO / (width * height))));
  const side = Math.min(largest, Math.ceil(Math.max(width, height) * closest()));
  const sheet = await sheetOf({ background, canvas: wholeCanvas(collage), side, isQuick: false, isForScreen: false }, onGoingOn);
  if (!sheet || sheet === "impossible") throw new GraphicsStopped("The surface was not drawn for the video");
  return sheet;
}

async function start(): Promise<Worker> {
  const worker = new Worker(await surfaceWorker.load(), { type: "module", name: "surface-worker" });
  worker.onmessage = ({ data }: MessageEvent<SurfaceAnswer | SurfaceNews>) => {
    if ("isGoingOn" in data) return waiting.get(data.id)?.onGoingOn?.();
    const { id, sheet, problem } = data;
    const asked = waiting.get(id);
    waiting.delete(id);
    if (waiting.size === 0) timer = setTimeout(stop, WORKER_WAITS_MS);
    if (problem === undefined) asked?.done(sheet);
    else asked?.failed(new Error(problem));
  };
  worker.onerror = (event) => {
    event.preventDefault();
    worker.terminate();
    fail(new Error(event.message || "The worker for surfaces stopped"));
  };
  return worker;
}

function stop(): void {
  void worker?.then((worker) => worker.terminate());
  worker = undefined;
}

function fail(error: unknown): void {
  worker = undefined;
  for (const { failed } of waiting.values()) failed(error);
  waiting.clear();
}
