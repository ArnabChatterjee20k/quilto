import type { ShadeKind, ShadeSheet } from "./light-and-shadow.ts";
import { shadeWorker } from "./parts.ts";
import type { DrawnShade, ShadeRequest } from "./shade-worker.ts";

/** In pixels. A shadow is soft, so it can be many times larger on a poster. */
const SHEET_SIDE = 1024;
/** For the small pictures of all shadows, and for the collage until the other one is there. */
const PREVIEW_SIDE = 192;
/** Without a new request, the worker goes and frees its memory. */
const WORKER_WAITS_MS = 20_000;

const sheets = new Map<string, ShadeSheet>();
const underway = new Map<string, { readonly promise: Promise<ShadeSheet>; readonly done: (sheet: ShadeSheet) => void; readonly failed: (error: unknown) => void }>();
let worker: Promise<Worker> | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
let onDrawn = () => {};

/** `run` is called when a sheet is there. What was drawn without it has to be drawn again. */
export function listenForShades(run: () => void): void {
  onDrawn = run;
}

/** The best that is there. */
export const shadeSheet = (kind: ShadeKind) => sheets.get(`${kind} ${SHEET_SIDE}`) ?? sheets.get(`${kind} ${PREVIEW_SIDE}`);
export const isFinal = ({ side }: ShadeSheet) => side === SHEET_SIDE;
/** Fails when a file of Quilto can't be loaded, and the next call tries again. */
export const loadShade = (kind: ShadeKind) => load(kind, SHEET_SIDE);
export const loadSmallShade = (kind: ShadeKind) => load(kind, PREVIEW_SIDE);

function load(kind: ShadeKind, side: number): Promise<ShadeSheet> {
  const name = `${kind} ${side}`;
  const known = sheets.get(name);
  if (known) return Promise.resolve(known);
  const asked = underway.get(name);
  if (asked) return asked.promise;
  let done!: (sheet: ShadeSheet) => void, failed!: (error: unknown) => void;
  const promise = new Promise<ShadeSheet>((resolve, reject) => [done, failed] = [resolve, reject]);
  underway.set(name, { promise, done, failed });
  clearTimeout(timer);
  (worker ??= start()).then((worker) => worker.postMessage({ kind, side } satisfies ShadeRequest), fail);
  return promise;
}

async function start(): Promise<Worker> {
  const worker = new Worker(await shadeWorker.load(), { type: "module", name: "shade-worker" });
  worker.onmessage = ({ data: { kind, side, sheet } }: MessageEvent<DrawnShade>) => {
    const name = `${kind} ${side}`;
    sheets.set(name, sheet);
    underway.get(name)?.done(sheet);
    underway.delete(name);
    clearTimeout(timer);
    if (underway.size === 0) timer = setTimeout(stop, WORKER_WAITS_MS);
    onDrawn();
  };
  worker.onerror = (event) => {
    event.preventDefault();
    worker.terminate();
    fail(new Error(event.message || "The worker for shadows stopped"));
  };
  return worker;
}

function stop(): void {
  void worker?.then((worker) => worker.terminate());
  worker = undefined;
}

function fail(error: unknown): void {
  worker = undefined;
  for (const { failed } of underway.values()) failed(error);
  underway.clear();
}
