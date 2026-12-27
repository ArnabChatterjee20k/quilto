import { captionOnPage } from "./page-edges.ts";
import {
  captionPlace, captionPlaceOnPhoto, captionPlacesOnPhoto, cornerRadiusOf, frameMaterial, hexagonCorners, isInOutline, outlineOf, tilesOverlap, visiblePhotoStyle,
} from "@quilto/engine";
import type { CanvasSize, CaptionPlace, CaptionStrips, Collage, CollageText, Outline, PlacedTile, Placements, TextFont, View } from "@quilto/engine";
import { clearestOn, WHITE as WHITE_LETTERS } from "./background-choices.ts";
import { EM, lineOf, PADDING, shortened, widthOf } from "./caption-lines.ts";
import type { CaptionLine } from "./caption-lines.ts";
import { alone, evenInRows, HARD_TO_READ, lettersFor, linesHeight, linesInStrip, rimsIn, sideOf, sizeInDrag, sizeOf, sizesWanted, stripColor, stripFor, stripsInDrag } from "./caption-strips.ts";
import type { CaptionStrip, Letters } from "./caption-strips.ts";
import { textsOf } from "./collage-choices.ts";
import type { CaptionSize, CollageChoices } from "./collage-choices.ts";
import { areaOf } from "./text-place.ts";
import type { Area } from "./text-place.ts";
import { prepareLetters } from "./text-drawing.ts";
import { fontShapes } from "./text-fonts.ts";

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Where on its photo a caption is wanted. */
export type CaptionSide = "bottom" | "top";

/** One for each photo in one look, and the photos as they are placed. */
export interface CaptionsOfPhotos {
  /** Where it has a strip under a photo, the caption is there. The others are on their photos. */
  readonly collage: Collage;
  readonly placements: Placements;
  readonly angles: Float32Array | undefined;
  /** By the place in `placements`. Undefined for a photo without one. */
  readonly captions: readonly (string | undefined)[];
  readonly captionFont: TextFont;
  /** Otherwise each has the size that suits its photo and its words, as in collages from before there was a choice. */
  readonly hasOneSize: boolean;
  /** With one, photos of about the same size share a size that can be read, and a longer caption gets two lines. `hasOneSize` is for those without. */
  readonly captionSize?: CaptionSize | undefined;
  /** While a slider is dragged, those from before, see `sizeGroupsOf`. A caption would suddenly be larger or smaller when its photo got into another one. */
  readonly sizeGroups?: readonly (readonly number[])[] | undefined;
  /** Where the person wants them on their photos, also if that is on a face. */
  readonly captionSides: readonly (CaptionSide | undefined)[];
  /** The faces that can be seen in each photo with a caption, in canvas pixels. What matters most of a face can be there more than once, and counts more then. */
  readonly faces: readonly (readonly Area[] | undefined)[];
}

/** A place on a photo, whatever its size. */
interface Spot {
  /** As in `captionPlaceOnPhoto`. */
  readonly up: number;
  /** To the left or right edge, or in the middle. */
  readonly toSide: -1 | 0 | 1;
}

/** A caption in its photo, in canvas pixels, turned around its middle. */
export interface PlacedCaption extends CaptionPlace {
  readonly angle: number;
  /** One or two. */
  readonly lines: readonly CaptionLine[];
  readonly ink: string;
  /** The font size after making a long line fit. */
  readonly size: number;
  /** Whether its end is left out. */
  readonly isCut: boolean;
  /** Whether it hides a part of a face, because every place on its photo does. */
  readonly hidesFace: boolean;
  /** With a chosen size, when it got smaller or has other lines for the sake of a face or another photo: the part it has of the size it would have. */
  readonly part: number | undefined;
  /** The index of its photo. */
  readonly index: number;
  /** Not where it usually is, but off another photo or a face, or because the person wants it there. */
  readonly movedTo: Spot | undefined;
}

/** Smaller letters can't be read on a screen. In CSS pixels. */
export const SMALLEST_LETTERS = 5;
/** A side is taken when no more than this part of what is hidden in the middle is hidden there. */
const WORTH_A_SIDE = 0.7;
/** As a part of one face of usual size on its photo. Less than that is only an edge. */
const WORTH_SAYING = 0.03;
/** In heights of the box. A free place at a side is taken when the one in the middle is higher than that above it, where it would float over a small person. */
const ABOUT_AS_LOW = 1;
/** Above or below letters that reach further than usual, which make the box higher. */
const LEAST_ABOVE = 0.08 * EM;
const RADIUS = 0.24 * EM;
/** How thick the line is that stands for letters. */
const LINE = 0.25 * EM;
/** The smallest that a long line gets before its end is left out. */
const SMALLEST = 0.7;
const [INK, WHITE] = ["#1b1b1c", "#ffffff"];

