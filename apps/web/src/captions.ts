import { breakLines, captionPlace, cornerRadiusOf, hexagonCorners, higherCaptionPlaces, isInOutline, outlineOf, tilesOverlap } from "@quilto/engine";
import type { CanvasSize, CaptionPlace, Collage, CollageText, Outline, PlacedTile, Placements, TextFont, TextLine, View } from "@quilto/engine";
import { areaOf } from "./text-place.ts";
import type { Area } from "./text-place.ts";
import { prepareLetters } from "./text-drawing.ts";
import { fontShapes, loadedFileCount } from "./text-fonts.ts";

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** One line for each photo in one look, and the photos as they are placed. */
export interface CaptionsOfPhotos {
  readonly collage: Collage;
  readonly placements: Placements;
  readonly angles: Float32Array | undefined;
  /** By the place in `placements`. Undefined for a photo without one. */
  readonly captions: readonly (string | undefined)[];
  readonly captionFont: TextFont;
  /** The faces that can be seen in each photo with a caption, in canvas pixels. */
  readonly faces: readonly (readonly Area[] | undefined)[];
}

/** A caption in its photo, in canvas pixels, turned around its middle. */
export interface PlacedCaption extends CaptionPlace {
  readonly angle: number;
  readonly line: TextLine;
  /** The font size after making a long line fit. */
  readonly size: number;
  /** The index of its photo. */
  readonly index: number;
  /** Out of the way of other photos. */
  readonly isMovedUp: boolean;
  /** The indexes of the photos that lie on it, the lowest first. Only when they leave no place where all of it can be seen. */
  readonly coveredBy: readonly number[];
}

/** Smaller letters can't be read on a screen. In CSS pixels. */
export const SMALLEST_LETTERS = 5;
/** Lines are measured at this font size, as in `text-drawing.ts`. */
const EM = 100;
/** Beside the letters, on each side. */
const PADDING = 0.45 * EM;
const RADIUS = 0.24 * EM;
/** How thick the line is that stands for letters. */
const LINE = 0.25 * EM;
/** The smallest that a long line gets before its end is left out. */
const SMALLEST = 0.7;
const [INK, WHITE] = ["#1b1b1c", "#ffffff"];

/** Measured for one font. The other files of a font can come later. */
let measured: { readonly font: TextFont; readonly fileCount: number; readonly lines: Map<string, TextLine> } | undefined;
let measuring: OffscreenCanvasRenderingContext2D | undefined;
const characters = new Intl.Segmenter("und", { granularity: "grapheme" });

/** The font of the title if there is one, so that they go together. */
export function captionFont(texts: readonly CollageText[]): TextFont {
  return texts.find(({ titleAt }) => titleAt)?.font ?? "montserrat";
}

/** All captions as one text, for reading the fonts they need. */
export function captionsAsText({ captions, captionFont }: Pick<CaptionsOfPhotos, "captions" | "captionFont">): readonly Pick<CollageText, "font" | "words">[] {
  const words = captions.filter(Boolean).join(" ");
  return words ? [{ font: captionFont, words: `${words}…` }] : [];
}

/** Without anything to draw it is empty. Its font should be there, see `loadTextFonts`: until then, letters are measured as the device draws them. */
export function placeCaptions(photos: CaptionsOfPhotos): readonly PlacedCaption[] {
  let photosAt: PhotosAt | undefined;
  return photos.captions.flatMap((words, i) => {
    if (!words) return [];
    photosAt ??= createLookup(photos.placements, photos.angles, photos.collage.canvas);
    return placeCaption(photos, i, words, photosAt) ?? [];
  });
}

function placeCaption({ collage, placements, angles, captionFont, faces }: CaptionsOfPhotos, index: number, words: string, photosAt: PhotosAt): PlacedCaption | undefined {
  const angle = angles?.[index] || 0;
  const outline = outlineOf(collage);
  const tile = placements.subarray(index * 4, index * 4 + 4);
  const where = [tile, angle, cornerRadiusOf(collage), collage.photoStyle?.frame, outline, collage.canvas] as const;
  const usual = captionPlace(...where);
  if (!usual) return undefined;
  const inPlace = (place: CaptionPlace, { line, size }: Fitted): PlacedCaption =>
    ({ ...place, width: Math.min(place.width, widthOf(line, size)), height: (place.height * size) / place.size, angle, line, size, index, isMovedUp: false, coveredBy: [] });
  const caption = inPlace(usual, fitted(words, captionFont, usual));
  const coveredBy = photosAt(caption).filter((other) => other > index && liesOn(tileOf(placements, angles, other), caption, outline));
  if (coveredBy.length === 0) return caption;

  const higher = higherCaptionPlaces(...where);
  if (higher.length === 0) return { ...caption, coveredBy };
  const fit = fitted(words, captionFont, higher[0]!);
  const others = photosAt(tileOf(placements, angles, index)).filter((other) => other > index).map((other) => tileOf(placements, angles, other));
  let onFace: PlacedCaption | undefined;
  for (const place of higher) {
    const moved = { ...inPlace(place, fit), isMovedUp: true };
    if (widthOf(fit.line, fit.size) > place.width * 1.001 || others.some((other) => liesOn(other, moved, outline))) continue;
    const { left, right, top, bottom } = areaOf(moved.x, moved.y, moved.width, moved.height, angle);
    if (!faces[index]?.some((face) => face.left < right && face.right > left && face.top < bottom && face.bottom > top)) return moved;
    onFace ??= moved;
  }
  return onFace ?? { ...caption, coveredBy };
}

