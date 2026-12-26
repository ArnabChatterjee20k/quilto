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
}

/** `top` and `bottom` stay free above the first and below the last row, and `lines` lines of text go below each photo, but not below small ones. `lineHeight` goes by the size of the letters. */
export function placeList(count: number, width: number, top: number, bottom: number, lines: number, isSmall = false, lineHeight = USUAL_LINE): PhotoList {
  const isNarrow = width < NARROW;
  const [side, gap, smallest] = isSmall ? (isNarrow ? [7, 4, SMALLEST] : [28, 10, 100]) : isNarrow ? [12, 10, 96] : [28, 20, 170];
  const columns = Math.max(1, Math.floor((width - side * 2 + gap) / (smallest + gap)));
  const cellWidth = (width - side * 2 - gap * (columns - 1)) / columns;
  const photoHeight = Math.max(SMALLEST, Math.round(cellWidth * 0.85));
  const rowHeight = photoHeight + (isSmall ? 0 : 6 + lines * lineHeight) + gap;
  return { columns, cellWidth, photoHeight, rowHeight, lineHeight, left: side, top, gap, count, height: top + Math.ceil(count / columns) * rowHeight - gap + bottom };
}

export function cellAt({ columns, cellWidth, rowHeight, left, top, gap }: PhotoList, index: number): { readonly x: number; readonly y: number } {
  return { x: left + (index % columns) * (cellWidth + gap), y: top + Math.floor(index / columns) * rowHeight };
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
  const row = Math.floor((y - list.top) / list.rowHeight);
  if (column < 0 || column >= list.columns || row < 0) return undefined;
  const index = row * list.columns + column;
  const cell = cellAt(list, index);
  return index < list.count && x < cell.x + list.cellWidth && y < cell.y + list.rowHeight - list.gap ? index : undefined;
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
export function shownBetween({ columns, rowHeight, top, count }: PhotoList, from: number, to: number): [number, number] {
  const row = (y: number) => Math.max(0, Math.floor((y - top) / rowHeight));
  return [Math.min(count, row(from) * columns), Math.min(count, (row(to) + 1) * columns)];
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