/** The chosen one, or that of the title if there is one, so that they go together. */
export function captionFont(chosen: TextFont | undefined, texts: readonly CollageText[]): TextFont {
  return chosen ?? texts.find(({ titleAt }) => titleAt)?.font ?? "montserrat";
}

/** Those of the photos with these ids. */
export function captionsIn(choices: CollageChoices, ids: readonly string[]): Pick<CaptionsOfPhotos, "captions" | "captionSides" | "captionFont" | "hasOneSize" | "captionSize"> {
  const { captionLook } = choices;
  const captions = ids.map((id) => captionOnPage(choices, id));
  return {
    captions: captions.map((caption) => caption?.words), captionSides: captions.map((caption) => caption?.side),
    captionFont: captionFont(captionLook?.font, textsOf(choices)), hasOneSize: captionLook !== null, captionSize: captionLook?.size,
  };
}

/** All captions as one text, for reading the fonts they need. */
export function captionsAsText({ captions, captionFont }: Pick<CaptionsOfPhotos, "captions" | "captionFont">): readonly Pick<CollageText, "font" | "words">[] {
  const words = captions.filter(Boolean).join(" ");
  return words ? [{ font: captionFont, words: `${words}…` }] : [];
}

/**
 * Where all of a caption can be seen, the lowest place without a face, in the middle if one there is about as low, or else at a side. Or
 * where it hides least of the faces. A caption without such a place isn't there. Its font should be there, see `loadTextFonts`: until then, letters are measured as the
 * device draws them.
 *
 * Those that are in `before` stay where they are on their photos as long as all of them can be seen. Two places can be nearly as good,
 * and while something is dragged a caption would jump between them. The photos must be the same ones.
 */
export function placeCaptions(photos: CaptionsOfPhotos, before: readonly PlacedCaption[] = []): readonly PlacedCaption[] {
  const placedBefore = new Map(before.map((caption) => [caption.index, caption]));
  let photosAt: PhotosAt | undefined;
  let sizes: ReturnType<typeof sizesWanted> | undefined;
  return photos.captions.flatMap((words, i) => {
    if (!words) return [];
    const { captionStrips: strips } = photos.collage;
    if (strips?.sizes[i]) return inStrip(photos, i, words, { height: strips.heights[i]!, size: strips.sizes[i]! });
    const overCut = placeBesideCut(photos, i, words);
    if (overCut) return overCut.isHere && overCut.caption ? [overCut.caption] : [];
    photosAt ??= createLookup(photos.placements, photos.angles, photos.collage.canvas);
    sizes ??= sizesWanted(photos);
    return placeCaption(photos, i, words, sizes(i), photosAt, placedBefore.get(i)) ?? [];
  });
}

/**
 * For a photo that goes on on the next page or comes from the one before: its caption stands on the half where it begins, and on the other one when
 * there is no good place. Both pages come to the same answer, because each looks at both halves. Undefined for all other photos.
 */
export function placeBesideCut(photos: CaptionsOfPhotos, index: number, words: string): { readonly isHere: boolean; readonly caption: PlacedCaption | undefined } | undefined {
  const { collage: { canvas, sideRoom, captionStrips: _, ...collage }, placements } = photos;
  if (!sideRoom) return undefined;
  const [x, y, width, height] = placements.subarray(index * 4, index * 4 + 4) as unknown as [number, number, number, number];
  const comesOver = x < -1;
  if (!comesOver && x + width <= canvas.width + 1) return undefined;
  const onHalf = (isFirst: boolean) => {
    const tile = { x: isFirst ? canvas.width - width / 4 : width / 4, y: y + height / 2, width: width / 2, height, angle: 0 };
    const moved = isFirst === !comesOver ? 0 : isFirst ? canvas.width : -canvas.width; // The faces are where this page has them.
    const one = alone({ ...photos, collage: { ...collage, canvas } }, index, tile);
    const faces = [photos.faces[index]?.map((face) => ({ ...face, left: face.left + moved, right: face.right + moved }))];
    const caption = placeCaption({ ...one, faces }, 0, words, sizesWanted(one)(0), () => []);
    return caption && { caption: { ...caption, index }, isGood: !caption.hidesFace && !caption.isCut && !isTooSmall(caption, photos.collage) };
  };
  const [first, next] = [onHalf(true), onHalf(false)];
  const isOnNext = !first?.isGood && Boolean(next?.isGood || !first);
  return { isHere: isOnNext === comesOver, caption: (isOnNext ? next : first)?.caption };
}

