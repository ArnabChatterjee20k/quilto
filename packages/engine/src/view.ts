import { usableCanvasSide } from "./canvas-side.ts";
import type { CanvasSize, Placements, Point, View } from "./collage.ts";

/** Centers the whole canvas in a viewport, leaving `padding` CSS pixels on each side. */
export function fitView(canvas: CanvasSize, viewport: CanvasSize, padding: number): View {
  const canvasWidth = usableCanvasSide(canvas.width);
  const canvasHeight = usableCanvasSide(canvas.height);
  const inset = (padding || 0) * 2; // NaN counts as no padding.
  // At least one pixel each way, so a collapsed viewport still gives a usable scale.
  const width = Math.max(1, viewport.width - inset);
  const height = Math.max(1, viewport.height - inset);
  const scale = Math.min(width / Math.max(1, canvasWidth), height / Math.max(1, canvasHeight));
  return {
    scale,
    offsetX: (viewport.width - canvasWidth * scale) / 2,
    offsetY: (viewport.height - canvasHeight * scale) / 2,
  };
}

/** Zooms by `factor`, keeping the canvas point under `screenPoint` where it is. */
export function zoomViewAt(view: View, screenPoint: Point, factor: number, limits: { min: number; max: number }): View {
  // A view can start outside the limits. Include its scale, so clamping never moves it the opposite way.
  const min = Math.min(limits.min, view.scale);
  const max = Math.max(limits.max, view.scale);
  const scale = Math.min(max, Math.max(min, view.scale * factor));
  // The clamped ratio, not `factor`: otherwise the view would slide once a limit is reached.
  const ratio = scale / view.scale;
  return {
    scale,
    offsetX: screenPoint.x - (screenPoint.x - view.offsetX) * ratio,
    offsetY: screenPoint.y - (screenPoint.y - view.offsetY) * ratio,
  };
}

export function panView(view: View, dx: number, dy: number): View {
  return { scale: view.scale, offsetX: view.offsetX + dx, offsetY: view.offsetY + dy };
}

/** Index of the topmost photo at a screen point, or -1. */
export function photoIndexAt(placements: Placements, view: View, screenPoint: Point): number {
  const x = (screenPoint.x - view.offsetX) / view.scale;
  const y = (screenPoint.y - view.offsetY) / view.scale;
  // Later photos are drawn on top.
  for (let i = placements.length - 4; i >= 0; i -= 4) {
    const left = placements[i]!;
    const top = placements[i + 1]!;
    if (x >= left && x < left + placements[i + 2]! && y >= top && y < top + placements[i + 3]!) return i / 4;
  }
  return -1;
}
