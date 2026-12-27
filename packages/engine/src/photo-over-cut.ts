import { clamp } from "./arrangement.ts";
import type { CanvasSize, FaceBox, Photo, PhotoCrop } from "./collage.ts";
import { coverCrop, usablePhotoZoom } from "./photo-crop.ts";
import { usableCanvasSide, usableMargin } from "./canvas-side.ts";

/** How much of each page such a photo takes. With one at each side, there is still room between them. */
export const overCutLimits = { min: 0.2, max: 0.4 };
/** As much room beside a face as part of its width, so that the cut goes past ears and hair too. */
const BESIDE_FACE = 0.25;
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
export function overCutShare(shape: number, canvas: CanvasSize, margin: number, titles?: RoomForTitles): number {
  const { first: [, , , tall] } = placeOverCut(0, canvas, margin, titles);
  return usableShare((tall * shape) / 2 / usableCanvasSide(canvas.width));
}

/** How far titles reach from the upper and from the lower edge of the canvas. A page has at least as much free as its margin. */
export interface RoomForTitles {
  readonly top: number;
  readonly bottom: number;
}
/** However high titles are, so much of the canvas is left. */
const LEAST_TALL = 0.2;

/** As tall as the canvas without its margin and the titles of both pages. `share` is how much of each page it takes, within `overCutLimits`. */
export function placeOverCut(share: number, canvas: CanvasSize, askedMargin: number, titles: RoomForTitles = { top: 0, bottom: 0 }): PhotoOverCut {
  const [canvasWidth, canvasHeight] = [usableCanvasSide(canvas.width), usableCanvasSide(canvas.height)];
  const margin = usableMargin(askedMargin, canvasWidth, canvasHeight);
  const most = canvasHeight * (1 - LEAST_TALL);
  const top = Math.min(Math.max(margin, titles.top), Math.max(margin, most - margin));
  const tall = canvasHeight - top - Math.min(Math.max(margin, titles.bottom), Math.max(margin, most - top));
  const part = Math.max(1, Math.round(canvasWidth * usableShare(share)));
  return { part, first: [canvasWidth - part, top, part * 2, tall], next: [-part, top, part * 2, tall] };
}

/** Hair above a face, as a part of its height. It is kept in sight where there is room. */
const HAIR = 0.27;
/** Smaller ones than this part of the largest face are of people in the background. The cut goes past them too, but they can be at an edge. */
const IN_BACKGROUND = 0.4;

/**
 * The crop in which every face is whole on one side of the cut, which is down the middle of a frame of this size. None is cut off at the
 * other edges either. In a crop that somebody chose, only the faces that they left whole count. It is as close as possible to the one it was
 * and zooms in no more than it takes. Undefined when there is none.
 */
export function cropBesideFaces(photo: Photo, frame: CanvasSize, faces: readonly FaceBox[] = photo.crop?.faces ?? []): PhotoCrop | undefined {
  const { crop } = photo;
  const [left, top, partWidth, partHeight] = coverCrop(photo.width, photo.height, frame.width, frame.height, crop, "rectangle");
  const [start, wide, above, high] = [left / photo.width, partWidth / photo.width, top / photo.height, partHeight / photo.height];
  const [usual, half] = [start + wide / 2, wide / 2];
  const isIn = (from: number, to: number, first: number, last: number) => from >= first - 1e-9 && to <= last + 1e-9;
  const isChosen = crop !== undefined && !crop.faces && (crop.zoom > 1 || crop.x != null || crop.y != null);
  const largest = Math.max(0, ...faces.map(({ height }) => height));
  // One that the photo itself ends in is as whole as it can be.
  const whole = faces.map(({ x, y, width, height }) => ({ left: Math.max(0, x), right: Math.min(1, x + width), top: Math.max(0, y), bottom: Math.min(1, y + height), height }))
    .filter((face) => face.height >= largest * IN_BACKGROUND && (!isChosen || (isIn(face.left, face.right, start, start + wide) && isIn(face.top, face.bottom, above, above + high))));
  const [first, last] = [Math.min(...whole.map((face) => face.left)), Math.max(...whole.map((face) => face.right))];
  const [highest, lowest] = [Math.min(...whole.map((face) => face.top)), Math.max(...whole.map((face) => face.bottom))];
  const withHair = Math.max(0, Math.min(...whole.map((face) => face.top - HAIR * face.height)));
  const spans = faces.map(({ x, width }) => [x - width * BESIDE_FACE, x + width * (1 + BESIDE_FACE)] as const);
  const isThrough = (at: number, [from, to]: readonly [number, number]) => at > from + 1e-9 && at < to - 1e-9;

  if (!spans.some((span) => isThrough(usual, span)) && (whole.length === 0 || (isIn(first, last, start, start + wide) && isIn(highest, lowest, above, above + high)))) return crop ?? { zoom: 1 };
  // What limits where the cut can be: faces beside it, at the outer edges and, the closer it zooms in, at the top and bottom.
  const nearest = Math.max(half / MOST_CLOSER, whole.length > 0 ? (half * (lowest - highest)) / high : 0);
  const [best] = [usual, nearest, 1 - nearest, ...spans.flatMap(([from, to]) => [from, to, from + half, to + half, from - half, to - half]), ...(whole.length > 0 ? [first + half, last - half, last / 2, (1 + first) / 2] : [])]
    .filter((at) => at > 0 && at < 1 && !spans.some((span) => isThrough(at, span)))
    .map((at) => {
      const closer = Math.max(1, half / Math.min(at, 1 - at)); // Or the part would reach over the photo's edge.
      const sides = [at - half / closer, at + half / closer] as const;
      return { at, closer, sides, high: high / closer, cut: spans.filter((span) => sides.some((side) => isThrough(side, span))).length };
    })
    .filter(({ closer, sides, high }) => closer <= MOST_CLOSER + 1e-9 && (whole.length === 0 || (isIn(first, last, ...sides) && lowest - highest <= high + 1e-9)))
    .sort((one, other) => one.cut - other.cut || one.closer - other.closer || Math.abs(one.at - usual) - Math.abs(other.at - usual));
  if (!best) return undefined;
  const next = { ...crop, zoom: usablePhotoZoom(crop) * best.closer, x: best.at };
  if (whole.length === 0) return next;
  const [, nextTop, , nextHeight] = coverCrop(photo.width, photo.height, frame.width, frame.height, next, "rectangle");
  const [from, tall] = [nextTop / photo.height, nextHeight / photo.height];
  if (isIn(highest, lowest, from, from + tall)) return next;
  const most = Math.min(1 - tall, lowest - withHair <= tall ? withHair : highest);
  return { ...next, y: Math.min(most, Math.max(0, lowest - tall, from)) + tall / 2 };
}