/** Strips for all captions that can be seen in one, whatever `photos.collage` has. With `before`, the same photos have one as then. */
export function captionStrips(photos: CaptionsOfPhotos, before?: CaptionStrips): CaptionStrips {
  const { collage, placements, angles, captions } = photos;
  const sizes = sizesWanted(photos, true);
  const photosAt = createLookup(placements, angles, collage.canvas);
  const strips = captions.map((words, i) => {
    if (!words || before?.sizes[i] === 0) return undefined;
    const others = photosAt(tileOf(placements, angles, i)).filter((other) => other > i);
    return stripFor(photos, i, words, sizes(i)!, (strip) => canBeSeen(photos, inStrip(photos, i, words, strip), others)) ?? (before && stripFor(photos, i, words, sizes(i)!, () => true));
  });
  return {
    heights: evenInRows(photos, Float32Array.from(strips, (strip) => strip?.height ?? 0)),
    sizes: Float32Array.from(strips, (strip) => strip?.size ?? 0),
    color: stripColor(collage.background),
  };
}

function inStrip(photos: CaptionsOfPhotos, index: number, words: string, { height: strip, size }: CaptionStrip): PlacedCaption {
  const { placements, angles, captionFont, collage: { photoStyle, background } } = photos;
  const tile = tileOf(placements, angles, index);
  const lines = linesInStrip(photos, index, words, size);
  const height = linesHeight(lines, size, captionFont);
  const [right, below] = turned(0, tile.height / 2 - strip + rimsIn(photos, index)[0] + height / 2, tile.angle);
  const { frame } = visiblePhotoStyle(photoStyle);
  const color = frame ? frameMaterial(frame, stripColor(background)).color : stripColor(background);
  const ink = clearestOn({ kind: "solid", color, grain: 0 }) === WHITE_LETTERS ? WHITE : INK;
  return { x: tile.x + right, y: tile.y + below, width: Math.min(tile.width, widthOf(lines, size)), height, size, isOnPaper: true, angle: tile.angle, lines, ink, isCut: isCut(lines, words), hidesFace: false, part: undefined, index, movedTo: undefined };
}

function canBeSeen({ collage, placements, angles }: CaptionsOfPhotos, caption: PlacedCaption, others: readonly number[]): boolean {
  return isInside(caption, collage) && !others.some((other) => other > caption.index && liesOn(tileOf(placements, angles, other), caption, outlineOf(collage)));
}

function placeCaption(photos: CaptionsOfPhotos, index: number, words: string, wanted: number | undefined, photosAt: PhotosAt, before?: PlacedCaption): PlacedCaption | undefined {
  if (!wanted || !photos.captionSize) return placeLetters(photos, index, words, wanted && sizeOf(photos, index, words, wanted, false), photosAt, before)?.caption;
  let first: Letters | undefined;
  let best: Found | undefined;
  const mostHidden = sizeOfFace(photos.faces[index]) * WORTH_SAYING;
  for (const letters of lettersFor(photos, index, words, wanted, false)) {
    if (!first) {
      first = letters;
      const isAsFirst = before?.part === undefined && before?.lines.length === first.lines.length;
      const same = isAsFirst ? first : before && lettersAsBefore(photos, index, words, wanted, first.size * (before.part ?? 1) * (1 + 1e-6), before.lines.length);
      const found = same && placeLetters(photos, index, words, same, photosAt, before);
      if (before && found && found.hidden < 1) return { ...found.caption, part: before.part, hidesFace: before.hidesFace };
    }
    if (best && best.hidden <= mostHidden && isTooSmall(letters, photos.collage)) break;
    const found = placeLetters(photos, index, words, letters, photosAt);
    if (!found || (best && found.hidden > best.hidden - 1)) continue;
    best = { ...found, caption: { ...found.caption, part: letters === first ? undefined : letters.size / first.size } };
    if (best.hidden < 1) break;
  }
  return best && { ...best.caption, hidesFace: best.hidden > mostHidden };
}

