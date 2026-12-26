import { outsideFigures } from "@quilto/engine";
import type { Figure } from "@quilto/engine";

/** What cuts a photo, on the scale of its canvas. */
export interface ShapeCut {
  readonly figures: readonly Figure[];
  /** Pixels for each canvas pixel. */
  readonly scale: number;
  /** How far inside the outline the photo ends, in pixels, so that a frame has room along it. */
  readonly inset: number;
  /** Where the collage starts, in canvas pixels. A frame can be around it. */
  readonly startX?: number;
  readonly startY?: number;
}

const BLOCK = 32;

/**
 * Makes everything outside of the figures see-through, with the smooth edge that the renderer gives them. `left` and `top` are where the canvas is
 * in the picture. Only blocks at the outline are looked at pixel by pixel.
 */
export function cutToShape(context: OffscreenCanvasRenderingContext2D, left: number, top: number, { figures, scale, inset, startX = 0, startY = 0 }: ShapeCut): void {
  const { width, height } = context.canvas;
  const outside = (x: number, y: number) => outsideFigures(figures, (left + x) / scale - startX, (top + y) / scale - startY) * scale + inset;
  for (let y = 0; y < height; y += BLOCK) for (let x = 0; x < width; x += BLOCK) {
    const [across, down] = [Math.min(BLOCK, width - x), Math.min(BLOCK, height - y)];
    const middle = outside(x + across / 2, y + down / 2), reach = Math.hypot(across, down) / 2 + 1;
    if (middle < -reach) continue;
    const block = context.getImageData(x, y, across, down);
    for (let row = 0, at = 3; row < down; row++) for (let column = 0; column < across; column++, at += 4)
      block.data[at] = Math.round(block.data[at]! * Math.min(1, Math.max(0, 0.5 - outside(x + column + 0.5, y + row + 0.5))));
    context.putImageData(block, x, y);
  }
}
