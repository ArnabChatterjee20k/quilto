import { changePhoto } from "@quilto/engine";
import type { PhotoChanges, PhotoPlace } from "@quilto/engine";
import type { RowsToAdjust } from "./adjusting-worker.ts";
import { noteFailures } from "./new-version.ts";
import type { PictureSize } from "./picture.ts";

/** Rows changed at once. */
const STRIP_ROWS = 64;
/** So one is waiting when a worker finishes the other. */
const STRIPS_PER_WORKER = 2;
const MOST_WORKERS = 4;
/** A smaller picture takes about as long as starting the workers. */
const FEWEST_PIXELS = 8_000_000;
/** An effect takes about four times as long as a filter. */
const FEWEST_PIXELS_WITH_EFFECTS = 2_000_000;

export interface PhotoAdjusting {
  /** Changes the colors of a whole canvas and lays an effect over it. `left` and `top` say where it is in the picture, and `place` where the photo is. */
  adjust(context: OffscreenCanvasRenderingContext2D, left: number, top: number, changes: PhotoChanges, place: PhotoPlace): Promise<void>;
  dispose(): void;
}

export function adjustingWorkersFor({ width, height }: PictureSize, hasEffects: boolean): number {
  const cores = Math.min(MOST_WORKERS, navigator.hardwareConcurrency || 1);
  return width * height < (hasEffects ? FEWEST_PIXELS_WITH_EFFECTS : FEWEST_PIXELS) || cores === 1 ? 0 : cores;
}

/** Changes colors in this many workers with this script, which start with the first photo that needs it. The pixels are the same without any, also when there is no script. */
export function createPhotoAdjusting(workerCount: number, workerUrl: string | undefined): PhotoAdjusting {
  let workers: AdjustingWorker[] | undefined;
  return {
    async adjust(context, left, top, changes, place) {
      const { width, height } = context.canvas;
      workers ??= workerUrl === undefined ? [] : Array.from({ length: workerCount }, () => startWorker(workerUrl));
      let nextRow = 0;
      const adjustRows = async (worker?: AdjustingWorker) => {
        while (nextRow < height) {
          const row = nextRow;
          nextRow += STRIP_ROWS;
          const read = () => context.getImageData(0, row, width, Math.min(STRIP_ROWS, height - row));
          let strip = read();
          const pixels = await worker?.adjusted({ pixels: strip.data, width, left, top: top + row, changes, place });
          if (pixels) strip = new ImageData(pixels, width);
          else {
            if (worker) strip = read(); // It took the pixels along.
            changePhoto(strip.data, width, left, top + row, changes, place);
          }
          context.putImageData(strip, 0, row);
        }
      };
      // Each worker gets a first strip before any gets its second, or a small photo would leave some without work.
      const turns = Array.from({ length: STRIPS_PER_WORKER }, () => workers!).flat();
      await Promise.all(turns.length > 0 ? turns.map((worker) => adjustRows(worker)) : [adjustRows()]);
    },
    dispose() {
      for (const worker of workers ?? []) worker.stop();
    },
  };
}

interface AdjustingWorker {
  /** The changed pixels, or nothing when the worker doesn't work. */
  adjusted(rows: RowsToAdjust): Promise<Uint8ClampedArray<ArrayBuffer> | undefined>;
  stop(): void;
}

function startWorker(url: string): AdjustingWorker {
  const worker = noteFailures(new Worker(url, { type: "module" }));
  const waiting: ((pixels: Uint8ClampedArray<ArrayBuffer> | undefined) => void)[] = [];
  let hasFailed = false;
  worker.onmessage = ({ data }: MessageEvent<Uint8ClampedArray<ArrayBuffer>>) => waiting.shift()!(data); // In the order they were asked for.
  worker.onerror = (event) => {
    event.preventDefault(); // Or it would end the whole save.
    hasFailed = true;
    worker.terminate();
    for (const resolve of waiting.splice(0)) resolve(undefined);
  };
  return {
    adjusted: (rows) => new Promise((resolve) => {
      if (hasFailed) return resolve(undefined);
      waiting.push(resolve);
      worker.postMessage(rows, [rows.pixels.buffer]);
    }),
    stop: () => worker.terminate(),
  };
}