/** The first letters that are no larger than `most` and have as many lines. Those after them aren't worked out, because each step of a drag asks for them. */
function lettersAsBefore(photos: CaptionsOfPhotos, index: number, words: string, wanted: number, most: number, lineCount: number): Letters | undefined {
  for (const letters of lettersFor(photos, index, words, wanted, false, most)) if (letters.lines.length === lineCount) return letters;
  return undefined;
}

/** A place for a caption, and about how much of the faces it hides there. */
interface Found {
  readonly caption: PlacedCaption;
  readonly hidden: number;
}

/** The best place with these letters. When only a font size is given, or nothing, a caption that is too long gets smaller by itself. */
function placeLetters(photos: CaptionsOfPhotos, index: number, words: string, wanted: Letters | number | undefined, photosAt: PhotosAt, before?: PlacedCaption): Found | undefined {
  const { collage, placements, angles, captionFont, captionSides, faces } = photos;
  const angle = angles?.[index] || 0;
  const tile = tileOf(placements, angles, index);
  const where = [placements.subarray(index * 4, index * 4 + 4), angle, cornerRadiusOf(collage), collage.photoStyle?.frame, outlineOf(collage), collage.canvas] as const;
  const letters = typeof wanted === "object" ? wanted : undefined;
  const size = typeof wanted === "object" ? wanted.size : wanted;
  const boxHeight = letters && letters.lines.length > 1 ? linesHeight(letters.lines, 1, captionFont) : undefined;
  const usual = size ? captionPlaceOnPhoto(0, ...where, size, boxHeight) : captionPlace(...where);
  const fit = (place: CaptionPlace): Letters => letters ?? fitted(words, captionFont, place);
  if (!usual) return undefined;
  const inPlace = (place: CaptionPlace, { lines, size }: Letters): PlacedCaption =>
    ({ ...place, width: Math.min(place.width, widthOf(lines, size)), height: Math.max((place.height * size) / place.size, lines.length > 1 ? 0 : ((lines[0]!.reach + LEAST_ABOVE) * 2 * size) / EM), angle, lines, ink: INK, size, isCut: isCut(lines, words), hidesFace: false, part: undefined, index, movedTo: undefined });
  const side = captionSides[index];
  const facesUnder = (caption: PlacedCaption) => (side || caption.isOnPaper || !faces[index] ? 0 : hiddenBy(caption, faces[index]));

  const atSpot = (place: CaptionPlace, fit: Letters, movedTo: Spot): PlacedCaption => {
    const caption = inPlace(place, fit);
    const [right, below] = turned((movedTo.toSide * (place.width - caption.width)) / 2, 0, angle);
    return { ...caption, x: caption.x + right, y: caption.y + below, movedTo };
  };
  const staysAt = before?.movedTo && captionPlaceOnPhoto(before.movedTo.up, ...where, size, boxHeight);
  if (staysAt) {
    const caption = atSpot(staysAt, fit(staysAt), before.movedTo!);
    if (canBeSeen(photos, caption, photosAt(caption))) return { caption, hidden: 0 };
  }

  const caption = inPlace(usual, fit(usual));
  const stays = before && !before.movedTo && before.isOnPaper === caption.isOnPaper;
  if ((stays || (side !== "top" && facesUnder(caption) === 0)) && canBeSeen(photos, caption, photosAt(caption))) return { caption, hidden: 0 };
  const places = captionPlacesOnPhoto(...where, size, boxHeight);
  const fitHere = fit(places[0]!);
  const others = photosAt(tile);
  const spots = places.map((place, i): readonly [CaptionPlace, number] => [place, i / Math.max(1, places.length - 1)]);
  const upwards = (side === "top" ? spots.toReversed() : spots).map(([place, up]) => (up === 0 && !usual.isOnPaper ? inPlace(place, fitHere) : atSpot(place, fitHere, { up, toSide: 0 })));
  const heightOfStep = places.length < 2 ? 0 : Math.hypot(places[1]!.x - places[0]!.x, places[1]!.y - places[0]!.y) / places[0]!.height;
  /** The first one without a face, or else the one that hides least of them, near the lower or upper edge. `columns` is how many are at each height. */
  const bestOf = (captions: readonly PlacedCaption[], columns: number) => {
    let best: { readonly caption: PlacedCaption; readonly hidden: number; readonly fromEdge: number; readonly up: number } | undefined;
    for (const [i, caption] of captions.entries()) {
      const hidden = facesUnder(caption);
      const fromEdge = Math.min(Math.floor(i / columns), Math.floor((captions.length - 1 - i) / columns));
      const isBetter = !best || hidden < best.hidden - 1 || (hidden < best.hidden + 1 && fromEdge < best.fromEdge); // Sums differ by less than a pixel for the same.
      if (!isBetter || !canBeSeen(photos, caption, others)) continue;
      best = { caption, hidden, fromEdge, up: Math.floor(i / columns) * heightOfStep };
      if (hidden < 1) break;
    }
    return best;
  };
  const inMiddle = bestOf(upwards, 1);
  if (side || !faces[index]?.length || (inMiddle && inMiddle.hidden < 1 && inMiddle.up <= ABOUT_AS_LOW)) return inMiddle;
  const beside = bestOf(spots.flatMap(([place, up]) => ([-1, 1] as const).map((toSide) => atSpot(place, fitHere, { up, toSide }))), 2);
  if (inMiddle && inMiddle.hidden < 1) return beside && beside.hidden < 1 && beside.up < inMiddle.up - ABOUT_AS_LOW ? beside : inMiddle;
  // At a side it looks chosen only where that shows clearly more of the face.
  return beside && (!inMiddle || beside.hidden < inMiddle.hidden * WORTH_A_SIDE) ? beside : inMiddle;
}

