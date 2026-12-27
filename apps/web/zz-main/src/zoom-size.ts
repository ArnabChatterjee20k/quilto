import { cornerRadiusOf, coverCrop, outlineOf, photoArea, stripUnder, visiblePhotoStyle, wholeCanvas } from "@quilto/engine";
import type { Picture, PictureSize } from "./picture.ts";

/** Collages with few photos stay as large as they always were. */
const FEW_PHOTOS = 20;
/** In a photo of so many pixels across, one can see who is in it. */
const ENOUGH_ACROSS = 200;
/** What small photos get when they have less than that, and their files have as many. */
const WANTED_ACROSS = 250;
/** One in ten can be smaller. */
const SMALL_PART = 0.1;
/** As the photos of the newest phones, so other apps open it. */
const MOST_PIXELS_TO_ZOOM = 48_000_000;
/** A longer side isn't opened everywhere. */
const LONGEST_SIDE = 16_000;

export interface ZoomSize {
  /** Pixels of the file per canvas pixel, at least 1. */
  readonly scale: number;
  /** Of a small photo, in pixels of that file. */
  readonly pixelsAcross: number;
}

/** How large a picture has to be, so that one can zoom in on its small photos. Never larger than most of their files are worth. */
export function sizeToZoomIn({ collage, photos, placements, crops }: Pick<Picture, "collage" | "placements" | "crops"> & { readonly photos: readonly PictureSize[] }): ZoomSize {
  const [cornerRadius, outline, { frame }, canvas] = [cornerRadiusOf(collage), outlineOf(collage), visiblePhotoStyle(collage.photoStyle), wholeCanvas(collage)];
  const [widths, scales] = [new Float64Array(photos.length), new Float64Array(photos.length)];
  photos.forEach((photo, i) => {
    const { width, height } = photoArea(placements[i * 4 + 2]!, placements[i * 4 + 3]!, cornerRadius, frame, outline, stripUnder(collage, i));
    widths[i] = width;
    scales[i] = Math.min(WANTED_ACROSS, coverCrop(photo.width, photo.height, width, height, crops[i], outline)[2]) / width;
  });
  const small = Math.floor(photos.length * SMALL_PART);
  const width = widths.sort()[small] ?? Infinity;
  const most = Math.min(Math.sqrt(MOST_PIXELS_TO_ZOOM / (canvas.width * canvas.height)), LONGEST_SIDE / Math.max(canvas.width, canvas.height));
  const scale = photos.length <= FEW_PHOTOS || width >= ENOUGH_ACROSS ? 1 : Math.max(1, Math.min(scales.sort().at(-1 - small)!, most));
  return { scale, pixelsAcross: Math.round(width * scale) };
}