/** Where a caption goes along with its photo in a drag, whatever else is there. */
export function captionInDrag(photos: CaptionsOfPhotos, start: PlacedCaption, tile: PlacedTile): PlacedCaption | undefined {
  const { placements, angles, captions } = photos;
  if (!start.isMovedUp) {
    const alone = { ...photos, placements: Float32Array.of(tile.x - tile.width / 2, tile.y - tile.height / 2, tile.width, tile.height), angles: Float32Array.of(tile.angle) };
    return placeCaption(alone, 0, captions[start.index]!, () => []);
  }
  const before = tileOf(placements, angles, start.index);
  const [across, down] = turned(start.x - before.x, start.y - before.y, -before.angle);
  const [x, y] = turned((across / before.width) * tile.width, (down / before.height) * tile.height, tile.angle);
  const scale = Math.min(tile.width / before.width, tile.height / before.height);
  return { ...start, x: tile.x + x, y: tile.y + y, width: start.width * scale, height: start.height * scale, size: start.size * scale, angle: tile.angle };
}

/** Corners of a photo in canvas pixels. Round ones have many. */
export function cornersOf({ x, y, width, height, angle }: PlacedTile, outline: Outline): readonly (readonly [number, number])[] {
  const corners = outline === "hexagon" ? hexagonCorners : outline === "rectangle" ? [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const
    : Array.from({ length: 32 }, (_, i) => [Math.cos((i * Math.PI) / 16), Math.sin((i * Math.PI) / 16)] as const);
  return corners.map(([across, down]) => {
    const [right, below] = turned((across * width) / 2, (down * height) / 2, angle);
    return [x + right, y + below];
  });
}

const widthOf = (line: TextLine, size: number) => ((line.width + PADDING * 2) * size) / EM;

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
  return Array.from({ length: LOOKED_AT * 2 }, (_, i) => {
    const [across, down] = [((i % LOOKED_AT) / (LOOKED_AT - 1) - 0.5) * box.width, (i < LOOKED_AT ? -0.5 : 0.5) * box.height];
    const [x, y] = turned(across, down, box.angle);
    return turned(box.x + x - tile.x, box.y + y - tile.y, -tile.angle);
  }).some(([x, y]) => isInOutline(x, y, tile.width, tile.height, outline));
}

function turned(x: number, y: number, degrees: number): [number, number] {
  const [cos, sin] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
  return [x * cos - y * sin, x * sin + y * cos];
}

interface Fitted {
  readonly line: TextLine;
  readonly size: number;
}

/** A line that is too long gets smaller first, and then its end is left out. */
function fitted(words: string, font: TextFont, place: CaptionPlace): Fitted {
  const line = lineOf(words, font);
  const share = (place.width * EM) / place.size / (line.width + PADDING * 2);
  if (share >= SMALLEST) return { line, size: place.size * Math.min(1, share) };
  const size = place.size * SMALLEST;
  const room = (place.width * EM) / size - PADDING * 2;
  const ends = Array.from(characters.segment(words), ({ index }) => index);
  let [fits, tooMany] = [0, ends.length];
  while (tooMany - fits > 1) {
    const kept = (fits + tooMany) >> 1;
    if (lineOf(shortened(words, ends[kept]!), font).width <= room) fits = kept;
    else tooMany = kept;
  }
  return { line: lineOf(shortened(words, ends[fits]!), font), size };
}

const shortened = (words: string, end: number) => `${words.slice(0, end).trimEnd()}…`;

function lineOf(words: string, font: TextFont): TextLine {
  const fileCount = loadedFileCount();
  if (measured?.font !== font || measured.fileCount !== fileCount || measured.lines.size > MOST_LINES) measured = { font, fileCount, lines: new Map() };
  let line = measured.lines.get(words);
  if (!line) {
    const context = (measuring ??= new OffscreenCanvas(1, 1).getContext("2d")!);
    prepareLetters(context, { font });
    measured.lines.set(words, (line = breakLines(words, Infinity, (part) => context.measureText(part).width)[0]!));
  }
  return line;
}

/** Then the ones that nobody uses any more go. */
const MOST_LINES = 5000;