/** A frame around the collage can have round corners inside. */
function isInside({ x, y, width, height, angle }: PlacedCaption, { canvas, within }: Collage): boolean {
  const { left, right, top, bottom } = areaOf(x, y, width, height, angle);
  if (!(left >= 0 && top >= 0 && right <= canvas.width && bottom <= canvas.height)) return false;
  const fromSide = Math.min(left, canvas.width - right);
  return !within || [top, canvas.height - bottom].every((fromEnd, i) => {
    const radius = Math.min(within.corners[i]!, canvas.width / 2, canvas.height / 2);
    return fromSide >= radius || fromEnd >= radius || Math.hypot(radius - fromSide, radius - fromEnd) <= radius;
  });
}

/** Lines through a caption, along which it is measured what is under it. */
const LINES = 4;

/** About how much of the faces is under it, in square pixels. They are ovals: the corners of the area around a face are background. */
function hiddenBy({ x, y, width, height, angle }: PlacedCaption, faces: readonly Area[]): number {
  const { left, right, top, bottom } = areaOf(x, y, width, height, angle);
  let sum = 0;
  for (const face of faces) {
    if (face.right <= left || face.left >= right || face.bottom <= top || face.top >= bottom) continue;
    const [middleX, middleY] = [(face.left + face.right) / 2, (face.top + face.bottom) / 2];
    for (let i = 0; i < LINES; i++) {
      const fromMiddle = (top + ((bottom - top) * i) / (LINES - 1) - middleY) / ((face.bottom - face.top) / 2);
      const reach = Math.sqrt(Math.max(0, 1 - fromMiddle ** 2)) * ((face.right - face.left) / 2);
      sum += (Math.max(0, Math.min(right, middleX + reach) - Math.max(left, middleX - reach)) * (bottom - top)) / LINES;
    }
  }
  return sum;
}

/** A face of usual size, as `hiddenBy` measures it. */
const sizeOfFace = (faces: readonly Area[] = []) => (faces.reduce((sum, { left, right, top, bottom }) => sum + (right - left) * (bottom - top), 0) / Math.max(1, faces.length)) * (Math.PI / 4);

/** Where a caption goes along with its photo in a drag, whatever else is there. */
export function captionInDrag(photos: CaptionsOfPhotos, start: PlacedCaption, tile: PlacedTile): PlacedCaption | undefined {
  const { placements, angles, collage: { captionStrips } } = photos;
  if (!start.movedTo && start.part === undefined) {
    const [words, one] = [photos.captions[start.index]!, alone(photos, start.index, tile)];
    const strips = captionStrips && stripsInDrag(photos, start.index, tile);
    if (strips?.sizes[start.index]) return inStrip(one, 0, words, { height: strips.heights[start.index]!, size: strips.sizes[start.index]! });
    return placeCaption(one, 0, words, sizeInDrag(photos, start.index, tile), () => []);
  }
  const before = tileOf(placements, angles, start.index);
  const [across, down] = turned(start.x - before.x, start.y - before.y, -before.angle);
  const [x, y] = turned((across / before.width) * tile.width, (down / before.height) * tile.height, tile.angle);
  const scale = Math.min(tile.width / before.width, tile.height / before.height);
  return { ...start, x: tile.x + x, y: tile.y + y, width: start.width * scale, height: start.height * scale, size: start.size * scale, angle: tile.angle };
}

