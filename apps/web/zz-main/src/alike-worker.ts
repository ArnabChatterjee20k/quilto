import { alikePhotos } from "@quilto/engine";
import type { AlikePhoto, Thumbnail } from "@quilto/engine";

/** The page can stop the work only after this time. */
const WORK_MS = 100;

/** Starts anew with other photos. Without any, it goes on with the last ones. */
export type AlikeRequest = { readonly samples: readonly Thumbnail[]; readonly knownCount: number } | null;

/** For the next photos, the earlier ones that each looks like. `isDone` after the last photo. */
export interface AlikeAnswer {
  readonly found: readonly (readonly AlikePhoto[])[];
  readonly isDone: boolean;
}

let search: ReturnType<typeof alikePhotos> | undefined;

addEventListener("message", ({ data }: MessageEvent<AlikeRequest>) => {
  if (data) search = alikePhotos(data.samples, data.knownCount);
  const found: (readonly AlikePhoto[])[] = [];
  const end = performance.now() + WORK_MS;
  let isDone = false;
  while (!isDone && performance.now() < end) {
    const { value, done } = search!.next();
    if (value) found.push(value);
    isDone = done === true;
  }
  if (isDone) search = undefined;
  postMessage({ found, isDone } satisfies AlikeAnswer);
});
