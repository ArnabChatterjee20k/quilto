import type { SharperCopy } from "@quilto/renderer";
import { noteFailures } from "./new-version.ts";
import type { KeptCopy } from "./small-copies.ts";
import type { DecodedPhoto, PhotoRequest, SmallCopy } from "./photo-worker.ts";

/** Each worker decodes one photo at a time and a 12 MP photo takes about 48 MB, so this caps memory too. */
const MOST_WORKERS = 6;

export interface CopyRequest extends PhotoRequest {
  readonly copy: SharperCopy;
}

/** Decodes photos off the main thread, for thumbnails and for sharper copies. Results come in any order. */
export interface PhotoDecoder {
  /** Makes these thumbnails next, instead of the ones that were still waiting. Photos already being decoded are finished. */
  makeThumbnails(requests: readonly PhotoRequest[], onDecoded: (decoded: DecodedPhoto) => void): void;
  /** The same for sharper copies. They wait until no thumbnail does. */
  makeSharperCopies(requests: readonly CopyRequest[], onMade: (copy: SharperCopy, bitmap: ImageBitmap | null) => void): void;
  /** Sharper copies that are waiting or being made. */
  readonly unfinishedCopyCount: number;
  /** Loads what decodes photos, so that they can be added later without a connection. */
  prepare(): void;
}

interface Waiting<Request> {
  readonly request: Request;
  onDecoded(decoded: DecodedPhoto): void;
}

/** `readKept` finds the small copy from an earlier import. Without it, all are made from the photos. */
export function createPhotoDecoder(onSmallCopy: (small: SmallCopy) => void = () => {}, readKept?: (file: File) => Promise<KeptCopy | undefined>): PhotoDecoder {
  const workerCount = Math.min(MOST_WORKERS, Math.max(1, navigator.hardwareConcurrency - 1));
  /** One worker stays free, so photos that are added now don't wait for a copy. */
  const mostCopiesAtOnce = Math.max(1, workerCount - 1);
  let waitingThumbnails: Waiting<PhotoRequest>[] = [];
  let waitingCopies: Waiting<CopyRequest>[] = [];
  /** Photo ids. */
  const thumbnailsUnderway = new Set<string>();
  /** Request numbers. */
  const copiesUnderway = new Set<number>();
  const idleWorkers: Worker[] = [];
  /** Fewer when no more can be loaded. */
  let mostAtOnce = workerCount;
  let runningCount = 0;

  function decodeWaiting(): void {
    while (thumbnailsUnderway.size + copiesUnderway.size < mostAtOnce) {
      const thumbnail = waitingThumbnails.shift();
      const copy = thumbnail || copiesUnderway.size === mostCopiesAtOnce ? undefined : waitingCopies.shift();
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
    const worker = noteFailures(new Worker(new URL("./photo-worker.ts", import.meta.url), { type: "module" }));
    // A worker that crashed or failed to load never answers again, so it isn't reused.
    worker.addEventListener("error", () => {
      runningCount--;
      worker.terminate();
      if (idleWorkers.includes(worker)) idleWorkers.splice(idleWorkers.indexOf(worker), 1);
    });
    return worker;
  }

  function decodeNow(request: PhotoRequest, onDecoded: (decoded: DecodedPhoto) => void): void {
    const worker = idleWorkers.pop() ?? startWorker();
    const finish = (decoded: DecodedPhoto) => {
      onDecoded(decoded);
      decodeWaiting();
    };
    worker.onmessage = ({ data }: MessageEvent<DecodedPhoto | SmallCopy>) => {
      if ("small" in data) return onSmallCopy(data);
      idleWorkers.push(worker);
      finish(data);
    };
    // Browsers only say what went wrong in a worker that was loaded.
    worker.onerror = (event) => finish({ photoId: request.photoId, bitmap: null, ...(event instanceof ErrorEvent ? {} : { isUntried: true }) });
    if (request.copy || !readKept) worker.postMessage(request);
    else void readKept(request.file).then((kept) => worker.postMessage({ ...request, kept } satisfies PhotoRequest));
  }

  return {
    makeThumbnails(requests, onDecoded) {
      mostAtOnce = workerCount; // The connection can be back.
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
