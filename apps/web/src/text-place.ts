import type { CanvasSize, Point } from "@quilto/engine";

/** In canvas pixels. */
export interface Area {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** What a new text should not cover, the first being the worst. */
export interface TakenAreas {
  /** And stickers. */
  readonly texts: readonly Area[];
  readonly faces: readonly Area[];
  /** Only a photo that is clearly larger than the others. */
  readonly largePhoto: Area | undefined;
  /** Of photos. Only a new sticker keeps off them: a text is so wide that it would hardly find a place. */
  readonly captions: readonly Area[];
}

/** The middle of the lower third, where a text covers the least of most photos. */
const USUAL_PLACE = 5 / 6;
const STEPS = 60;
/** From the middle to each side. */
const STICKER_STEPS = 8;
/** A photo counts as the large one when it is this many times as large as the next one. */
const CLEARLY_LARGER = 2;
/** A sticker's corners are mostly empty. */
const COVERED_FACE = 0.2;
const MOSTLY_DRAWN = 0.8;
const CLEARLY_BETTER = 1.5;
/** At least this part of the smaller one is on the other. */
const PUT_ON = 0.05;

/** How far down a new text goes, as a share of the canvas's height, and as near to `usualPlace` as it can be. It is in the middle from left to right. */
export function placeForText(width: number, height: number, canvas: CanvasSize, { texts, faces, largePhoto }: Omit<TakenAreas, "captions">, edge: number, usualPlace = USUAL_PLACE): number {
  const [first, last] = [height / 2 + edge, canvas.height - height / 2 - edge];
  if (first >= last) return 0.5;
  const usual = Math.max(first, Math.min(last, usualPlace * canvas.height));
  const places = [usual, ...Array.from({ length: STEPS + 1 }, (_, i) => first + ((last - first) * i) / STEPS)];
  const scores = places.map((y) => {
    const text = { left: (canvas.width - width) / 2, right: (canvas.width + width) / 2, top: y - height / 2, bottom: y + height / 2 };
    // In steps, so that a sliver more or less doesn't send it to the other end.
    const covered = (area: Area) => Math.ceil((sharedArea(text, area) / (width * height)) * 20 - 1e-6);
    return [texts.reduce((sum, area) => sum + covered(area), 0), faces.filter((face) => covered(face) > 0).length, largePhoto ? covered(largePhoto) : 0, Math.abs(y - usual)];
  });
  const best = scores.reduce((best, score, i) => (isLess(score, scores[best]!) ? i : best), 0);
  return places[best]! / canvas.height;
}

/**
 * The middle of a sticker, as near as possible to `near`, or else to the middle of what the person sees of the collage. It keeps off faces, captions and what else
 * lies on the photos, also so that stickers that are added quickly don't hide each other.
 */
export function placeForSticker(width: number, height: number, seen: Area, { texts, faces, captions }: Omit<TakenAreas, "largePhoto">, edge: number, near?: Point): Point {
  const middle = near ?? { x: (seen.left + seen.right) / 2, y: (seen.top + seen.bottom) / 2 };
  const along = (from: number, to: number, size: number) => {
    const room = Math.max(0, (to - from - size) / 2 - edge);
    return Array.from({ length: STICKER_STEPS * 2 + 1 }, (_, i) => (from + to) / 2 + (room * (i - STICKER_STEPS)) / STICKER_STEPS);
  };
  const across = along(seen.left, seen.right, width);
  const places = [middle, ...along(seen.top, seen.bottom, height).flatMap((y) => across.map((x) => ({ x, y })))];
  const scores = places.map(({ x, y }) => {
    const sticker = areaOf(x, y, width + edge * 2, height + edge * 2, 0);
    const covered = (area: Area) => Math.ceil((sharedArea(sticker, area) / (width * height)) * 20 - 1e-6);
    const allCovered = (areas: readonly Area[]) => areas.reduce((sum, area) => sum + covered(area), 0);
    // Where each place touches a face, one that is hidden is worse than several whose edges are.
    const hidden = (by: Area) => Math.ceil(faces.reduce((sum, face) => sum + (sharedArea(by, face) / ((face.right - face.left) * (face.bottom - face.top))) ** 2, 0) * 20 - 1e-6);
    const onFaces = hidden(areaOf(x, y, width * MOSTLY_DRAWN, height * MOSTLY_DRAWN, 0)) * 10 + hidden(sticker);
    return [allCovered(texts), onFaces, allCovered(captions), Math.hypot(x - middle.x, y - middle.y)] as const;
  });
  const best = scores.reduce((best, score, i) => (isLess(score, scores[best]!) ? i : best), 0);
  const [here, there] = [scores[0]!, scores[best]!];
  // It doesn't go far for what nobody would see as better.
  const canStay = near && here[0] <= there[0] && here[1] <= there[1] * CLEARLY_BETTER && here[2] <= there[2];
  return places[canStay ? 0 : best]!;
}

/** The middle of the area, moved as little as possible to a place on the canvas where it covers none of the others. Undefined if there is no such place straight above, below or beside where it is. */
export function nearestFree(area: Area, others: readonly Area[], canvas: CanvasSize, gap: number): Point | undefined {
  const [width, height] = [area.right - area.left, area.bottom - area.top];
  const middle = { x: (area.left + area.right) / 2, y: (area.top + area.bottom) / 2 };
  const [byX, byY] = [width / 2 + gap, height / 2 + gap];
  const places = [
    ...others.flatMap(({ top, bottom }) => [top - byY, bottom + byY]).map((y) => ({ x: middle.x, y })),
    ...others.flatMap(({ left, right }) => [left - byX, right + byX]).map((x) => ({ x, y: middle.y })),
  ].filter(({ x, y }) => {
    const there = areaOf(x, y, width, height, 0);
    const isInside = (y === middle.y || (there.top >= 0 && there.bottom <= canvas.height)) && (x === middle.x || (there.left >= 0 && there.right <= canvas.width));
    return isInside && isApart(there, others);
  });
  const farness = ({ x, y }: Point) => Math.hypot(x - middle.x, y - middle.y);
  return places.reduce<Point | undefined>((best, place) => (best && farness(best) <= farness(place) ? best : place), undefined);
}

/** How far down each of these goes so that all are below each other between `from` and `to`, in the order they have now. Undefined if they are too high for that. */
export function belowEachOther(areas: readonly Area[], from: number, to: number, gap: number): readonly number[] | undefined {
  const heights = areas.map(({ top, bottom }) => bottom - top);
  if (heights.reduce((sum, height) => sum + height + gap, gap) > to - from) return undefined;
  const middles = areas.map(({ top, bottom }) => (top + bottom) / 2);
  const inOrder = areas.map((_, i) => i).sort((one, other) => middles[one]! - middles[other]!);
  let edge = from + gap;
  for (const i of inOrder) {
    middles[i] = Math.max(middles[i]!, edge + heights[i]! / 2);
    edge = middles[i]! + heights[i]! / 2 + gap;
  }
  edge = to - gap;
  for (const i of inOrder.toReversed()) {
    middles[i] = Math.min(middles[i]!, edge - heights[i]! / 2);
    edge = middles[i]! - heights[i]! / 2 - gap;
  }
  return middles;
}

/** How far down each of these goes when they are too high for that: evenly between `from` and `to`, so that something of each can be seen. */
export function evenlyBetween(areas: readonly Area[], from: number, to: number): readonly number[] {
  const middles = areas.map(({ top, bottom }) => (top + bottom) / 2);
  const inOrder = areas.map((_, i) => i).sort((one, other) => middles[one]! - middles[other]!);
  const half = (i: number) => (areas[i]!.bottom - areas[i]!.top) / 2;
  const center = (from + to) / 2;
  const first = Math.min(center, from + half(inOrder[0]!));
  const last = Math.max(center, to - half(inOrder.at(-1)!));
  for (const [at, i] of inOrder.entries()) middles[i] = inOrder.length === 1 ? center : first + ((last - first) * at) / (inOrder.length - 1);
  return middles;
}

/** Whether a sticker, or one of its lines or corners, is on something that it should keep off. */
export function coversNothing(sticker: Area, { texts, faces, captions }: Omit<TakenAreas, "largePhoto">): boolean {
  return [texts, faces, captions].every((areas) => isApart(sticker, areas));
}

/** So much of a face is below it that somebody would mind. */
export function coversFace(sticker: Area, faces: readonly Area[]): boolean {
  return faces.some((face) => sharedArea(sticker, face) > (face.right - face.left) * (face.bottom - face.top) * COVERED_FACE);
}

/** The photo that is clearly larger than all others. `placements` are as in the engine's `Placements`. */
export function clearlyLargest(placements: ArrayLike<number>): number | undefined {
  let [largest, size, next] = [0, 0, 0];
  for (let i = 0; i * 4 < placements.length; i++) {
    const own = placements[i * 4 + 2]! * placements[i * 4 + 3]!;
    if (own > size) [largest, size, next] = [i, own, size];
    else next = Math.max(next, own);
  }
  return next > 0 && size >= next * CLEARLY_LARGER ? largest : undefined;
}

/** What a box takes that is turned by clockwise degrees around its middle. */
export function areaOf(middleX: number, middleY: number, width: number, height: number, angle: number): Area {
  const turn = (angle * Math.PI) / 180;
  const [cos, sin] = [Math.abs(Math.cos(turn)), Math.abs(Math.sin(turn))];
  const [halfWidth, halfHeight] = [(width * cos + height * sin) / 2, (width * sin + height * cos) / 2];
  return { left: middleX - halfWidth, right: middleX + halfWidth, top: middleY - halfHeight, bottom: middleY + halfHeight };
}

/** By more than anyone sees. */
export function isApart(one: Area, others: readonly Area[]): boolean {
  return others.every((other) => Math.min(one.right, other.right) - Math.max(one.left, other.left) < 0.5 || Math.min(one.bottom, other.bottom) - Math.max(one.top, other.top) < 0.5);
}

/** One was put on the other. Two that only touch at the edges weren't. */
export function liesOn(one: Area, other: Area): boolean {
  const size = (area: Area) => (area.right - area.left) * (area.bottom - area.top);
  return sharedArea(one, other) > Math.min(size(one), size(other)) * PUT_ON;
}

/** The smallest that holds them all. */
export function around(areas: readonly Area[]): Area {
  return {
    left: Math.min(...areas.map(({ left }) => left)), right: Math.max(...areas.map(({ right }) => right)),
    top: Math.min(...areas.map(({ top }) => top)), bottom: Math.max(...areas.map(({ bottom }) => bottom)),
  };
}

function sharedArea(a: Area, b: Area): number {
  return Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
}

/** The first number that differs decides. */
function isLess(a: readonly number[], b: readonly number[]): boolean {
  const i = a.findIndex((value, i) => Math.abs(value - b[i]!) > 1e-6);
  return i >= 0 && a[i]! < b[i]!;
}
