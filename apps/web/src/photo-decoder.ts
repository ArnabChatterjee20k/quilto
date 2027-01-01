import type { SharperCopy } from "@quilto/renderer";
import { isReadingRefused, untilFilesCanBeRead } from "./file-reading.ts";
import { whenReadable } from "./kept-originals.ts";
import { mostPhotosAtOnce } from "./saving-memory.ts";
import { page } from "./picture-file.ts";
import { tryReadingSmaller } from "./smaller-decoding.ts";
import { noteFailures } from "./new-version.ts";
import type { KeptCopy } from "./small-copies.ts";
import type { DecodedPhoto, PhotoRequest, SmallCopy } from "./photo-worker.ts";

/** Each worker decodes one photo at a time and a 12 MP photo takes about 48 MB, so this caps memory too. */
const MOST_WORKERS = 6;

export interface CopyRequest extends PhotoRequest {
  readonly copy: SharperCopy;
}

/** The small copy comes right after the thumbnail. Without it, the photo would wait to be kept for good (#934). */
const SMALL_COPY_WITHIN_MS = 30_000;
/** After the page was about to go. Reading isn't refused in the very moment when that begins. */
const LOOK_AFTER_MS = 300;
/** Each worker holds on to memory for as long as it is there. */
const IDLE_WORKERS_STAY_MS = 5000;

/** Decodes photos off the main thread, for thumbnails and for sharper copies. Results come in any order. */
export interface PhotoDecoder {
  /** Loads what opens photos, so that the first one doesn't wait for the connection, and needs none later. */
  prepare(): void;
  /** Makes these thumbnails next, instead of the ones that were still waiting. Photos already being decoded are finished. */
  makeThumbnails(requests: readonly PhotoRequest[], onDecoded: (decoded: DecodedPhoto) => void): void;
  /** The same for sharper copies. They wait until no thumbnail does. */
  makeSharperCopies(requests: readonly CopyRequest[], onMade: (copy: SharperCopy, bitmap: ImageBitmap | null) => void): void;
  /** Sharper copies that are waiting or being made. */
  readonly unfinishedCopyCount: number;
}

interface Waiting<Request> {
  readonly request: Request;
  onDecoded(decoded: DecodedPhoto): void;
}

/**
 * `readKept` finds the small copy from an earlier import. Without it, all are made from the photos. With `isLean`, few photos are decoded at once, and
 * no larger than needed where the browser can.
 */
