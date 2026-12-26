import { clamp } from "./arrangement.ts";
import type { CanvasSize, FaceBox, Photo, PhotoCrop } from "./collage.ts";
import { coverCrop } from "./photo-crop.ts";
import { usableCanvasSide, usableMargin } from "./canvas-side.ts";

/** How much of each page such a photo takes. With one at each side, there is still room between them. */
export const overCutLimits = { min: 0.2, max: 0.4 };
/** As much room beside a face as part of its width, so that the cut goes past ears and hair too. */
const BESIDE_FACE = 0.15;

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
 * one it was, and leaves all faces whole at the sides where it can. Undefined when every cut would go through a face.
 */
export function cropBesideFaces(photo: Photo, frame: CanvasSize, faces: readonly FaceBox[] = photo.crop?.faces ?? []): PhotoCrop | undefined {
  const { crop } = photo;
  const [start, , part] = coverCrop(photo.width, photo.height, frame.width, frame.height, crop, "rectangle");
  const [usual, half] = [(start + part / 2) / photo.width, part / 2 / photo.width];
  const spans = faces.map(({ x, width }) => [x - width * BESIDE_FACE, x + width * (1 + BESIDE_FACE)] as const);
  const isThrough = (at: number) => spans.some(([from, to]) => at > from + 1e-9 && at < to - 1e-9);
  if (!isThrough(usual)) return crop ?? { zoom: 1 };
  const cutAtSides = (at: number) => spans.filter(([from, to]) => [at - half, at + half].some((side) => side > from + 1e-9 && side < to - 1e-9)).length;
  const [best] = spans.flatMap(([from, to]) => [from, to, from + half, to + half, from - half, to - half])
    .filter((at) => at >= half && at <= 1 - half && !isThrough(at))
    .sort((one, other) => cutAtSides(one) - cutAtSides(other) || Math.abs(one - usual) - Math.abs(other - usual));
  return best === undefined ? undefined : { zoom: 1, ...crop, x: best };
}
