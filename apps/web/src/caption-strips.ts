import { captionPlaceOnPhoto, cornerRadiusOf, outlineOf, photoArea, rimsOfStrip, wholeCanvas } from "@quilto/engine";
import type { CaptionStrips, Collage, Color, PlacedTile } from "@quilto/engine";
import { WHITE } from "./background-choices.ts";
import { EM, halvesOf, lineOf, PADDING, shortened, shortenedInTwo, widestWord, widthOf } from "./caption-lines.ts";
import type { CaptionLine } from "./caption-lines.ts";
import type { CaptionsOfPhotos } from "./captions.ts";
import type { CaptionSize } from "./collage-choices.ts";
import { shapesOf } from "./text-fonts.ts";
import type { FontForAll } from "./text-fonts.ts";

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
/** What round corners may take of a strip's width on each side. */
const MOST_LOST = 0.15;
/** From the end of a strip to the letters of its last line, in font sizes. */
const UNDER_LETTERS = 0.5;
/** Above or below letters that reach further than usual. */
const LEAST_FREE = 0.08;

/** Captions with a chosen size: how large they are, as a part of their photo's short side, and at most and at least as a share of the canvas's side if it were a square. */
const PARTS = { small: [0.075, 0.0225, 0.0125], medium: [0.1, 0.03, 0.0165], large: [0.14, 0.042, 0.0215] } as const;
/** On tiny photos the least size is this part of their short side instead, or no word would fit. */
const MOST_OF_PHOTO = 0.16;
/** Smaller letters can't be read. As a share of the canvas's side if it were a square. In a print of 10 × 15 cm, capital letters are 1 mm high then. */
export const HARD_TO_READ = 0.0115;
/** The largest of the photos that share a size has no side longer than this many times that of the smallest. */
const ABOUT_THE_SAME = 1.3;
/** The part of its photo's height that a caption with a chosen size can take. */
const MOST_OF_HEIGHT = 0.4;
const SMALLER = 0.92;
/** For sizes that differ by less than anyone sees. */
const ABOUT = 1.02;

/** The font size that each caption should have, by the index of its photo, before anything is done to make its words fit. Undefined when each has its own. */
export function sizesWanted(photos: CaptionsOfPhotos, isUnder?: boolean): (index: number) => number | undefined {
  const { captionSize } = photos;
  if (!captionSize) {
    const forAll = sizeForAll(photos, isUnder);
    return () => forAll;
  }
  const sizes = new Map<number, number>();
  for (const group of sizeGroupsOf(photos)) {
    const size = sizeOn(photos, captionSize, Math.min(...group.map((i) => shortSide(photos, i))));
    for (const i of group) sizes.set(i, size);
  }
  return (index) => sizes.get(index);
}

/** The photos whose captions share a size, because they are about as large. By index, and only those with a caption. */
export function sizeGroupsOf(photos: CaptionsOfPhotos): readonly (readonly number[])[] {
  if (photos.sizeGroups) return photos.sizeGroups;
  const sides = Array.from(photos.captions.keys()).filter((i) => photos.captions[i]).map((i) => [i, shortSide(photos, i)] as const).sort((one, other) => other[1] - one[1]);
  const groups: number[][] = [];
  let largest = Infinity;
  for (const [i, side] of sides) {
    if (side * ABOUT_THE_SAME < largest) {
      groups.push([]);
      largest = side;
    }
    groups.at(-1)!.push(i);
  }
  return groups;
}

/** Whether the chosen size makes no caption larger than the next smaller one, or than the next larger one would when it is the smallest, because there is no room. */
export function isSizeInVain(photos: CaptionsOfPhotos, placed: readonly { readonly index: number; readonly size: number }[]): boolean {
  if (!photos.captionSize || placed.length === 0) return false;
  const smaller = sizesWanted({ ...photos, captionSize: photos.captionSize === "large" ? "medium" : "small" });
  const own = sizesWanted(photos);
  return placed.every(({ index, size }) => size <= smaller(index)! * ABOUT && size * ABOUT < own(index)!);
}

const shortSide = ({ placements }: CaptionsOfPhotos, index: number) => Math.min(placements[index * 4 + 2]!, placements[index * 4 + 3]!);

function sizeOn({ collage }: CaptionsOfPhotos, size: CaptionSize, side: number): number {
  const [ofPhoto, most, least] = PARTS[size];
  return Math.max(Math.min(least * sideOf(collage), MOST_OF_PHOTO * side), Math.min(ofPhoto * side, most * sideOf(collage)));
}

/** For a photo that is resized. It keeps what it has in common with others until it is let go. */
export function sizeInDrag(photos: CaptionsOfPhotos, index: number, tile: PlacedTile): number | undefined {
  const wanted = sizesWanted(photos)(index);
  if (!photos.captionSize || !wanted) return wanted;
  const now = sizeOn(photos, photos.captionSize, Math.min(tile.width, tile.height));
  return (wanted / sizeOn(photos, photos.captionSize, shortSide(photos, index))) * now;
}