const isCut = (lines: readonly CaptionLine[], words: string) => lines.at(-1)!.words.endsWith("…") && !words.endsWith("…");

/** Whether letters are too small to read in the picture, whatever is done with it. */
export const isTooSmall = ({ size }: Pick<PlacedCaption, "size">, collage: Pick<Collage, "canvas" | "within">): boolean => size < sideOf(collage) * HARD_TO_READ * (1 - 1e-6);

/** Corners of a photo in canvas pixels. Round ones have many. */
export function cornersOf({ x, y, width, height, angle }: PlacedTile, outline: Outline): readonly (readonly [number, number])[] {
  const corners = outline === "hexagon" ? hexagonCorners : outline === "rectangle" ? [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const
    : Array.from({ length: 32 }, (_, i) => [Math.cos((i * Math.PI) / 16), Math.sin((i * Math.PI) / 16)] as const);
  return corners.map(([across, down]) => {
    const [right, below] = turned((across * width) / 2, (down * height) / 2, angle);
    return [x + right, y + below];
  });
}

function tileOf(placements: Placements, angles: Float32Array | undefined, index: number): PlacedTile {
  const [x, y, width, height] = [placements[index * 4]!, placements[index * 4 + 1]!, placements[index * 4 + 2]!, placements[index * 4 + 3]!];
  return { x: x + width / 2, y: y + height / 2, width, height, angle: angles?.[index] || 0 };
}

type PhotosAt = (box: PlacedTile) => readonly number[];

/** Tells which photos may be at a caption, without going through all of them for each. The canvas has about as many cells as photos. */
function createLookup(placements: Placements, angles: Float32Array | undefined, canvas: CanvasSize): PhotosAt {
  const count = placements.length / 4;
  const cell = Math.sqrt((canvas.width * canvas.height) / count);
  const [columns, rows] = [Math.ceil(canvas.width / cell), Math.ceil(canvas.height / cell)];
  const cells = Array.from({ length: columns * rows }, (): number[] => []);
  const cellsAt = ({ x, y, width, height, angle }: PlacedTile): number[][] => {
    const [cos, sin] = turned(1, 0, angle).map(Math.abs) as [number, number];
    const [reachX, reachY] = [(cos * width + sin * height) / 2, (sin * width + cos * height) / 2];
    const inside = (at: number, most: number) => Math.min(most - 1, Math.max(0, Math.floor(at / cell)));
    const found = [];
    for (let row = inside(y - reachY, rows); row <= inside(y + reachY, rows); row++) {
      for (let column = inside(x - reachX, columns); column <= inside(x + reachX, columns); column++) found.push(cells[row * columns + column]!);
    }
    return found;
  };
  for (let i = 0; i < count; i++) for (const photos of cellsAt(tileOf(placements, angles, i))) photos.push(i);
  return (box) => [...new Set(cellsAt(box).flat())].sort((a, b) => a - b);
}

/** Points along the upper and lower side of a caption that are looked at when photos have slanted or round sides. */
const LOOKED_AT = 9;

function liesOn(tile: PlacedTile, box: PlacedTile, outline: Outline): boolean {
  // Most are far away.
  if (Math.hypot(tile.x - box.x, tile.y - box.y) * 2 > Math.hypot(tile.width, tile.height) + Math.hypot(box.width, box.height)) return false;
  if (!tilesOverlap(box, tile, "rectangle", 0)) return false;
  if (outline === "rectangle") return true;
  const hasCornerInside = outline === "hexagon" && cornersOf(tile, outline).some(([x, y]) => {
    const [across, down] = turned(x - box.x, y - box.y, -box.angle);
    return Math.abs(across) < box.width / 2 && Math.abs(down) < box.height / 2;
  });
  return hasCornerInside || Array.from({ length: LOOKED_AT * 2 }, (_, i) => {
    const [across, down] = [((i % LOOKED_AT) / (LOOKED_AT - 1) - 0.5) * box.width, (i < LOOKED_AT ? -0.5 : 0.5) * box.height];
    const [x, y] = turned(across, down, box.angle);
    return turned(box.x + x - tile.x, box.y + y - tile.y, -tile.angle);
  }).some(([x, y]) => isInOutline(x, y, tile.width, tile.height, outline));
}

function turned(x: number, y: number, degrees: number): [number, number] {
  const [cos, sin] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
  return [x * cos - y * sin, x * sin + y * cos];
}

/** A line that is too long gets smaller first, and then its end is left out. */
function fitted(words: string, font: TextFont, place: CaptionPlace): Letters {
  const line = lineOf(words, font);
  const share = (place.width * EM) / place.size / (line.width + PADDING * 2);
  if (share >= SMALLEST) return { lines: [line], size: place.size * Math.min(1, share) };
  const size = place.size * SMALLEST;
  return { lines: [shortened(words, font, (place.width * EM) / size - PADDING * 2)], size };
}

/**
 * Draws them over the photos. Letters smaller than `least` pixels of the context can't be read, so then a line as long as
 * they are stands for them. A saved picture has no `least`.
 */
export function drawCaptions(context: Context, captions: readonly PlacedCaption[], font: TextFont, view: View, least = 0): void {
  const inSight = captions.filter((caption) => isInSight(caption, context.canvas, view));
  if (inSight.length === 0) return;
  context.save();
  prepareLetters(context, { font });
  drawAll(context, inSight, font, view, least);
  context.restore();
}

/** Draws one straight, in the middle of a context of its own. */
export function drawCaptionAlone(context: Context, caption: PlacedCaption, font: TextFont, scale: number, least: number): void {
  prepareLetters(context, { font });
  drawAll(context, [{ ...caption, x: 0, y: 0, angle: 0 }], font, { scale, offsetX: context.canvas.width / 2, offsetY: context.canvas.height / 2 }, least);
}

/** One after the other in the same look, which is much faster than each on its own. */
function drawAll(context: Context, captions: readonly PlacedCaption[], font: TextFont, view: View, least: number): void {
  context.fillStyle = WHITE;
  context.beginPath();
  for (const caption of captions) {
    if (caption.isOnPaper) continue;
    moveTo(context, caption, caption.size / EM, view);
    const [width, height] = [(caption.width * EM) / caption.size, (caption.height * EM) / caption.size];
    context.roundRect(-width / 2, -height / 2, width, height, RADIUS);
  }
  context.fill();
  const lineHeight = fontShapes[font].lineHeight * EM;
  const middleOf = ({ lines }: PlacedCaption, i: number) => (i - (lines.length - 1) / 2) * lineHeight;
  // White ones are only on strips.
  for (const ink of [INK, WHITE]) {
    const inInk = captions.filter((caption) => caption.ink === ink);
    context.fillStyle = ink;
    context.beginPath();
    for (const caption of inInk) {
      if (caption.size * view.scale >= least) continue;
      moveTo(context, caption, caption.size / EM, view);
      caption.lines.forEach(({ width }, i) => context.rect(-width / 2, middleOf(caption, i) - LINE / 2, width, LINE));
    }
    context.fill();
    for (const caption of inInk) {
      if (caption.size * view.scale < least) continue;
      moveTo(context, caption, caption.size / EM, view);
      caption.lines.forEach(({ words, width, rightToLeft }, i) => {
        context.direction = rightToLeft ? "rtl" : "ltr";
        context.fillText(words, -width / 2, middleOf(caption, i) + fontShapes[font].baseline * EM);
      });
    }
  }
}

/** Around the middle of something turned. */
function moveTo(context: Context, { x, y, angle }: Pick<PlacedTile, "x" | "y" | "angle">, scale: number, view: View): void {
  const all = scale * view.scale;
  const [cos, sin] = turned(all, 0, angle);
  context.setTransform(cos, sin, -sin, cos, x * view.scale + view.offsetX, y * view.scale + view.offsetY);
}

function isInSight({ x, y, width, height }: PlacedCaption, area: CanvasSize, { scale, offsetX, offsetY }: View): boolean {
  const reach = (Math.hypot(width, height) / 2) * scale;
  const [middleX, middleY] = [x * scale + offsetX, y * scale + offsetY];
  return middleX + reach > 0 && middleX - reach < area.width && middleY + reach > 0 && middleY - reach < area.height;
}
