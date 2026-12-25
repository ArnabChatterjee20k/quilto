import type { PicturePart } from "./picture-copy.ts";

export interface Size {
  readonly width: number;
  readonly height: number;
}

/** The same for all photos that are looked at, so that similar ones can be compared. */
export interface Zoom {
  /** 1 shows the whole photo, as large as the area allows. */
  readonly factor: number;
  /** The point of the photo in the middle of the area, from 0 to 1. */
  readonly x: number;
  readonly y: number;
}

/** What is read from the original: a part of it, and how many pixels a pixel of it gets. */
export interface NeededPart extends PicturePart {
  readonly scale: number;
}

export const WHOLE: Zoom = { factor: 1, x: 0.5, y: 0.5 };
/** Read on every side of what shows, as a part of the area, so that moving a little needs nothing new. */
const MARGIN = 0.125;

const fitting = (photo: Size, area: Size) => Math.min(area.width / photo.width, area.height / photo.height);

/** Every photo can be zoomed this far, also one with fewer pixels than the screen. */
export const LEAST_LARGEST_FACTOR = 3;

/** Up to the pixels of the original, or further when that is little. Areas are in pixels of the screen. */
export function largestFactor(photo: Size, area: Size): number {
  return Math.max(LEAST_LARGEST_FACTOR, 1 / fitting(photo, area));
}

/** Whether a pixel of the photo takes more than one of the screen. A hundredth more can't be seen. */
export function isBeyondDetail(photo: Size, area: Size, zoom: Zoom): boolean {
  return placeInArea(photo, area, zoom).width > photo.width * 1.01;
}

/** Where the whole photo lies in the area. It leaves no room at an edge that it can fill. */
export function placeInArea(photo: Size, area: Size, zoom: Zoom): PicturePart {
  const scale = fitting(photo, area) * Math.min(zoom.factor, largestFactor(photo, area));
  const [width, height] = [photo.width * scale, photo.height * scale];
  const start = (length: number, room: number, middle: number) => Math.round(length <= room ? (room - length) / 2 : Math.min(0, Math.max(room - length, room / 2 - middle * length)));
  return { x: start(width, area.width, zoom.x), y: start(height, area.height, zoom.y), width, height };
}

/** Zoomed so that the point of the photo under `from` comes to `to`. */
export function zoomed(photo: Size, area: Size, zoom: Zoom, factor: number, from: { readonly x: number; readonly y: number }, to = from): Zoom {
  const before = placeInArea(photo, area, zoom);
  const newFactor = Math.min(largestFactor(photo, area), Math.max(1, factor));
  const scale = fitting(photo, area) * newFactor;
  const [width, height] = [photo.width * scale, photo.height * scale];
  const middle = (length: number, room: number, wanted: number) => (length <= room ? 0.5 : Math.min(1 - room / 2 / length, Math.max(room / 2 / length, wanted)));
  return {
    factor: newFactor,
    x: middle(width, area.width, (from.x - before.x) / before.width + (area.width / 2 - to.x) / width),
    y: middle(height, area.height, (from.y - before.y) / before.height + (area.height / 2 - to.y) / height),
  };
}

/** With `margin` 0, just what shows. */
export function neededPart(photo: Size, area: Size, zoom: Zoom, margin = MARGIN): NeededPart {
  const place = placeInArea(photo, area, zoom);
  const scale = place.width / photo.width;
  const cut = (start: number, room: number, length: number): [number, number] => {
    const from = Math.max(0, Math.floor((-start - room * margin) / scale));
    return [from, Math.min(length, Math.ceil((room * (1 + margin) - start) / scale)) - from];
  };
  const [x, width] = cut(place.x, area.width, photo.width);
  const [y, height] = cut(place.y, area.height, photo.height);
  return { x, y, width, height, scale: Math.min(1, scale) }; // Never larger than it is.
}

/** Whether what was read shows this sharp and without gaps. */
export function isEnough(read: NeededPart, needed: NeededPart): boolean {
  return read.x <= needed.x && read.y <= needed.y && read.x + read.width >= needed.x + needed.width && read.y + read.height >= needed.y + needed.height
    && read.scale >= needed.scale * 0.99;
}