/** The least size of the letters on this photo. */
const leastIn = (photos: CaptionsOfPhotos, index: number) =>
  photos.captionSize ? Math.min(HARD_TO_READ * sideOf(photos.collage), MOST_OF_PHOTO * shortSide(photos, index)) : leastSize(photos.collage);

/** The lines of a caption and their font size. */
export interface Letters {
  readonly lines: readonly CaptionLine[];
  readonly size: number;
}

/**
 * What a caption with a chosen size can look like, the best first: whole in one line or two, then in smaller and smaller letters down to the
 * least ones that can be read, then without its end, and at last in letters that are too small to read. Those are only for a caption
 * that would hide a face or be hidden itself. Those larger than `most` are left out.
 */
export function* lettersFor(photos: CaptionsOfPhotos, index: number, words: string, wanted: number, isUnder: boolean, most = Infinity): Generator<Letters, void> {
  const least = Math.min(wanted, leastIn(photos, index));
  for (const size of sizesDown(wanted, least)) if (size <= most) for (const lines of linesWith(photos, index, words, size, isUnder).whole) yield { lines, size };
  if (least <= most) for (const lines of linesWith(photos, index, words, least, isUnder).cut()) yield { lines, size: least };
  for (const size of sizesDown(least, Math.min(least, leastSize(photos.collage))).slice(1)) {
    if (size > most) continue;
    const { whole, cut } = linesWith(photos, index, words, size, isUnder);
    for (const lines of [...whole, ...cut()]) yield { lines, size };
  }
}

function sizesDown(largest: number, least: number): readonly number[] {
  const count = Math.ceil(Math.log(least / largest) / Math.log(SMALLER) - 1e-6);
  return Array.from({ length: count + 1 }, (_, i) => (i === count ? least : largest * SMALLER ** i));
}

/** The ways to have all words with letters of this size, and those to leave out the end where all don't fit. */
function linesWith(photos: CaptionsOfPhotos, index: number, words: string, size: number, isUnder: boolean): { readonly whole: readonly (readonly CaptionLine[])[]; cut(): readonly (readonly CaptionLine[])[] } {
  const { placements, captionFont: font } = photos;
  const mostHigh = placements[index * 4 + 3]! * MOST_OF_HEIGHT - (isUnder ? bothRims(photos, index) : 0);
  const [inOne, halves] = [[lineOf(words, font)], halvesOf(words, font)];
  const roomFor = (lines: readonly CaptionLine[]) => (isUnder ? inRoundStrip(photos, index, size).room : roomOnPhoto(photos, index, size, lines));
  const fits = (lines: readonly CaptionLine[]) => widthOf(lines, size) <= roomFor(lines) * (1 + 1e-6);
  const lettersIn = (lines: readonly CaptionLine[]) => (roomFor(lines) * EM) / size - PADDING * 2;
  const hasWholeWords = (lines: readonly CaptionLine[]) => lines === inOne || widestWord(words, font) <= lettersIn(lines);
  const possible = [inOne, ...(halves.length > 1 && linesHeight(halves, size, font) <= mostHigh ? [halves] : [])];
  return {
    whole: possible.filter(fits),
    cut: () => possible.filter((lines) => !fits(lines) && hasWholeWords(lines)).reverse().map((lines) => (lines === halves ? shortenedInTwo(words, font, lettersIn(lines)) : [shortened(words, font, lettersIn(lines))])),
  };
}

/** Round corners take some of a strip's width, most of it where its last line is. So the lines go up until each side has lost `MOST_LOST` at most. */
function inRoundStrip(photos: CaptionsOfPhotos, index: number, size: number): { readonly room: number; readonly up: number } {
  const { placements, collage } = photos;
  const [width, height] = [placements[index * 4 + 2]!, placements[index * 4 + 3]!];
  const radius = Math.min(cornerRadiusOf(collage), width / 2, height / 2);
  const intoCorner = Math.max(0, radius - rimsIn(photos, index)[1] - size * UNDER_LETTERS);
  const lost = radius - Math.sqrt(radius ** 2 - intoCorner ** 2);
  const lostAbove = Math.min(lost, width * MOST_LOST);
  return { room: Math.min(areaIn(photos, index).width, width - lostAbove * 2), up: intoCorner - Math.sqrt(radius ** 2 - (radius - lostAbove) ** 2) };
}

