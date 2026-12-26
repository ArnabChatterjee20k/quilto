import { adjustPixels } from "@quilto/engine";
import type { AdjustmentAmounts, PhotoPlace } from "@quilto/engine";

/** Rows of a photo. `left` and `top` say where they are in the picture. */
export interface RowsToAdjust {
  readonly pixels: Uint8ClampedArray<ArrayBuffer>;
  readonly width: number;
  readonly left: number;
  readonly top: number;
  readonly amounts: AdjustmentAmounts;
  readonly place: PhotoPlace;
}

addEventListener("message", ({ data: { pixels, width, left, top, amounts, place } }: MessageEvent<RowsToAdjust>) => {
  adjustPixels(pixels, width, left, top, amounts, place);
  postMessage(pixels, { transfer: [pixels.buffer] });
});
