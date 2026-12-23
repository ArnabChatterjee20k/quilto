import type { CanvasSize, Placements, Point, View } from "./collage.ts";

/** Centers the whole canvas in a viewport, leaving `padding` CSS pixels on each side. */
export function fitView(_canvas: CanvasSize, _viewport: CanvasSize, _padding: number): View {
  throw new Error("not implemented");
}

/** Zooms by `factor`, keeping the canvas point under `screenPoint` where it is. */
export function zoomViewAt(_view: View, _screenPoint: Point, _factor: number, _limits: { min: number; max: number }): View {
  throw new Error("not implemented");
}

export function panView(_view: View, _dx: number, _dy: number): View {
  throw new Error("not implemented");
}

/** Index of the topmost photo at a screen point, or -1. */
export function photoIndexAt(_placements: Placements, _view: View, _screenPoint: Point): number {
  throw new Error("not implemented");
}
