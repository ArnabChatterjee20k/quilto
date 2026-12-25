import type { SharperCopy } from "@quilto/renderer";
import type { KeptCopy } from "./small-copies.ts";
import type { DecodedPhoto, PhotoRequest, SmallCopy } from "./photo-worker.ts";

/** Each worker decodes one photo at a time and a 12 MP photo takes about 48 MB, so this caps memory too. */
const MOST_WORKERS = 6;

export interface CopyRequest extends PhotoRequest {
  readonly copy: SharperCopy;
}

/** The small copy comes right after the thumbnail. Without it, the photo would wait to be kept for good (#934). */
const SMALL_COPY_WITHIN_MS = 30_000;
/** After the page was about to go. If it is still there then, somebody stays. */
const STAYS_AFTER_MS = 1000;

/** Decodes photos off the main thread, for thumbnails and for sharper copies. Results come in any order. */
export interface PhotoDecoder {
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
  /** By photo id. */
  const smallCopyTimers = new Map<string, ReturnType<typeof setTimeout>>();
  /** What the workers are doing now. */
  const requestsUnderway = new Set<PhotoRequest>();
  /**
   * Those that were underway when the page went. WebKit stops reading their files then, a moment before `pagehide`, and can
   * still keep the page for Back.
   */
  const cutOff = new Set<PhotoRequest>();
  let isAway = false;
  let onBack: (() => void)[] = [];
  let staysTimer: ReturnType<typeof setTimeout> | undefined;
  function noteAway(): void {
    clearTimeout(staysTimer);
    isAway = true;
    for (const request of requestsUnderway) cutOff.add(request);
  }
  function goOn(): void {
    clearTimeout(staysTimer);
    isAway = false;
    const again = onBack;
    onBack = [];
    for (const decode of again) decode();
  }
  function noteMayGo(): void {
    noteAway();
    staysTimer = setTimeout(goOn, STAYS_AFTER_MS);
  }
  addEventListener("pagehide", noteAway);
  addEventListener("pageshow", goOn);

  function decodeWaiting(): void {
    while (thumbnailsUnderway.size + copiesUnderway.size < workerCount) {
      const thumbnail = waitingThumbnails.shift();
      const copy = thumbnail || copiesUnderway.size === mostCopiesAtOnce ? undefined : waitingCopies.shift();
      if (thumbnail) {
        const { photoId } = thumbnail.request;
        thumbnailsUnderway.add(photoId);
        decodeNow(thumbnail.request, (decoded) => {
          thumbnailsUnderway.delete(photoId);
          thumbnail.onDecoded(decoded);
        });
      } else if (copy) {
        const { request } = copy.request.copy;
        copiesUnderway.add(request);
        decodeNow(copy.request, (decoded) => {
          copiesUnderway.delete(request);
          copy.onDecoded(decoded);
        });
      } else return;
    }
  }

  function decodeNow(request: PhotoRequest, onDecoded: (decoded: DecodedPhoto) => void): void {
    const worker = idleWorkers.pop() ?? new Worker(new URL("./photo-worker.ts", import.meta.url), { type: "module" });
    requestsUnderway.add(request);
    addEventListener("beforeunload", noteMayGo); // Only now, because Firefox may keep no page for Back that has one.
    const finish = (decoded: DecodedPhoto) => {
      requestsUnderway.delete(request);
      if (requestsUnderway.size === 0) removeEventListener("beforeunload", noteMayGo);
      if (cutOff.delete(request) && !decoded.bitmap) {
        const again = () => decodeNow(request, onDecoded);
        if (isAway) onBack.push(again);
        else again();
        return;
      }
      onDecoded(decoded);
      decodeWaiting();
    };
    worker.onmessage = ({ data }: MessageEvent<DecodedPhoto | SmallCopy>) => {
      const { photoId } = data;
      if ("small" in data) {
        clearTimeout(smallCopyTimers.get(photoId));
        smallCopyTimers.delete(photoId);
        return onSmallCopy(data);
      }
      idleWorkers.push(worker);
      if (data.bitmap && data.sample) {
        const { width, height, sample } = data;
        clearTimeout(smallCopyTimers.get(photoId));
        smallCopyTimers.set(photoId, setTimeout(() => {
          smallCopyTimers.delete(photoId);
          onSmallCopy({ photoId, small: undefined, width, height, sample, facePicture: undefined, wasKept: false });
        }, SMALL_COPY_WITHIN_MS));
      }
      finish(data);
    };
    // A worker that crashed or failed to start never answers again, so it isn't reused.
    worker.onerror = () => {
      worker.terminate();
      finish({ photoId: request.photoId, bitmap: null });
    };
    if (request.copy || !readKept) worker.postMessage(request);
    else void readKept(request.file).then((kept) => worker.postMessage({ ...request, kept } satisfies PhotoRequest));
  }

  return {
    makeThumbnails(requests, onDecoded) {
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
  };
}
