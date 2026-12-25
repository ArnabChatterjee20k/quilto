import type { AlikeAnswer, AlikeRequest } from "./alike-worker.ts";
import { noteFailures } from "./new-version.ts";
import type { PhotoLibrary } from "./photo-library.ts";

/** Which photos show the same thing. Only that is kept, and only until the page closes. */
export interface AlikePhotos {
  /** Compares photos that weren't yet, a little at a time. Call it after an import and when the page is no longer in use. */
  goOn(): void;
  /** Also those that only look like one of them: the first and the last shot of a series can differ. Undefined when there are none, or while they aren't known yet. */
  to(photoId: string): ReadonlySet<string> | undefined;
}

/** Longer series have others in between anyway. With hundreds of photos of the same thing, all of theirs would take Shuffle far too long. */
const FEW_ALIKE = 20;

/** `shownIds` gives the photos of the collage. While the page `isInUse`, nothing is compared. */
export function createAlikePhotos(library: Pick<PhotoLibrary, "isImporting" | "pictureOf">, shownIds: () => readonly string[], isInUse: () => boolean): AlikePhotos {
  const alike = new Map<string, Set<string>>();
  /** What `to` found, until more is known. */
  const withTheirs = new Map<string, ReadonlySet<string>>();
  /** All photos to compare, in the order in which the worker has them. */
  let photoIds: readonly string[] = [];
  /** The first ones, up to here, are compared with each other. */
  let comparedCount = 0;
  let worker: Worker | undefined;
  let isComparing = false;
  /** The worker has the small copies of these photos. */
  let isUnderway = false;

  function note({ data: { found, isDone } }: MessageEvent<AlikeAnswer>): void {
    isComparing = false;
    withTheirs.clear();
    for (const others of found) {
      const id = photoIds[comparedCount++]!;
      for (const other of others) {
        add(id, photoIds[other]!);
        add(photoIds[other]!, id);
      }
    }
    if (isDone) {
      // They hold memory, and most collages don't change their photos again.
      worker?.terminate();
      worker = undefined;
      isUnderway = false;
    }
    goOn();
  }

  function add(id: string, other: string): void {
    if (!alike.has(id)) alike.set(id, new Set());
    alike.get(id)!.add(other);
  }

  function goOn(): void {
    if (isComparing || library.isImporting || isInUse()) return;
    const request = isUnderway ? null : nextRequest();
    if (request === undefined) return;
    if (!worker) {
      worker = noteFailures(new Worker(new URL("./alike-worker.ts", import.meta.url), { type: "module" }));
      worker.onmessage = note;
    }
    [isComparing, isUnderway] = [true, true];
    worker.postMessage(request satisfies AlikeRequest);
  }

  /** Undefined when all are compared. */
  function nextRequest(): AlikeRequest | undefined {
    const compared = new Set(photoIds.slice(0, comparedCount));
    const others = shownIds().filter((id) => !compared.has(id) && library.pictureOf(id));
    if (others.length === 0) return undefined;
    // Photos that are gone for good don't come back under their ids.
    const known = photoIds.slice(0, comparedCount).filter((id) => library.pictureOf(id));
    for (const [id, others] of alike) {
      if (library.pictureOf(id)) continue;
      for (const other of others) alike.get(other)?.delete(id);
      alike.delete(id);
    }
    withTheirs.clear();
    [photoIds, comparedCount] = [[...known, ...others], known.length];
    return { samples: photoIds.map((id) => library.pictureOf(id)!.sample), knownCount: known.length };
  }

  function to(photoId: string): ReadonlySet<string> | undefined {
    const own = alike.get(photoId);
    if (!own?.size) return undefined;
    let all = withTheirs.get(photoId);
    if (!all) {
      const found = new Set(own);
      // One step further only. Whole chains can join photos that have nothing in common.
      for (const other of own) {
        const theirs = alike.get(other)!;
        if (theirs.size <= FEW_ALIKE) for (const id of theirs) if (id !== photoId) found.add(id);
      }
      withTheirs.set(photoId, (all = found));
    }
    return all;
  }

  return { goOn, to };
}
