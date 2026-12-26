import { wholeCanvas } from "@quilto/engine";
import type { Collage } from "@quilto/engine";
import { sheetSide } from "@quilto/renderer";
import type { DrawSheet, SheetRequest, SurfaceSheet } from "@quilto/renderer";
import { surfaceWorker } from "./parts.ts";
import type { PictureSize } from "./picture.ts";
import { hasLittleMemory } from "./saving-memory.ts";
import type { SurfaceAnswer, SurfaceRequest } from "./surface-worker.ts";

/** Without a new request, the worker goes and frees its memory. */
const WORKER_WAITS_MS = 60_000;

const waiting = new Map<number, { readonly done: (sheet: SurfaceAnswer["sheet"]) => void; readonly failed: (error: unknown) => void }>();
let lastId = 0;
let worker: Promise<Worker> | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;

/** Draws a surface in a worker: working it out can take seconds, and the page would stand still for as long. */
export const drawSheet: DrawSheet = (request) => new Promise((done, failed) => {
  const id = ++lastId;
  waiting.set(id, { done, failed });
  clearTimeout(timer);
  (worker ??= start()).then((worker) => worker.postMessage({ ...request, id, isKept: request.isForScreen && !hasLittleMemory() } satisfies SurfaceRequest), fail);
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

async function start(): Promise<Worker> {
  const worker = new Worker(await surfaceWorker.load(), { type: "module", name: "surface-worker" });
  worker.onmessage = ({ data: { id, sheet, problem } }: MessageEvent<SurfaceAnswer>) => {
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
