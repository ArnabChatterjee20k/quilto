import { isSame } from "@quilto/engine";
import type { FaceBox, PhotoMatch, PhotoMatchAtFull, Thumbnail } from "@quilto/engine";
import type { PhotoMatching } from "./collage-choices.ts";
import type { PhotoLibrary } from "./photo-library.ts";

/** What brings light and colors of photos closer together, for `matching` in the choices. */
export interface MatchedPhotos {
  /** Undefined while matching is off, and until the photo was measured. */
  matchOf(photoId: string): PhotoMatch | undefined;
  /** Call it in every frame: it measures what is new, all at once and beside the page. */
  follow(photoIds: readonly string[], matching: PhotoMatching): void;
  /** Whether photos would still change. A picture made now would not have what the screen gets in a moment. */
  isDue(photoIds: readonly string[], matching: PhotoMatching): boolean;
  /** Once nothing is due any more for what is chosen by then. It also ends when an import begins, whose photos have to be there first. Photos that can't be measured stay as they are. */
  allMatched(chosen: () => { readonly photoIds: readonly string[]; readonly matching: PhotoMatching }): Promise<void>;
}

/** `onMatches` runs when photos look different now and have to be drawn again. */
export function createMatchedPhotos(library: Pick<PhotoLibrary, "pictureOf" | "facesOf" | "matchPhotos" | "isImporting">, onMatches: () => void): MatchedPhotos {
  let strength = 0;
  let matches: ReadonlyMap<string, PhotoMatchAtFull> = new Map();
  /** What each photo was measured from. */
  let measured = new Map<string, readonly [sample: Thumbnail | undefined, faces: readonly FaceBox[] | undefined]>();
  let measuredAim: string | null = null;
  let answer: Promise<void> | undefined;
  /** What was measured before may be lost. */
  let hasFailed = false;

  const isMeasured = (id: string) => measured.has(id) && measured.get(id)![0] === library.pictureOf(id)?.sample && measured.get(id)![1] === library.facesOf(id);
  const isKnown = (photoIds: readonly string[], aim: string | null) => measuredAim === aim && measured.size === photoIds.length && photoIds.every(isMeasured);
  const isDue = (photoIds: readonly string[], matching: PhotoMatching) => matching.strength > 0 && (answer !== undefined || !isKnown(photoIds, matching.photoId));

  function follow(photoIds: readonly string[], matching: PhotoMatching): void {
    strength = matching.strength / 100;
    // An import changes the middle with every photo, so all follow once at its end.
    if (answer || library.isImporting || !isDue(photoIds, matching)) return;
    const now = new Map(photoIds.map((id) => [id, [library.pictureOf(id)?.sample, library.facesOf(id)]] as const));
    const toMatch = photoIds.map((photoId) => {
      const [sample, faces] = now.get(photoId)!;
      return isMeasured(photoId) && !hasFailed ? { photoId } : { photoId, sample, faces };
    });
    [measured, measuredAim] = [now, matching.photoId];
    answer = library.matchPhotos({ toMatch, aimId: matching.photoId }).then((next) => {
      answer = undefined;
      hasFailed = !next;
      const before = matches;
      matches = next ?? new Map();
      if (before.size !== matches.size || [...matches].some(([id, match]) => !isSame(match, before.get(id)))) onMatches();
    });
  }

  return {
    follow, isDue,
    matchOf(photoId) {
      const match = strength > 0 ? matches.get(photoId) : undefined;
      return match && { ...match, strength };
    },
    async allMatched(chosen) {
      // Not left to the next frame: a page out of sight has none.
      for (let now = chosen(); isDue(now.photoIds, now.matching) && !library.isImporting; now = chosen()) {
        follow(now.photoIds, now.matching);
        await answer;
      }
    },
  };
}