export function createPhotoDecoder(onSmallCopy: (small: SmallCopy) => void = () => {}, readKept?: (file: File) => Promise<KeptCopy | undefined>, isLean = false): PhotoDecoder {
  let readsSmaller = false;
  const mostWorkers = () => Math.min(isLean ? mostPhotosAtOnce(readsSmaller) : MOST_WORKERS, Math.max(1, navigator.hardwareConcurrency - 1));
  /** One worker stays free, so photos that are added now don't wait for a copy. */
  const mostCopiesAtOnce = () => Math.max(1, mostWorkers() - 1);
  let waitingThumbnails: Waiting<PhotoRequest>[] = [];
  let waitingCopies: Waiting<CopyRequest>[] = [];
  /** Photo ids. */
  const thumbnailsUnderway = new Set<string>();
  /** Request numbers. */
  const copiesUnderway = new Set<number>();
  const idleWorkers: Worker[] = [];
  /** Fewer when no more can be loaded. */
  let mostAtOnce = Infinity;
  let runningCount = 0;
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  /** By photo id. */
  const smallCopyTimers = new Map<string, ReturnType<typeof setTimeout>>();
  /** What the workers are doing now. */
  const requestsUnderway = new Set<PhotoRequest>();
  /** Those of them that had begun when reading was refused, or could have been. When one fails, that says nothing about its file. */
  const cutOff = new Set<PhotoRequest>();
  /** What was cut off, to begin again. */
  let toRepeat: (() => void)[] = [];
  /** From when the page is about to go until its files can be read again. Nothing is begun meanwhile. */
  let isPaused = false;
  let pauseCount = 0;
  let lookTimer: ReturnType<typeof setTimeout> | undefined;
  function pause(): void {
    clearTimeout(lookTimer);
    isPaused = true;
    pauseCount++;
    for (const request of requestsUnderway) cutOff.add(request);
  }
  async function goOnWhenReadable(): Promise<void> {
    const pauseNumber = pauseCount;
    await untilFilesCanBeRead();
    if (pauseNumber !== pauseCount || !isPaused) return; // Meanwhile it was about to go once more.
    isPaused = false;
    const repeated = toRepeat;
    toRepeat = [];
    for (const decode of repeated) decode();
    decodeWaiting();
  }
  function pauseForNow(): void {
    pause();
    lookTimer = setTimeout(goOnWhenReadable, LOOK_AFTER_MS);
  }
  addEventListener("pagehide", pause);
  addEventListener("pageshow", () => isPaused && void goOnWhenReadable());

  function decodeWaiting(): void {
    while (!isPaused && thumbnailsUnderway.size + copiesUnderway.size < Math.min(mostAtOnce, mostWorkers())) {
      const thumbnail = waitingThumbnails.shift();
      const copy = thumbnail || copiesUnderway.size >= mostCopiesAtOnce() ? undefined : waitingCopies.shift();
      if (thumbnail) {
        const { photoId } = thumbnail.request;
        thumbnailsUnderway.add(photoId);
        decodeNow(thumbnail.request, (decoded) => {
          thumbnailsUnderway.delete(photoId);
          if (isLeftToOthers(decoded)) waitingThumbnails.unshift(thumbnail);
          else thumbnail.onDecoded(decoded);
        });
      } else if (copy) {
        const { request } = copy.request.copy;
        copiesUnderway.add(request);
        decodeNow(copy.request, (decoded) => {
          copiesUnderway.delete(request);
          if (isLeftToOthers(decoded)) waitingCopies.unshift(copy);
          else copy.onDecoded(decoded);
        });
      } else return;
    }
  }

  /** The workers that did load go through all photos. */
  function isLeftToOthers(decoded: DecodedPhoto): boolean {
    if (decoded.bitmap || !decoded.isUntried || runningCount === 0) return false;
    mostAtOnce = runningCount;
    return true;
  }

  function startWorker(): Worker {
    runningCount++;
    const worker = noteFailures(new Worker(new URL("./photo-worker.ts", import.meta.url), { type: "module", name: "photo-worker" }));
    // A worker that crashed or failed to load never answers again, so it isn't reused.
    worker.addEventListener("error", () => {
      runningCount--;
      worker.terminate();
      if (idleWorkers.includes(worker)) idleWorkers.splice(idleWorkers.indexOf(worker), 1);
    });
    return worker;
  }

  /** One stays, so that the next photo needs no connection. A small copy can still be on its way from a worker that is idle already. */
  function endIdleWorkers(): void {
    if (requestsUnderway.size > 0) return; // It is asked again after those.
    if (smallCopyTimers.size > 0) return endIdleWorkersLater();
    for (const worker of idleWorkers.splice(1)) {
      worker.terminate();
      runningCount--;
    }
  }
  function endIdleWorkersLater(): void {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(endIdleWorkers, IDLE_WORKERS_STAY_MS);
  }

  function decodeNow(request: PhotoRequest, onDecoded: (decoded: DecodedPhoto) => void): void {
    const worker = idleWorkers.pop() ?? startWorker();
    requestsUnderway.add(request);
    addEventListener("beforeunload", pauseForNow); // Only now, because Firefox may keep no page for Back that has one.
    const finish = async (decoded: DecodedPhoto) => {
      // Before that is known, its place stays taken.
      if (!decoded.bitmap && !cutOff.has(request) && (await isReadingRefused())) pauseForNow();
      requestsUnderway.delete(request);
      if (requestsUnderway.size === 0) removeEventListener("beforeunload", pauseForNow);
      if (cutOff.delete(request) && !decoded.bitmap) {
        const again = () => decodeNow(request, onDecoded);
        if (isPaused) toRepeat.push(again);
        else again();
        return;
      }
      onDecoded(decoded);
      decodeWaiting();
      if (requestsUnderway.size === 0) endIdleWorkersLater();
    };
    let hasSmallCopy = false; // One from an earlier import comes before the thumbnail.
    worker.onmessage = ({ data }: MessageEvent<DecodedPhoto | SmallCopy>) => {
      const { photoId } = data;
      if ("small" in data) {
        clearTimeout(smallCopyTimers.get(photoId));
        smallCopyTimers.delete(photoId);
        hasSmallCopy ||= photoId === request.photoId; // It can be of the photo before.
        return onSmallCopy(data);
      }
      idleWorkers.push(worker);
      if (data.bitmap && data.sample && !hasSmallCopy) {
        const { width, height, sample, sharpness } = data;
        clearTimeout(smallCopyTimers.get(photoId));
        smallCopyTimers.set(photoId, setTimeout(() => {
          smallCopyTimers.delete(photoId);
          onSmallCopy({ photoId, small: undefined, width, height, sample, ...(sharpness !== undefined && { sharpness }), facePicture: undefined, wasKept: false });
        }, SMALL_COPY_WITHIN_MS));
      }
      void finish(data);
    };
    // Browsers only say what went wrong in a worker that was loaded.
    worker.onerror = (event) => void finish({ photoId: request.photoId, bitmap: null, ...(event instanceof ErrorEvent ? {} : { isUntried: true }) });
    if (request.copy) whenReadable(request.file, (file) => worker.postMessage({ ...request, file, isLean, page } satisfies PhotoRequest));
    else if (!readKept) worker.postMessage({ ...request, isLean, page } satisfies PhotoRequest);
    else void readKept(request.file).catch(() => undefined).then((kept) => worker.postMessage({ ...request, kept, isLean, page } satisfies PhotoRequest));
  }

  if (isLean) void tryReadingSmaller().then((isAble) => {
    readsSmaller = isAble;
    decodeWaiting();
  });

  return {
    makeThumbnails(requests, onDecoded) {
      mostAtOnce = Infinity; // The connection can be back.
      waitingThumbnails = requests.filter(({ photoId }) => !thumbnailsUnderway.has(photoId)).map((request) => ({ request, onDecoded }));
      decodeWaiting();
    },
    makeSharperCopies(requests, onMade) {
      waitingCopies = requests.filter(({ copy }) => !copiesUnderway.has(copy.request))
        .map((request) => ({ request, onDecoded: ({ bitmap }) => onMade(request.copy, bitmap) }));
      decodeWaiting();
    },
    get unfinishedCopyCount() {
      return waitingCopies.length + copiesUnderway.size;
    },
    prepare() {
      if (runningCount === 0) idleWorkers.push(startWorker());
    },
  };
}
