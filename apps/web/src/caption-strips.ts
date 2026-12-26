import { captionPlaceOnPhoto, cornerRadiusOf, outlineOf, photoArea, rimsOfStrip } from "@quilto/engine";
import type { CanvasSize, CaptionStrips, Collage, Color, PlacedTile, TextFont } from "@quilto/engine";
import { WHITE } from "./background-choices.ts";
import { EM, halvesOf, lineOf, PADDING, shortened, widthOf } from "./caption-lines.ts";
import type { CaptionLine } from "./caption-lines.ts";
import type { CaptionsOfPhotos } from "./captions.ts";
import { fontShapes } from "./text-fonts.ts";

/** Smaller letters can't be read in the saved picture. As a share of the canvas's side if it were a square. */
const LEAST_SIZE = 0.0055;
/** The size that all captions share is no smaller than this part of what half of them could have. The few that need less are smaller by themselves. */
const LEAST_FOR_ALL = 0.7;
/** The largest size on paper, as a part of the place's short side, and of the canvas's side if it were a square. On a photo it is smaller. */
const [PART_OF_PLACE, PART_OF_CANVAS] = [0.1, 0.034];
/** The most of its place that a caption takes from a photo. With letters that can't get smaller it can be more. */
const [MOST_STRIP, MOST_WITH_LEAST_SIZE] = [0.25, 0.4];
/** The same with a part under it that other photos lie on. */
const MOST_RAISED = 0.45;
/** Parts of the size that a caption would have, while there is no room for it between other photos. */
const SIZES_TRIED = [1, 0.85, 0.7];
/** Above and below the lines together, in font sizes. */
const AROUND_LINES = 0.6;
/** Above or below letters that reach further than usual. */
const LEAST_FREE = 0.08;

/** The size that all captions share, so that nearly all of them fit. Undefined when each has its own. */
export function sizeForAll(photos: CaptionsOfPhotos, isUnder = photos.collage.captionStrips !== undefined): number | undefined {
  if (!photos.hasOneSize) return undefined;
  const largest = photos.captions.flatMap((words, i) => (words ? [largestSize(photos, i, words, isUnder)] : [])).sort((a, b) => a - b);
  return Math.max(leastSize(photos.collage.canvas), largest[0] ?? 0, (largest[largest.length >> 1] ?? 0) * LEAST_FOR_ALL);
}

/** That one, or less for words or a photo that it is too large for. */
export function sizeOf(photos: CaptionsOfPhotos, index: number, words: string, forAll: number, isUnder: boolean): number {
  return Math.max(leastSize(photos.collage.canvas), Math.min(forAll, largestSize(photos, index, words, isUnder)));
}

const sideOf = ({ width, height }: CanvasSize) => Math.sqrt(width * height);
const leastSize = (canvas: CanvasSize) => sideOf(canvas) * LEAST_SIZE;

/** The largest one with which all of the words fit. */
function largestSize(photos: CaptionsOfPhotos, index: number, words: string, isUnder: boolean): number {
  const { collage, placements, angles, captionFont } = photos;
  const { frame } = collage.photoStyle ?? {};
  const tile = placements.subarray(index * 4, index * 4 + 4);
  const inOne = [lineOf(words, captionFont)];
  if (!isUnder) {
    const place = captionPlaceOnPhoto(0, tile, angles?.[index] || 0, cornerRadiusOf(collage), frame, outlineOf(collage), collage.canvas);
    return place ? Math.min(place.size, place.width / widthOf(inOne, 1)) : Infinity;
  }
  const [, , width, height] = tile as unknown as [number, number, number, number];
  const usual = Math.min(Math.min(width, height) * PART_OF_PLACE, sideOf(collage.canvas) * PART_OF_CANVAS);
  const sizeWith = (lines: readonly CaptionLine[]) =>
    Math.min(usual, areaIn(photos, index).width / widthOf(lines, 1), (height * MOST_STRIP - bothRims(photos, index)) / linesHeight(lines, 1, captionFont));
  return Math.max(sizeWith(inOne), sizeWith(halvesOf(words, captionFont)));
}

/** Of the photo as it is without a strip. */
const areaIn = ({ collage, placements }: CaptionsOfPhotos, index: number) =>
  photoArea(placements[index * 4 + 2]!, placements[index * 4 + 3]!, 0, collage.photoStyle?.frame, "rectangle");

/** Above and below the lines, for the lines or the bar of a frame, or a torn edge. */
export const rimsIn = ({ collage, placements }: CaptionsOfPhotos, index: number) =>
  rimsOfStrip(placements[index * 4 + 2]!, placements[index * 4 + 3]!, collage.photoStyle?.frame);
const bothRims = (photos: CaptionsOfPhotos, index: number) => rimsIn(photos, index)[0] + rimsIn(photos, index)[1];

/** How high the lines are, with what is free above and below them. Marks above or below letters can need more of that. */
export function linesHeight(lines: readonly CaptionLine[], size: number, font: TextFont): number {
  const { lineHeight } = fontShapes[font];
  const reach = Math.max(...lines.map(({ reach }) => reach)) / EM + LEAST_FREE;
  return ((lines.length - 1) * lineHeight + 2 * Math.max(reach, (lineHeight + AROUND_LINES) / 2)) * size;
}

