import { cornerRadiusOf, coverCrop, outlineOf, photoArea, visiblePhotoStyle } from "@quilto/engine";
import type { Picture } from "./picture.ts";

/** With fewer pixels than this for each inch of paper, a photo looks soft in the hand. */
const SOFT_DPI = 150;

/** Which of `picture.photos` have too few pixels for their place when the file is printed at `dpi`. Counts the originals' pixels in the part that shows. */
export function softPhotos({ collage, photos, placements, crops }: Pick<Picture, "collage" | "photos" | "placements" | "crops">, scale: number, dpi: number): number[] {
  const [cornerRadius, outline, { frame }] = [cornerRadiusOf(collage), outlineOf(collage), visiblePhotoStyle(collage.photoStyle)];
  const soft: number[] = [];
  photos.forEach((photo, i) => {
    const { width, height } = photoArea(placements[i * 4 + 2]!, placements[i * 4 + 3]!, cornerRadius, frame, outline);
    const [, , pixelsAcross] = coverCrop(photo.width, photo.height, width, height, crops[i], outline);
    if ((pixelsAcross / (width * scale)) * dpi < SOFT_DPI) soft.push(i);
  });
  return soft;
}
