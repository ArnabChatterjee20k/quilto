import type { PhotomosaicLayout } from "@quilto/engine";

/** For screen readers. Its photo is near what they just used. */
export const PHOTOMOSAIC_FAILED = "The photomosaic couldn’t be made. Choose its photo again to try once more";
export const PHOTOMOSAIC_NOT_LOADED = "A part of Quilto couldn’t be loaded. Check your connection";
/** Without the photo that it forms. */
export const startingPhotomosaic = { kind: "photomosaic", likeness: 0.25, gap: 0, corners: 0, seed: 1, lockedAt: {} } as const;

/** The photo that the others form: the chosen one, or after that is gone the one that sorts first, wherever it is in the collage. */
export function formedPhotoId(photoIds: readonly string[], { photoId }: PhotomosaicLayout): string | undefined {
  return photoIds.includes(photoId) ? photoId : [...photoIds].sort()[0];
}