/**
 * Draws captions on a context that has nothing else on it. `view` maps canvas pixels to the context's own pixels.
 * Letters smaller than `least` of those can't be read, so then a line as long as they are stands for them.
 */
export function drawCaptions(context: Context, captions: readonly PlacedCaption[], photos: PhotosWithCaptions, view: View, least = 0): void {
  const { collage, placements, angles, captionFont: font } = photos;
  const inSight = captions.filter((caption) => isInSight(caption, context.canvas, view));
  if (inSight.length === 0) return;
  context.save();
  context.setTransform(view.scale, 0, 0, view.scale, view.offsetX, view.offsetY);
  context.beginPath();
  context.rect(0, 0, collage.canvas.width, collage.canvas.height);
  context.clip();
  prepareLetters(context, { font });
  // From the lowest photo to the highest, each takes away the captions that it lies on before it gets its own.
  const covered = new Map(inSight.filter(({ coveredBy }) => coveredBy.length > 0).map((caption) => [caption.index, caption]));
  const covering = new Set(Array.from(covered.values(), ({ coveredBy }) => coveredBy).flat());
  const [outline, radius] = [outlineOf(collage), cornerRadiusOf(collage)];
  for (const index of [...new Set([...covered.keys(), ...covering])].sort((a, b) => a - b)) {
    if (covering.has(index)) {
      const tile = tileOf(placements, angles, index);
      context.globalCompositeOperation = "destination-out";
      context.beginPath();
      moveTo(context, tile, 1, view);
      addShape(context, tile, radius, outline);
      context.fill();
      context.globalCompositeOperation = "source-over";
    }
    const caption = covered.get(index);
    if (caption) drawAll(context, [caption], font, view, least);
  }
  drawAll(context, inSight.filter(({ coveredBy }) => coveredBy.length === 0), font, view, least);
  context.restore();
}

/** Draws them over a picture, at the size of its file. `least` is as for `drawCaptions`, and a saved picture has none. */
export function drawCaptionsOver(context: Context, captions: readonly PlacedCaption[], photos: PhotosWithCaptions, view: View, least = 0): void {
  drawCaptions(context, captions.filter(({ coveredBy }) => coveredBy.length === 0), photos, view, least);
  for (const caption of captions) {
    if (caption.coveredBy.length === 0 || !isInSight(caption, context.canvas, view)) continue;
    const reach = Math.ceil((Math.hypot(caption.width, caption.height) / 2) * view.scale) + 1;
    const [left, top] = [Math.floor(caption.x * view.scale + view.offsetX) - reach, Math.floor(caption.y * view.scale + view.offsetY) - reach];
    const own = new OffscreenCanvas(reach * 2, reach * 2).getContext("2d", { willReadFrequently: true })!;
    drawCaptions(own, [caption], photos, { ...view, offsetX: view.offsetX - left, offsetY: view.offsetY - top }, least);
    context.drawImage(own.canvas, left, top);
  }
}

type PhotosWithCaptions = Omit<CaptionsOfPhotos, "captions">;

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
  context.fillStyle = INK;
  context.beginPath();
  for (const caption of captions) {
    if (caption.size * view.scale >= least) continue;
    moveTo(context, caption, caption.size / EM, view);
    context.rect(-caption.line.width / 2, -LINE / 2, caption.line.width, LINE);
  }
  context.fill();
  for (const caption of captions) {
    if (caption.size * view.scale < least) continue;
    const { words, width, rightToLeft } = caption.line;
    moveTo(context, caption, caption.size / EM, view);
    context.direction = rightToLeft ? "rtl" : "ltr";
    context.fillText(words, -width / 2, fontShapes[font].baseline * EM);
  }
}

/** Around the middle of something turned. */
function moveTo(context: Context, { x, y, angle }: Pick<PlacedTile, "x" | "y" | "angle">, scale: number, view: View): void {
  const all = scale * view.scale;
  const [cos, sin] = turned(all, 0, angle);
  context.setTransform(cos, sin, -sin, cos, x * view.scale + view.offsetX, y * view.scale + view.offsetY);
}

function addShape(context: Context, { width, height }: PlacedTile, cornerRadius: number, outline: Outline): void {
  if (outline !== "hexagon") return context.roundRect(-width / 2, -height / 2, width, height, Math.min(cornerRadius, width / 2, height / 2));
  hexagonCorners.forEach(([x, y], i) => context[i === 0 ? "moveTo" : "lineTo"]((x * width) / 2, (y * height) / 2));
  context.closePath();
}

function isInSight({ x, y, width, height }: PlacedCaption, area: CanvasSize, { scale, offsetX, offsetY }: View): boolean {
  const reach = (Math.hypot(width, height) / 2) * scale;
  const [middleX, middleY] = [x * scale + offsetX, y * scale + offsetY];
  return middleX + reach > 0 && middleX - reach < area.width && middleY + reach > 0 && middleY - reach < area.height;
}
