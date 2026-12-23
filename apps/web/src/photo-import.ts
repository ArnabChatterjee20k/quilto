import type { ThumbnailRequest, ThumbnailResult } from "./thumbnail-worker.ts";

/** Each worker decodes one photo at a time and a 12 MP photo takes about 48 MB, so this caps memory too. */
const MOST_WORKERS = 6;

export interface PhotoImport {
  add(requests: readonly ThumbnailRequest[]): void;
  /** Forgets every waiting file. Results for files already being decoded are dropped. */
  cancel(): void;
}

/** Makes thumbnails off the main thread. Results arrive in whatever order decoding finishes. */
export function createPhotoImport(onResult: (result: ThumbnailResult) => void): PhotoImport {
  const workerCount = Math.min(MOST_WORKERS, Math.max(1, navigator.hardwareConcurrency - 1));
  let waiting: ThumbnailRequest[] = [];
  let busyWorkers = 0;
  let timesCancelled = 0;
  const idleWorkers: Worker[] = [];

  function decodeWaiting(): void {
    while (waiting.length > 0 && busyWorkers < workerCount) decode(waiting.shift()!);
  }

  function decode(request: ThumbnailRequest): void {
    const worker =
      idleWorkers.pop() ?? new Worker(new URL("./thumbnail-worker.ts", import.meta.url), { type: "module" });
    const timesCancelledBefore = timesCancelled;
    busyWorkers++;
    const finish = (result: ThumbnailResult) => {
      busyWorkers--;
      if (timesCancelled === timesCancelledBefore) onResult(result);
      else result.thumbnail?.close();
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
    add(requests) {
      waiting = waiting.concat(requests);
      decodeWaiting();
    },
    cancel() {
      timesCancelled++;
      waiting = [];
    },
  };
}
