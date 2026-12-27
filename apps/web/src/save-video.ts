import { wholeCanvas } from "@quilto/engine";
import type { CanvasSize } from "@quilto/engine";
import { noteSilent, withReadableFiles } from "./kept-originals.ts";
import { videoWorker } from "./parts.ts";
import { readPictureParts } from "./picture-parts.ts";
import { chosenIn } from "./picture.ts";
import type { Picture } from "./picture.ts";
import { problemOf } from "./picture-problem.ts";
import type { PictureProblem } from "./picture-problem.ts";
import type { PictureSaving } from "./save-picture.ts";
import { hasLittleMemory } from "./saving-memory.ts";
import { sheetForVideo } from "./surface-sheets.ts";
import { videoConfig } from "./video-encoding.ts";
import type { VideoKind } from "./video-encoding.ts";
import { FIRST_ZOOM, movingCollage } from "./video-frame.ts";
import { movement, videoSize } from "./video-looks.ts";
import type { VideoLook } from "./video-looks.ts";
import type { VideoNews, VideoRequest } from "./video-worker.ts";

const MP4 = "video/mp4";
/** The longest that nothing may go on. One photo can take a minute, when neither its file nor its copy answers. */
const LONGEST_STANDSTILL_SECONDS = 90;
/** A look that comes close stays there for longer than this. */
const LOOK_EVERY_SECONDS = 0.25;

/** The best first. The other is for a device that would take too long. */
export function videoKinds(canvas: CanvasSize): readonly [VideoKind, VideoKind] {
  return [
    { ...videoSize(canvas), picturesPerSecond: 30, bitsPerSecond: 6_000_000 },
    { ...videoSize(canvas, 2 / 3), picturesPerSecond: 24, bitsPerSecond: 3_500_000 },
  ];
}

export interface VideoChoices {
  readonly look: VideoLook;
  readonly seconds: number;
}

export interface VideoProgress {
  readonly part: number;
  /** Once that can be told. */
  readonly secondsLeft: number | undefined;
  /** What is being made. */
  readonly kind: VideoKind | undefined;
}

let workersDraw: Promise<boolean> | undefined;
const answers = new Map<string, Promise<boolean>>();

/** Whether this browser can make a video of this shape. Loads only a very small file. */
export function canMakeVideo(canvas: CanvasSize): Promise<boolean> {
  const [kind] = videoKinds(canvas);
  const key = `${kind.width} ${kind.height}`;
  const answer = answers.get(key) ?? (async () => (await videoConfig(kind)) !== undefined && await (workersDraw ??= hasWebGLInWorkers()))();
  answers.set(key, answer);
  return answer;
}

/** Some browsers have it only on the page. */
async function hasWebGLInWorkers(): Promise<boolean> {
  const worker = new Worker(new URL("./graphics-check-worker.ts", import.meta.url), { type: "module" });
  try {
    return await new Promise<boolean>((resolve) => {
      worker.onmessage = ({ data }) => resolve(data === true);
      worker.onerror = () => {
        workersDraw = undefined; // Its file can be there the next time.
        answers.clear();
        resolve(false);
      };
    });
  } finally {
    worker.terminate();
  }
}

/** Makes the video in a worker of its own. `name` is without the ending. */
export function saveVideo(picture: Picture, { look, seconds }: VideoChoices, name: string, onProgress: (progress: VideoProgress) => void): PictureSaving {
  const stopping = new AbortController();
  const kinds = videoKinds(wholeCanvas(picture.collage));
  let worker: Worker | undefined;
  let progress: number | undefined;
  let secondsStill = 0;
  const unknown = (reason: string): PictureProblem => ({
    kind: "unknown", hasStarted: progress !== undefined,
    reason: `${kinds[0].width} × ${kinds[0].height} video of ${seconds} seconds, ${look}, ${picture.photos.length} photos, ${progress === undefined ? "before it started" : `at ${Math.floor(progress * 100)}%`}: ${reason}`,
  });
  const problemHere = (problem: PictureProblem) => (problem.kind === "unknown" ? unknown(problem.reason) : problem);
  const stop = () => {
    stopping.abort();
    worker?.terminate();
  };
  const keepScreenOn = async () => {
    if (document.visibilityState !== "visible") return;
    const lock = await navigator.wakeLock?.request("screen").catch(() => undefined); // It ends each time the page is hidden.
    if (stopping.signal.aborted) void lock?.release();
    else stopping.signal.addEventListener("abort", () => void lock?.release());
  };
  void keepScreenOn();
  document.addEventListener("visibilitychange", keepScreenOn, { signal: stopping.signal });
  const result = new Promise<Awaited<PictureSaving["result"]>>((resolve) => {
    const finish = (outcome: Awaited<PictureSaving["result"]>) => {
      if (stopping.signal.aborted) return;
      stop();
      resolve(outcome);
    };
    // Counted, because a clock also goes on while the device sleeps.
    const watch = setInterval(() => ++secondsStill > LONGEST_STANDSTILL_SECONDS && finish(unknown(`Nothing went on for ${LONGEST_STANDSTILL_SECONDS} seconds`)), 1000);
    stopping.signal.addEventListener("abort", () => clearInterval(watch));
    const start = async () => {
      const closest = () => {
        const at = movement(look, movingCollage(picture, seconds));
        return Array.from({ length: Math.ceil(seconds / LOOK_EVERY_SECONDS) }, (_, i) => at(i * LOOK_EVERY_SECONDS).zoom).reduce((most, zoom) => Math.max(most, zoom), FIRST_ZOOM);
      };
      const goesOn = () => {
        secondsStill = 0;
      };
      const [url, parts, surfaceSheet, readable] = await Promise.all([videoWorker.load(), readPictureParts(picture), sheetForVideo(picture.collage, kinds[0], closest, goesOn), withReadableFiles(picture)]);
      if (stopping.signal.aborted) return;
      secondsStill = 0;
      worker = new Worker(url, { type: "module", name: "video-worker" });
      worker.onmessage = ({ data }: MessageEvent<VideoNews>) => {
        if (stopping.signal.aborted) return;
        secondsStill = 0;
        if ("progress" in data) onProgress({ part: (progress = data.progress), secondsLeft: data.secondsLeft, kind: data.kind });
        else if ("isGoingOn" in data) return;
        else if ("silentAt" in data) noteSilent(chosenIn(picture)[data.silentAt]!);
        else if ("file" in data) finish({ kind: "finished", file: videoFile(name, [data.file]), release() {} });
        else finish(problemHere(data.problem));
      };
      worker.onerror = ({ message }) => finish(unknown(message || "The worker stopped"));
      worker.postMessage({ picture: { ...readable, surfaceSheet }, look, seconds, kinds, memory: hasLittleMemory() ? "little" : "usual", parts } satisfies VideoRequest, surfaceSheet ? [surfaceSheet.pixels.buffer] : []);
    };
    void start().catch((error: unknown) => finish(problemHere(problemOf(error))));
  });
  return { result, cancel: stop };
}

/** `name` is without the ending. */
export const videoFile = (name: string, parts: BlobPart[]) => new File(parts, `${name}.mp4`, { type: MP4 });

/** Such as "about 20 seconds". In steps, so that it doesn't jump about. */
export function timeText(seconds: number): string {
  if (seconds < 7.5) return "a few seconds";
  const step = seconds < 20 ? 5 : 10;
  if (seconds < 55) return `about ${Math.round(seconds / step) * step} seconds`;
  const minutes = Math.round(seconds / 60);
  return minutes === 1 ? "about a minute" : `about ${minutes} minutes`;
}
