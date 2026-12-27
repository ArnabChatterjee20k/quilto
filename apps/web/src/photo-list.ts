import type { Collage, Color, Photo, Placements } from "@quilto/engine";

/** Large enough for a finger, also without a name below. */
const SMALLEST = 72;
/** Below this width, photos are smaller, so that three fit beside each other on a phone. */
const NARROW = 600;

const numbers = new Intl.NumberFormat("en");

export function photoCountText(count: number): string {
  return count === 1 ? "1 photo" : `${numbers.format(count)} photos`;
}

/** For the names below photos, with the browser's usual size of letters. */
export const USUAL_LINE = 18;

/** Of the circle that ticks a photo, in its top left corner. */
export const TICK_SIZE = 24;
const TICK_INSET = 6;
/** Large enough for a finger. */
const TICK_REACH = 44;

/** For the words above a group and its button. On a narrow page, more words stand below them. */
export const headingHeight = (width: number) => (width < NARROW ? 64 : 48);

/** Photos in rows of their own. */
interface PlacedGroup {
  readonly from: number;
  /** After the last one. */
  readonly end: number;
  /** Of its first photos. */
  readonly top: number;
}

/** Even places for all photos, in CSS pixels from the top left of the list. */
export interface PhotoList {
  readonly columns: number;
  readonly cellWidth: number;
  /** Without the name below it. */
  readonly photoHeight: number;
  readonly rowHeight: number;
  /** Of the names below the photos. */
  readonly lineHeight: number;
  readonly left: number;
  readonly top: number;
  readonly gap: number;
  readonly count: number;
  readonly height: number;
  /** Above each group. */
  readonly headingHeight: number;
  /** One, with all photos, when there are no headings. */
  readonly groups: readonly PlacedGroup[];
}

/** `top` and `bottom` stay free above the first and below the last row, and `lines` lines of text go below each photo, but not below small ones. `lineHeight` goes by the size of the letters. With `groupSizes`, each group has a heading above it. */
export function placeList(count: number, width: number, top: number, bottom: number, lines: number, isSmall = false, lineHeight = USUAL_LINE, groupSizes?: readonly number[]): PhotoList {
  const isNarrow = width < NARROW;
  const [side, gap, smallest] = isSmall ? (isNarrow ? [7, 4, SMALLEST] : [28, 10, 100]) : isNarrow ? [12, 10, 96] : [28, 20, 170];
  const columns = Math.max(1, Math.floor((width - side * 2 + gap) / (smallest + gap)));
  const cellWidth = (width - side * 2 - gap * (columns - 1)) / columns;
  const photoHeight = Math.max(SMALLEST, Math.round(cellWidth * 0.85));
  const rowHeight = photoHeight + (isSmall ? 0 : 6 + lines * lineHeight) + gap;
  const heading = groupSizes ? headingHeight(width) : 0;
  let [from, end] = [0, top];
  const groups = (groupSizes ?? [count]).map((size): PlacedGroup => {
    const group = { from, end: from + size, top: end + heading };
    [from, end] = [group.end, group.top + Math.ceil(size / columns) * rowHeight];
    return group;
  });
  return { columns, cellWidth, photoHeight, rowHeight, lineHeight, left: side, top, gap, count, height: end - gap + bottom, headingHeight: heading, groups };
}

const groupOf = ({ groups }: PhotoList, index: number) => groups.findLast(({ from }) => from <= index) ?? groups[0]!;
/** The group that a height is in, below its heading or in the heading of the next one. */
const groupAt = ({ groups }: PhotoList, y: number) => groups.findLast(({ top }) => top <= y) ?? groups[0]!;

export function cellAt(list: PhotoList, index: number): { readonly x: number; readonly y: number } {
  const { columns, cellWidth, rowHeight, left, gap } = list, { from, top } = groupOf(list, index);
  return { x: left + ((index - from) % columns) * (cellWidth + gap), y: top + Math.floor((index - from) / columns) * rowHeight };
}

/** The same places without groups, for so many photos. */
export const ungrouped = (list: PhotoList, count: number): PhotoList => ({ ...list, count, headingHeight: 0, groups: [{ from: 0, end: count, top: list.top }] });

/** The photo above (-1) or below (1), also in the group beside this one. Out of the list when there is none. */
export function indexBeside(list: PhotoList, index: number, step: -1 | 1): number {
  const { columns, groups } = list, { from, end } = groupOf(list, index), to = index + step * columns;
  if (groups.length === 1 || (to >= from && to < end)) return to;
  const column = (index - from) % columns, row = Math.floor((index - from) / columns);
  if (step > 0 && row < Math.floor((end - 1 - from) / columns)) return end - 1; // The last row is shorter.
  const next = groups[groups.findIndex((group) => group.from === from) + step];
  if (!next) return step > 0 ? list.count : -1;
  const start = step > 0 ? next.from : next.from + Math.floor((next.end - 1 - next.from) / columns) * columns;
  return Math.min(next.end - 1, start + column);
}

/** Of the middle of a photo, in the scrolled list. */
export function heightInWindow(list: PhotoList, index: number, scroll: number): number {
  return cellAt(list, index).y + list.photoHeight / 2 - scroll;
}