function roomOnPhoto({ collage, placements, angles, captionFont }: CaptionsOfPhotos, index: number, size: number, lines: readonly CaptionLine[]): number {
  const boxHeight = lines.length > 1 ? linesHeight(lines, 1, captionFont) : undefined;
  return captionPlaceOnPhoto(0, placements.subarray(index * 4, index * 4 + 4), angles?.[index] || 0, cornerRadiusOf(collage), collage.photoStyle?.frame, outlineOf(collage), collage.canvas, size, boxHeight)?.width ?? 0;
}

/** The size that all captions share, so that nearly all of them fit. Undefined when each has its own. */
function sizeForAll(photos: CaptionsOfPhotos, isUnder = photos.collage.captionStrips !== undefined): number | undefined {
  if (!photos.hasOneSize) return undefined;
  const largest = photos.captions.flatMap((words, i) => (words ? [largestSize(photos, i, words, isUnder)] : [])).sort((a, b) => a - b);
  return Math.max(leastSize(photos.collage), largest[0] ?? 0, (largest[largest.length >> 1] ?? 0) * LEAST_FOR_ALL);
}

/** That one, or less for words or a photo that it is too large for. */
export function sizeOf(photos: CaptionsOfPhotos, index: number, words: string, forAll: number, isUnder: boolean): number {
  return Math.max(leastSize(photos.collage), Math.min(forAll, largestSize(photos, index, words, isUnder)));
}

/** Of the canvas if it were a square. It is the whole one, also with a frame around the collage: how well letters can be read depends on how large the picture is. */
export function sideOf(collage: Pick<Collage, "canvas" | "within">): number {
  const { width, height } = wholeCanvas(collage);
  return Math.sqrt(width * height);
}

const leastSize = (collage: Collage) => sideOf(collage) * LEAST_SIZE;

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
  const usual = Math.min(Math.min(width, height) * PART_OF_PLACE, sideOf(collage) * PART_OF_CANVAS);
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
export function linesHeight(lines: readonly CaptionLine[], size: number, font: FontForAll): number {
  const { lineHeight } = shapesOf(font);
  const reach = Math.max(...lines.map(({ reach }) => reach)) / EM + LEAST_FREE;
  return ((lines.length - 1) * lineHeight + 2 * Math.max(reach, (lineHeight + AROUND_LINES) / 2)) * size;
}

/** A caption in its strip with this font size, in one line if it fits and two at most. */
export function linesInStrip(photos: CaptionsOfPhotos, index: number, words: string, size: number): readonly CaptionLine[] {
  if (photos.captionSize) {
    const { whole, cut } = linesWith(photos, index, words, size, true);
    return whole[0] ?? cut()[0]!;
  }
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
 * room between them, the letters get smaller, with a chosen size even too small to read: over the photo they could hide a face. Undefined when
 * that isn't enough either, or the photo is too small for a strip.
 */
export function stripFor(photos: CaptionsOfPhotos, index: number, words: string, forAll: number, canBeSeen: (strip: CaptionStrip) => boolean): CaptionStrip | undefined {
  const tileHeight = photos.placements[index * 4 + 3]!;
  const { y, height: photoHeight } = areaIn(photos, index);
  for (const { lines: inStrip, size } of lettersInStrip(photos, index, words, forAll)) {
    const lines = linesHeight(inStrip, size, photos.captionFont) + bothRims(photos, index) + (photos.captionSize ? inRoundStrip(photos, index, size).up : 0);
    if (lines > tileHeight * MOST_WITH_LEAST_SIZE) continue;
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

/** The largest first. Most strips have it, so the others are only worked out when they are asked for. */
function* lettersInStrip(photos: CaptionsOfPhotos, index: number, words: string, wanted: number): Generator<Letters, void> {
  if (photos.captionSize) {
    let before: number | undefined;
    for (const letters of lettersFor(photos, index, words, wanted, true)) {
      if (letters.size !== before) yield letters; // Of each size the strip has the first ones, see `linesInStrip`.
      before = letters.size;
    }
    return;
  }
  const largest = sizeOf(photos, index, words, wanted, true);
  for (const part of SIZES_TRIED) {
    const size = Math.max(largest * part, leastSize(photos.collage));
    yield { lines: linesInStrip(photos, index, words, size), size };
  }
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
  const strip = words && captionStrips!.heights[index]! > 0 ? stripFor(alone(photos, index, tile), 0, words, sizeInDrag(photos, index, tile)!, () => true) : undefined;
  return { ...captionStrips!, heights: captionStrips!.heights.with(index, strip?.height ?? 0), sizes: captionStrips!.sizes.with(index, strip?.size ?? 0) };
}

/** The photo at this index as the only one, in another place. */
export function alone(photos: CaptionsOfPhotos, index: number, { x, y, width, height, angle }: PlacedTile): CaptionsOfPhotos {
  return { ...photos, sizeGroups: undefined, captions: [photos.captions[index]], placements: Float32Array.of(x - width / 2, y - height / 2, width, height), angles: Float32Array.of(angle), captionSides: [], faces: [] };
}
