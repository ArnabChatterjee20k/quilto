import { changePhoto } from "@quilto/engine";
import type { PhotoChanges, PhotoPlace } from "@quilto/engine";

/** Rows of a photo. `left` and `top` say where they are in the picture. */
export interface RowsToAdjust {
  readonly pixels: Uint8ClampedArray<ArrayBuffer>;
  readonly width: number;
  readonly left: number;
  readonly top: number;
  readonly changes: PhotoChanges;
  readonly place: PhotoPlace;
}

addEventListener("message", ({ data: { pixels, width, left, top, changes, place } }: MessageEvent<RowsToAdjust>) => {
  changePhoto(pixels, width, left, top, changes, place);
  postMessage(pixels, { transfer: [pixels.buffer] });
});