/** Where the list is scrolled to so that the middle of a photo is at that height, as far as the list goes. */
export function scrollToShow(list: PhotoList, index: number, height: number, windowHeight: number): number {
  return Math.max(0, Math.min(list.height - windowHeight, heightInWindow(list, index, height)));
}

/** The photo at a point of the list, with its name. Undefined between photos. */
export function indexAt(list: PhotoList, x: number, y: number): number | undefined {
  const column = Math.floor((x - list.left) / (list.cellWidth + list.gap));
  const { from, end, top } = groupAt(list, y);
  const row = Math.floor((y - top) / list.rowHeight);
  if (column < 0 || column >= list.columns || row < 0) return undefined;
  const index = from + row * list.columns + column;
  if (index >= end) return undefined;
  const cell = cellAt(list, index);
  return x < cell.x + list.cellWidth && y < cell.y + list.rowHeight - list.gap ? index : undefined;
}

/** The same for any point. Between photos, it is one beside it. */
export function nearestTo(list: PhotoList, x: number, y: number): number {
  const column = Math.max(0, Math.min(list.columns - 1, Math.floor((x - list.left) / (list.cellWidth + list.gap))));
  return Math.min(list.count - 1, shownBetween(list, y, y)[0] + column);
}

/** Where the tick of a photo is, inside its own corner. */
export function tickAt(placement: ArrayLike<number>): { readonly x: number; readonly y: number } {
  return { x: placement[0]! + TICK_INSET, y: placement[1]! + TICK_INSET };
}

/** On a small photo it is at least the circle and ends before the middle, which picks the photo, and goes on outside of the photo instead. */
export function isOnTick(placement: ArrayLike<number>, x: number, y: number, isSmall: boolean): boolean {
  const usualEnd = TICK_INSET + TICK_SIZE / 2 + TICK_REACH / 2;
  return [x - placement[0]!, y - placement[1]!].every((distance, i) => {
    const end = isSmall ? Math.min(usualEnd, Math.max(TICK_INSET + TICK_SIZE, placement[i + 2]! / 2 - 2)) : usualEnd;
    return distance < end && distance >= end - TICK_REACH;
  });
}

/** Of the button that shows a photo large, in its bottom right corner. */
export const LOOK_BUTTON_SIZE = 26;

export function lookButtonAt(placement: ArrayLike<number>): { readonly x: number; readonly y: number } {
  return { x: placement[0]! + placement[2]! - LOOK_BUTTON_SIZE - TICK_INSET, y: placement[1]! + placement[3]! - LOOK_BUTTON_SIZE - TICK_INSET };
}

/** Only where the tick isn't. Small photos have none. */
export function isOnLook(placement: ArrayLike<number>, x: number, y: number): boolean {
  const button = lookButtonAt(placement);
  const [dx, dy] = [x - button.x - LOOK_BUTTON_SIZE / 2, y - button.y - LOOK_BUTTON_SIZE / 2];
  return Math.abs(dx) < TICK_REACH / 2 && Math.abs(dy) < TICK_REACH / 2 && !isOnTick(placement, x, y, false);
}

/** The first photo that shows between two heights, and the one after the last. */
export function shownBetween(list: PhotoList, from: number, to: number): [number, number] {
  const { columns, rowHeight } = list;
  const [start, end] = [from, to].map((y, i) => {
    const group = groupAt(list, y);
    return Math.min(group.end, group.from + (Math.max(0, Math.floor((y - group.top) / rowHeight)) + i) * columns);
  });
  return [start!, end!];
}

/** Whole photos in the middle of their places, as a collage that the renderer can draw. */
export function listAsCollage(list: PhotoList, photos: readonly Photo[], width: number, background: Color): { readonly collage: Collage; readonly placements: Placements } {
  const placements = new Float32Array(photos.length * 4);
  photos.forEach((photo, i) => {
    const { x, y } = cellAt(list, i);
    const scale = Math.min(list.cellWidth / photo.width, list.photoHeight / photo.height);
    const [photoWidth, photoHeight] = [photo.width * scale, photo.height * scale];
    placements.set([x + (list.cellWidth - photoWidth) / 2, y + (list.photoHeight - photoHeight) / 2, photoWidth, photoHeight], i * 4);
  });
  return {
    collage: { canvas: { width, height: list.height }, layout: { kind: "grid", columns: list.columns }, margin: 0, gap: 0, cornerRadius: 0, background },
    placements,
  };
}

/** The whole name if it fits. Else it loses its ending and then its middle, because the numbers of photos are at the end. */
export function shortNameOf(name: string, width: number, widthOf: (text: string) => number): string {
  const withoutEnding = name.replace(/(?<=.)\.[^. ]{1,5}$/u, "");
  for (const whole of [name, withoutEnding]) if (widthOf(whole) <= width) return whole;
  const characters = [...withoutEnding];
  let [fits, tooMany] = [2, characters.length];
  while (tooMany - fits > 1) {
    const kept = (fits + tooMany) >> 1;
    if (widthOf(withMiddleGone(characters, kept)) <= width) fits = kept;
    else tooMany = kept;
  }
  return withMiddleGone(characters, fits);
}

function withMiddleGone(characters: readonly string[], kept: number): string {
  const start = Math.floor(kept / 2); // The end gets one more.
  return `${characters.slice(0, start).join("")}…${characters.slice(characters.length - (kept - start)).join("")}`;
}