/** A caption in its strip, in one line if it fits and two at most. */
export function linesInStrip(photos: CaptionsOfPhotos, index: number, words: string, size: number): readonly CaptionLine[] {
  const { placements, captionFont: font } = photos;
  const room = areaIn(photos, index).width;
  const fits = (lines: readonly CaptionLine[]) => widthOf(lines, size) <= room * (1 + 1e-6);
  const inOne = [lineOf(words, font)];
  if (fits(inOne)) return inOne;
  const roomForLetters = (room * EM) / size - PADDING * 2;
  const halves = halvesOf(words, font);
  if (linesHeight(halves, size, font) + bothRims(photos, index) > placements[index * 4 + 3]! * MOST_WITH_LEAST_SIZE) return [shortened(words, font, roomForLetters)];
  if (fits(halves)) return halves;
  const [first, second] = halves;
  if (!second || !fits([first!])) return [shortened(words, font, roomForLetters)];
  return [first!, shortened(second.words, font, roomForLetters)];
}

/** One strip and the font size in it. */
export interface CaptionStrip {
  readonly height: number;
  readonly size: number;
}

/**
 * The strip is as high as its lines and the rims of the frame around them, and in a frame with a wider lower edge so high that they are in its middle. Where other photos lie on its lower
 * part, it is higher and the lines are above that. The photo loses little by it, because that part of it could not be seen either. When there is no
 * room between them, the letters get smaller. Undefined when that isn't enough either, or the photo is too small for a strip.
 */
export function stripFor(photos: CaptionsOfPhotos, index: number, words: string, forAll: number, canBeSeen: (strip: CaptionStrip) => boolean): CaptionStrip | undefined {
  const tileHeight = photos.placements[index * 4 + 3]!;
  const { y, height: photoHeight } = areaIn(photos, index);
  const largest = sizeOf(photos, index, words, forAll, true);
  for (const part of SIZES_TRIED) {
    const size = Math.max(largest * part, leastSize(photos.collage.canvas));
    const lines = linesHeight(linesInStrip(photos, index, words, size), size, photos.captionFont) + bothRims(photos, index);
    if (lines > tileHeight * MOST_WITH_LEAST_SIZE) return undefined;
    const step = lines / 4;
    const lowest = Math.max(lines, (lines + tileHeight - y - photoHeight) / 2);
    for (let height = lowest; height === lowest || height <= tileHeight * MOST_RAISED; height += step) {
      if (!canBeSeen({ height, size })) continue;
      // Not in whole steps, so that it follows a slider evenly.
      for (let less = step / 2; height > lowest && less > step / 20; less /= 2) if (canBeSeen({ height: height - less, size })) height -= less;
      return { height, size };
    }
  }
  return undefined;
}

/**
 * Photos that end at the same line, as those of a row, also end at the same height with strips under them. When at least half of them have a
 * caption, the others give up the same room. In Freeform that is so for those that are still in line.
 */
export function evenInRows({ placements, angles }: CaptionsOfPhotos, heights: Float32Array): Float32Array {
  const endOf = (i: number) => placements[i * 4 + 1]! + placements[i * 4 + 3]!;
  const rows: number[][] = [];
  // In Columns nearly every photo ends at another line, so comparing it with all lines would take too long in each step of a drag.
  for (const i of Array.from(heights.keys()).filter((i) => !angles?.[i]).sort((one, other) => endOf(one) - endOf(other))) {
    const row = rows.at(-1);
    if (row && endOf(i) - endOf(row[0]!) < 1) row.push(i);
    else rows.push([i]);
  }
  const even = heights.slice();
  for (const row of rows) {
    const highest = Math.max(...row.map((i) => heights[i]!));
    const isForAll = row.filter((i) => heights[i]! > 0).length >= row.length / 2;
    for (const i of row) if ((isForAll || heights[i]! > 0) && highest <= placements[i * 4 + 3]! * MOST_WITH_LEAST_SIZE) even[i] = highest;
  }
  return even;
}

/** The background's color where that is plain, so that the strips can't be told from it, and otherwise white. */
export function stripColor(background: Collage["background"]): Color {
  const plain = !("kind" in background) ? background : background.kind === "solid" ? background.color : undefined;
  return plain?.[3] === 1 ? plain : WHITE;
}

/** The strips while one photo is resized. The size that all captions share stays as it is. */
export function stripsInDrag(photos: CaptionsOfPhotos, index: number, tile: PlacedTile): CaptionStrips {
  const { captionStrips } = photos.collage;
  const words = photos.captions[index];
  const strip = words && captionStrips!.heights[index]! > 0 ? stripFor(alone(photos, index, tile), 0, words, sizeForAll(photos)!, () => true) : undefined;
  return { ...captionStrips!, heights: captionStrips!.heights.with(index, strip?.height ?? 0), sizes: captionStrips!.sizes.with(index, strip?.size ?? 0) };
}

/** The photo at this index as the only one, in another place. */
export function alone(photos: CaptionsOfPhotos, index: number, { x, y, width, height, angle }: PlacedTile): CaptionsOfPhotos {
  return { ...photos, captions: [photos.captions[index]], placements: Float32Array.of(x - width / 2, y - height / 2, width, height), angles: Float32Array.of(angle), captionSides: [], faces: [] };
}
