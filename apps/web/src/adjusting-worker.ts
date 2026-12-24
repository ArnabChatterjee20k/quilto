import { adjustPixels } from "@quilto/engine";
import type { AdjustmentAmounts } from "@quilto/engine";

/** Rows of a photo. `left` and `top` say where they are in the picture. */
export interface RowsToAdjust {
  readonly pixels: Uint8ClampedArray<ArrayBuffer>;
  readonly width: number;
  readonly left: number;
  readonly top: number;
  readonly amounts: AdjustmentAmounts;
}

addEventListener("message", ({ data: { pixels, width, left, top, amounts } }: MessageEvent<RowsToAdjust>) => {
  adjustPixels(pixels, width, left, top, amounts);
  postMessage(pixels, { transfer: [pixels.buffer] });
});
