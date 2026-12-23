import type { ThumbnailRequest, ThumbnailResult } from "./thumbnail-worker.ts";

/** Each worker decodes one photo at a time and a 12 MP photo takes about 48 MB, so this caps memory too. */
const MOST_WORKERS = 6;

export interface PhotoImport {
  /** Decodes these next, instead of the ones that were still waiting. Photos already being decoded are finished. */
  decode(requests: readonly ThumbnailRequest[]): void;
}

/** Makes thumbnails off the main thread. Results arrive in whatever order decoding finishes. */
export function createPhotoImport(onResult: (result: ThumbnailResult) => void): PhotoImport {
  const workerCount = Math.min(MOST_WORKERS, Math.max(1, navigator.hardwareConcurrency - 1));
  let waiting: ThumbnailRequest[] = [];
  const beingDecoded = new Set<string>();
  const idleWorkers: Worker[] = [];

  function decodeWaiting(): void {
    while (waiting.length > 0 && beingDecoded.size < workerCount) decodeNow(waiting.shift()!);
  }

  function decodeNow(request: ThumbnailRequest): void {
    const worker =
      idleWorkers.pop() ?? new Worker(new URL("./thumbnail-worker.ts", import.meta.url), { type: "module" });
    beingDecoded.add(request.photoId);
    const finish = (result: ThumbnailResult) => {
      beingDecoded.delete(request.photoId);
      onResult(result);
      decodeWaiting();
    };
    worker.onmessage = ({ data }: MessageEvent<ThumbnailResult>) => {
      idleWorkers.push(worker);
      finish(data);
    };
    // A worker that crashed or failed to start never answers again, so it isn't reused.
    worker.onerror = () => {
      worker.terminate();
      finish({ photoId: request.photoId, thumbnail: null });
    };
    worker.postMessage(request);
  }

  return {
    decode(requests) {
      waiting = requests.filter(({ photoId }) => !beingDecoded.has(photoId));
      decodeWaiting();
    },
  };
}
