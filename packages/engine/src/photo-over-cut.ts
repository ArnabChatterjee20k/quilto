import { clamp } from "./arrangement.ts";
import type { CanvasSize, FaceBox, Photo, PhotoCrop } from "./collage.ts";
import { coverCrop, usablePhotoZoom } from "./photo-crop.ts";
import { usableCanvasSide, usableMargin } from "./canvas-side.ts";

/** How much of each page such a photo takes. With one at each side, there is still room between them. */
export const overCutLimits = { min: 0.2, max: 0.4 };
/** As much room beside a face as part of its width, so that the cut goes past ears and hair too. */
const BESIDE_FACE = 0.15;
/** So much is zoomed in at most for it. */
const MOST_CLOSER = 1.6;

export interface PhotoOverCut {
  /** How much of each page it takes, in whole pixels, so that both parts meet exactly. */
  readonly part: number;
  /** x, y, width and height of the whole photo on the page where it begins, and on the next one. Each page shows the half that is on it. */
  readonly first: readonly [number, number, number, number];
  readonly next: readonly [number, number, number, number];
}

const usableShare = (share: number) => clamp(share > 0 ? share : 0, overCutLimits.min, overCutLimits.max);

/** How much of each page it takes to show as much as possible of a photo with this width over height, when it is as tall as `placeOverCut` makes it. */
export function overCutShare(shape: number, canvas: CanvasSize, margin: number): number {
  const { first: [, , , tall] } = placeOverCut(0, canvas, margin);
  return usableShare((tall * shape) / 2 / usableCanvasSide(canvas.width));
}

/** As tall as the canvas without its margin. `share` is how much of each page it takes, within `overCutLimits`. */
export function placeOverCut(share: number, canvas: CanvasSize, askedMargin: number): PhotoOverCut {
  const [canvasWidth, canvasHeight] = [usableCanvasSide(canvas.width), usableCanvasSide(canvas.height)];
  const margin = usableMargin(askedMargin, canvasWidth, canvasHeight);
  const tall = canvasHeight - margin * 2;
  const part = Math.max(1, Math.round(canvasWidth * usableShare(share)));
  return { part, first: [canvasWidth - part, margin, part * 2, tall], next: [-part, margin, part * 2, tall] };
}

/**
 * The crop in which the cut, down the middle of a frame of this size, goes through no face. It is as close as possible to the
 * one it was, zooms in no more than it takes, and leaves all faces whole at the sides where it can. Undefined when there is none.
 */
export function cropBesideFaces(photo: Photo, frame: CanvasSize, faces: readonly FaceBox[] = photo.crop?.faces ?? []): PhotoCrop | undefined {
  const { crop } = photo;
  const [start, , part] = coverCrop(photo.width, photo.height, frame.width, frame.height, crop, "rectangle");
  const [usual, half] = [(start + part / 2) / photo.width, part / 2 / photo.width];
  const spans = faces.map(({ x, width }) => [x - width * BESIDE_FACE, x + width * (1 + BESIDE_FACE)] as const);
  const isThrough = (at: number, [from, to]: readonly [number, number]) => at > from + 1e-9 && at < to - 1e-9;
  if (!spans.some((span) => isThrough(usual, span))) return crop ?? { zoom: 1 };
  const places = spans.flatMap(([from, to]) => [from, to, from + half, to + half, from - half, to - half])
    .filter((at) => at > 0 && at < 1 && !spans.some((span) => isThrough(at, span)))
    .map((at) => {
      const closer = Math.max(1, half / Math.min(at, 1 - at)); // Or the part would reach over the photo's edge.
      const sides = [at - half / closer, at + half / closer];
      return { at, closer, cut: spans.filter((span) => sides.some((side) => isThrough(side, span))).length };
    })
    .filter(({ closer }) => closer <= MOST_CLOSER)
    .sort((one, other) => one.cut - other.cut || one.closer - other.closer || Math.abs(one.at - usual) - Math.abs(other.at - usual));
  const [best] = places;
  return best && { ...crop, zoom: usablePhotoZoom(crop) * best.closer, x: best.at };
}
