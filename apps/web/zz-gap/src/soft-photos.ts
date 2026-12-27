import { cornerRadiusOf, coverCrop, outlineOf, photoArea, photoIndexAt, stripUnder, visiblePhotoStyle } from "@quilto/engine";
import type { Picture, PictureSize } from "./picture.ts";

/** With fewer pixels than this for each inch of paper, a photo looks soft in the hand. */
const SOFT_DPI = 150;
/** A background that shows less than this between the photos doesn't have to be sharp. */
const LEAST_SEEN = 0.05;
/** Points across and down at which it is looked for. */
const LOOKS = 40;

/** Which of `picture.photos` have too few pixels for their place when the file is printed at `dpi`. Counts the originals' pixels in the part that shows. */
export function softPhotos({ collage, photos, placements, crops }: Pick<Picture, "collage" | "placements" | "crops"> & { readonly photos: readonly PictureSize[] }, scale: number, dpi: number): number[] {
  const [cornerRadius, outline, { frame }] = [cornerRadiusOf(collage), outlineOf(collage), visiblePhotoStyle(collage.photoStyle)];
  const soft: number[] = [];
  photos.forEach((photo, i) => {
    const { width, height } = photoArea(placements[i * 4 + 2]!, placements[i * 4 + 3]!, cornerRadius, frame, outline, stripUnder(collage, i));
    const [, , pixelsAcross] = coverCrop(photo.width, photo.height, width, height, crops[i], outline);
    if ((pixelsAcross / (width * scale)) * dpi < SOFT_DPI) soft.push(i);
  });
  return soft;
}

/**
 * The least blur that hides that the picture behind the photos has too few pixels for the print, in the whole percents of its slider.
 * Nothing when it has enough, or that much blur already.
 */
export function blurForSoftBackground({ collage, placements, angles, backgroundPhoto }: Pick<Picture, "collage" | "placements" | "angles" | "backgroundPhoto">, scale: number, dpi: number): number | undefined {
  const { canvas, background } = collage;
  if (!backgroundPhoto || !("kind" in background) || (background.kind !== "photo" && background.kind !== "image")) return undefined;
  const { width, height } = backgroundPhoto;
  const fit = background.kind === "photo" ? "cover" : background.fit;
  // Canvas pixels for each of its own, as the renderer has them.
  const enlarged = fit === "tile" ? Math.min(1, Math.min(canvas.width, canvas.height) / 2 / Math.max(width, height))
    : (fit === "cover" ? Math.max : Math.min)(canvas.width / width, canvas.height / height);
  if (dpi / (enlarged * scale) >= SOFT_DPI) return undefined;
  // More pixels would show nothing more, once the blur reaches as far as one of them. Blur 1 is a tenth of the short side.
  const blur = Math.min(1, Math.ceil((enlarged / (Math.min(canvas.width, canvas.height) / 10)) * 100) / 100);
  if (background.blur >= blur) return undefined;
  const view = { scale: 1, offsetX: 0, offsetY: 0 };
  let seen = 0;
  for (let i = 0; i < LOOKS * LOOKS; i++) {
    const at = { x: ((i % LOOKS) + 0.5) * (canvas.width / LOOKS), y: (Math.floor(i / LOOKS) + 0.5) * (canvas.height / LOOKS) };
    if (photoIndexAt(placements, view, at, angles, outlineOf(collage)) < 0) seen++;
  }
  return seen >= LOOKS * LOOKS * LEAST_SEEN ? blur : undefined;
}
