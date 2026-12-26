import type { FaceBox, PhotoMatch, PhotoMatchAtFull, Thumbnail } from "@quilto/engine";
import type { PhotoMatching } from "./collage-choices.ts";
import type { PhotoLibrary } from "./photo-library.ts";

/** What brings light and colors of photos closer together, for `matching` in the choices. */
export interface MatchedPhotos {
  /** Undefined while matching is off, and until the photo was measured. */
  matchOf(photoId: string): PhotoMatch | undefined;
  /** Call it in every frame: it measures what is new, all at once and beside the page. */
  follow(photoIds: readonly string[], matching: PhotoMatching): void;
}

/** `onMatches` runs when photos have to be drawn again. */
export function createMatchedPhotos(library: Pick<PhotoLibrary, "pictureOf" | "facesOf" | "matchPhotos" | "isImporting">, onMatches: () => void): MatchedPhotos {
  let strength = 0;
  let matches: ReadonlyMap<string, PhotoMatchAtFull> = new Map();
  /** What each photo was measured from. */
  let measured = new Map<string, readonly [sample: Thumbnail | undefined, faces: readonly FaceBox[] | undefined]>();
  let measuredAim: string | null = null;
  let isAsking = false;
  return {
    matchOf(photoId) {
      const match = strength > 0 ? matches.get(photoId) : undefined;
      return match && { ...match, strength };
    },
    follow(photoIds, matching) {
      strength = matching.strength / 100;
      // An import changes the middle with every photo, so all follow once at its end.
      if (strength === 0 || isAsking || library.isImporting) return;
      const now = new Map(photoIds.map((id) => [id, [library.pictureOf(id)?.sample, library.facesOf(id)]] as const));
      const isMeasured = (id: string) => measured.get(id)?.[0] === now.get(id)![0] && measured.get(id)?.[1] === now.get(id)![1];
      if (measuredAim === matching.photoId && measured.size === now.size && photoIds.every(isMeasured)) return;
      const toMatch = photoIds.map((photoId) => {
        const [sample, faces] = now.get(photoId)!;
        return isMeasured(photoId) ? { photoId } : { photoId, sample, faces };
      });
      isAsking = true;
      [measured, measuredAim] = [now, matching.photoId];
      void library.matchPhotos({ toMatch, aimId: matching.photoId }).then((next) => {
        isAsking = false;
        matches = next;
        onMatches();
      });
    },
  };
}
