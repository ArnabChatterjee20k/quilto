import { breakLines, textLimits, widthsNeeded } from "@quilto/engine";
import type { CanvasSize, CollageText, TextLine, View } from "@quilto/engine";
import { isCutOff } from "./text-dragging.ts";
import { cssFont, fontShapes, loadedFileCount, scriptLettersFor } from "./text-fonts.ts";
import type { WordsInFont } from "./text-fonts.ts";

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Where a text goes, in canvas pixels before it is turned around its center. */
export interface TextFrame {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** Clockwise degrees. */
  readonly angle: number;
}

/** Texts are measured and drawn at this text size and then scaled, so no zoom or saved size can move a letter. */
const EM = 100;
/** Between the frame and the letters, for every backing, so that another backing breaks no line elsewhere. */
const PADDING_X = 0.34 * EM;
const PADDING_Y = 0.14 * EM;
const BOX_RADIUS = 0.24 * EM;
const OUTLINE_WIDTH = 0.12 * EM;
/** Of a shadow's color when it is new. */
export const SHADOW_OPACITY = 0.8;
/** Two shadows: one close to the letters that keeps their edges clear, and a wide one that calms the photo. */
const SHADOW_BLURS = [0.4 * EM, 0.14 * EM];
const SHADOW_DOWN = 0.02 * EM;
/** A hard shadow: how far it falls to the right and down, and the line around the letters and it. */
const HARD_SHADOW_FALL = 0.065 * EM;
const HARD_SHADOW_LINE = 0.07 * EM;
/** How far the wide one can be seen. */
const SHADOW_REACH = 0.7 * EM;
const ROOM_STEP = EM / 200;
/** For one shadow, 2 MB. A long text gets a coarser one. */
const MOST_SHADOW_PIXELS = 500_000;
/** Kept lines and shadows: one for each text there can be, and some for the shapes that a drag has just left. */
const MOST_KEPT = textLimits.texts + 10;

/** What decides how letters look. */
type Letters = Pick<WordsInFont, "font" | "ownLetters">;
/** A line that is written from right to left can be in another order than its letters, so it isn't drawn in parts. */
const scriptsIn = (letters: Letters, words: string) => (RIGHT_TO_LEFT.test(words) ? undefined : scriptLettersFor(letters));
/** Instead of `measureText`, for a context after `prepareLetters`. */
export const measureLetters = (context: Context, letters: Letters, words: string) => scriptsIn(letters, words)?.measureInParts(context, words, letters.font) ?? context.measureText(words);
/** Instead of `fillText` and `strokeText`. */
export function writeLetters(context: Context, how: "fillText" | "strokeText", letters: Letters, words: string, x: number, y: number): void {
  const scripts = scriptsIn(letters, words);
  if (scripts) scripts.writeInParts(context, how, words, x, y, letters.font);
  else context[how](words, x, y);
}

/** A sign with colors of its own. Without the mark U+FE0F, a sign like the plain heart is drawn as a letter. */
const EMOJI = /(?:\p{Emoji_Presentation}|\p{Extended_Pictographic}(?=[\p{Emoji_Modifier}\ufe0f\u200d])|[\d#*]\ufe0f?\u20e3)[\p{Emoji_Modifier}\ufe0f]*(?:\u200d\p{Extended_Pictographic}[\p{Emoji_Modifier}\ufe0f]*)*/u;
/** Emoji next to each other, or letters without any. */
const WORDS = new RegExp(`(?:${EMOJI.source})+|(?:(?!${EMOJI.source})\\S)+`, "gu");
const RIGHT_TO_LEFT = /[\p{Script=Hebrew}\p{Script=Arabic}]/u;

/** Neither depends on a text's place or turn, or on the view. */
const keptLines = new Map<string, readonly TextLine[]>();
const keptShadows = new Map<string, OffscreenCanvas>();

let measuring: OffscreenCanvasRenderingContext2D | undefined;
/** Only made when there is a text. */
const toMeasure = () => (measuring ??= new OffscreenCanvas(1, 1).getContext("2d")!);

export function textFrame(text: CollageText, canvas: CanvasSize): TextFrame {
  return frameOf(text, canvas, linesOf(text).length);
}

/** Where a word's letters are. Emoji are a word of their own, because they have their own colors. */
export interface WordFrame extends TextFrame {
  readonly hasEmoji: boolean;
}

/** The frames of all words, with the letters' outline. Some reach out of the text's frame, and most of that can be empty. */
export function wordFrames(text: CollageText, canvas: CanvasSize): readonly WordFrame[] {
  const lines = linesOf(text);
  const frame = frameOf(text, canvas, lines.length);
  const scale = (text.size * canvas.width) / EM;
  const context = toMeasure();
  prepareLetters(context, text);
  const { leftOf, baselineOf } = placesOfLines(text, frame.width / scale, frame.height / scale);
  const outline = text.backing.kind === "outline" ? (OUTLINE_WIDTH + fontShapes[text.font].bolder * EM) / 2 : 0;
  const turn = (text.angle * Math.PI) / 180;
  return lines.flatMap((line, i) => {
    context.direction = line.rightToLeft ? "rtl" : "ltr";
    // Words that are written from right to left can be in another order than their letters, so such a line counts as one.
    const parts = [...line.words.matchAll(WORDS)].map(({ 0: word, index }) => ({ word, index }));
    const words = RIGHT_TO_LEFT.test(line.words) ? [{ word: line.words, index: 0, parts }] : parts.map((part) => ({ ...part, parts: [part] }));
    return words.map(({ word, index, parts }) => {
      // Emoji have no outline.
      const heights = parts.map(({ word }) => ({ ...reachOf(measureLetters(context, text, word)), beside: EMOJI.test(word) ? 0 : outline }));
      const beside = Math.max(...heights.map(({ beside }) => beside));
      const letters = measureLetters(context, text, word);
      // Up to its end, so that it is as close to the one before as when it is drawn.
      const start = leftOf(line) + measureLetters(context, text, line.words.slice(0, index + word.length)).width - letters.width;
      const [left, right] = [start - letters.actualBoundingBoxLeft - beside, start + letters.actualBoundingBoxRight + beside];
      const [top, bottom] = [baselineOf(i) - Math.max(...heights.map(({ up, beside }) => up + beside)), baselineOf(i) + Math.max(...heights.map(({ down, beside }) => down + beside))];
      const [x, y] = [((left + right) / 2) * scale, ((top + bottom) / 2) * scale];
      return {
        x: frame.x + x * Math.cos(turn) - y * Math.sin(turn), y: frame.y + x * Math.sin(turn) + y * Math.cos(turn),
        width: (right - left) * scale, height: (bottom - top) * scale, angle: text.angle, hasEmoji: EMOJI.test(word),
      };
    });
  });
}

const reachOf = ({ actualBoundingBoxAscent: up, actualBoundingBoxDescent: down }: Pick<TextMetrics, "actualBoundingBoxAscent" | "actualBoundingBoxDescent">) => ({ up, down });

/** Pixels on each side of the picture that `isWordCutOff` looks at. */
const LOOKED_AT = 512;
let looking: OffscreenCanvasRenderingContext2D | undefined;

/** Whether some of a word's letters is outside of the canvas, by more than anyone sees. `word` is one of the text's `wordFrames`. Around turned letters, much of it is empty. */
export function isWordCutOff(text: CollageText, word: TextFrame, canvas: CanvasSize): boolean {
  if (!isCutOff(word, canvas)) return false;
  const context = (looking ??= new OffscreenCanvas(LOOKED_AT, LOOKED_AT).getContext("2d", { willReadFrequently: true })!);
  const scale = (LOOKED_AT - 2) / Math.hypot(word.width, word.height);
  const view = { scale, offsetX: LOOKED_AT / 2 - word.x * scale, offsetY: LOOKED_AT / 2 - word.y * scale };
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.clearRect(0, 0, LOOKED_AT, LOOKED_AT);
  context.setTransform(scale, 0, 0, scale, view.offsetX, view.offsetY);
  const { backing } = text;
  drawText(context, { ...text, color: [0, 0, 0, 1], backing: backing.kind === "outline" ? { ...backing, color: [0, 0, 0, 1] } : { kind: "none" } }, canvas, view);
  const { data } = context.getImageData(0, 0, LOOKED_AT, LOOKED_AT);
  const unseen = canvas.width / 1000;
  const isOutside = (at: number, length: number) => at < -unseen || at > length + unseen;
  for (let i = 0; i < LOOKED_AT * LOOKED_AT; i++) {
    if (data[i * 4 + 3]! < 128) continue;
    const [x, y] = [((i % LOOKED_AT) + 0.5 - view.offsetX) / scale, (Math.floor(i / LOOKED_AT) + 0.5 - view.offsetY) / scale];
    if (isOutside(x, canvas.width) || isOutside(y, canvas.height)) return true;
  }
  return false;
}

/** Where lines go in a frame of this size, from its middle. */
function placesOfLines({ align, font }: CollageText, width: number, height: number) {
  const { lineHeight, baseline } = fontShapes[font];
  const middleOf = (i: number) => (i + 0.5) * lineHeight * EM + PADDING_Y - height / 2;
  return {
    middleOf,
    baselineOf: (i: number) => middleOf(i) + baseline * EM,
    leftOf: ({ width: lineWidth }: TextLine) => (align === "center" ? -lineWidth / 2 : align === "left" ? PADDING_X - width / 2 : width / 2 - PADDING_X - lineWidth),
  };
}

/** How a text fills its frame. Widths are shares of the canvas's width, with the space beside the letters. */
export interface TextFit {
  readonly lineCount: number;
  /** A line ends where the person didn't end it. */
  readonly isBroken: boolean;
  /** Its widest line. */
  readonly width: number;
  /** What it needs to break no word, and to break no line. */
  readonly widthForWords: number;
  readonly widthForLines: number;
}

export function textFit(text: CollageText): TextFit {
  const lines = linesOf(text);
  const context = toMeasure();
  prepareLetters(context, text);
  const needed = widthsNeeded(text.words, (words) => measureLetters(context, text, words).width);
  const share = (width: number) => ((width + PADDING_X * 2 + ROOM_STEP) * text.size) / EM; // `roomOf` can round it down.
  return {
    lineCount: lines.length, isBroken: lines.length > text.words.split("\n").length,
    width: share(Math.max(...lines.map(({ width }) => width))), widthForWords: share(needed.word), widthForLines: share(needed.paragraph),
  };
}

/**
 * Draws texts over everything else, the first one at the bottom. `view` maps canvas pixels to the context's own pixels.
 * The screen and the saved picture both use this. The fonts have to be loaded before, see `loadTextFonts`.
 */
export function drawTexts(context: Context, texts: readonly CollageText[], canvas: CanvasSize, view: View): void {
  context.save();
  context.setTransform(view.scale, 0, 0, view.scale, view.offsetX, view.offsetY);
  context.beginPath();
  context.rect(0, 0, canvas.width, canvas.height);
  context.clip();
  for (const text of texts) drawText(context, text, canvas, view);
  context.restore();
}

function drawText(context: Context, text: CollageText, canvas: CanvasSize, view: View): void {
  const lines = linesOf(text);
  const frame = frameOf(text, canvas, lines.length);
  if (!isInside(context, frame, view)) return;
  const { lineHeight, bolder } = fontShapes[text.font];
  const scale = (text.size * canvas.width) / EM;
  const [width, height] = [frame.width / scale, frame.height / scale];
  context.save();
  context.translate(frame.x, frame.y);
  context.rotate((text.angle * Math.PI) / 180);
  context.scale(scale, scale);
  prepareLetters(context, text);

  const { middleOf, baselineOf, leftOf } = placesOfLines(text, width, height);
  const eachLine = (context: Context, draw: (words: string, x: number, y: number) => void) =>
    lines.forEach((line, i) => {
      context.direction = line.rightToLeft ? "rtl" : "ltr";
      draw(line.words, leftOf(line), baselineOf(i));
    });

  const { backing } = text;
  if (backing.kind === "box") {
    context.fillStyle = cssColor(backing.color);
    context.beginPath();
    addBoxes(context, lines.map((line, i) => ({
      left: leftOf(line) - PADDING_X, right: leftOf(line) + line.width + PADDING_X,
      top: middleOf(i) - (lineHeight * EM) / 2 - PADDING_Y, bottom: middleOf(i) + (lineHeight * EM) / 2 + PADDING_Y, isEmpty: line.width === 0,
    })), backing.isSquare ? 0 : BOX_RADIUS);
    context.fill();
  } else if (backing.kind === "outline") {
    context.lineJoin = "round";
    context.strokeStyle = cssColor(backing.color);
    context.lineWidth = OUTLINE_WIDTH + bolder * EM;
    eachLine(context, (words, x, y) => writeLetters(context, "strokeText", text, words, x, y));
    if (bolder > 0) {
      context.strokeStyle = cssColor(text.color);
      context.lineWidth = bolder * EM;
      eachLine(context, (words, x, y) => writeLetters(context, "strokeText", text, words, x, y));
    }
  } else if (backing.kind === "shadow" && backing.isHard) {
    context.lineJoin = "round";
    context.strokeStyle = cssColor([backing.color[0], backing.color[1], backing.color[2], 1]);
    context.lineWidth = HARD_SHADOW_LINE + bolder * EM;
    for (let part = 0; part <= 4; part++) eachLine(context, (words, x, y) => writeLetters(context, "strokeText", text, words, x + (HARD_SHADOW_FALL * part) / 4, y + (HARD_SHADOW_FALL * part) / 4));
  } else if (backing.kind === "shadow") {
    const area = {
      left: Math.min(...lines.map(leftOf)) - SHADOW_REACH, right: Math.max(...lines.map((line) => leftOf(line) + line.width)) + SHADOW_REACH,
      top: -height / 2 - SHADOW_REACH, bottom: height / 2 + SHADOW_REACH,
    };
    const shadow = kept(keptShadows, `${shapeOf(text)} ${text.align} ${backing.color}`, () => shadowOf(text, cssColor(backing.color), area, eachLine));
    context.save();
    context.imageSmoothingQuality = "high";
    context.rotate((-text.angle * Math.PI) / 180); // It falls straight down, however the text is turned.
    context.translate(0, SHADOW_DOWN);
    context.rotate((text.angle * Math.PI) / 180);
    context.drawImage(shadow, area.left, area.top, area.right - area.left, area.bottom - area.top);
    context.restore();
  }
  context.fillStyle = cssColor(text.color);
  // All shadows and outlines are below all letters, also those of the line above.
  eachLine(context, (words, x, y) => writeLetters(context, "fillText", text, words, x, y));
  context.restore();
}

/**
 * The shadow alone, always drawn at the same small size and then enlarged. A shadow is soft, so nothing is lost, and
 * browsers can't blur widely enough for a large picture. It also saves blurring again in every frame.
 */
function shadowOf(
  text: CollageText, color: string, { left, right, top, bottom }: { left: number; right: number; top: number; bottom: number },
  eachLine: (context: Context, draw: (words: string, x: number, y: number) => void) => void,
): OffscreenCanvas {
  const scale = Math.min(1, Math.sqrt(MOST_SHADOW_PIXELS / ((right - left) * (bottom - top))), 8000 / (right - left), 8000 / (bottom - top));
  const canvas = new OffscreenCanvas(Math.ceil((right - left) * scale), Math.ceil((bottom - top) * scale));
  const context = canvas.getContext("2d", { willReadFrequently: true })!; // So it looks the same on every graphics card.
  context.scale(canvas.width / (right - left), canvas.height / (bottom - top));
  prepareLetters(context, text);
  context.shadowColor = color;
  // The letters themselves are drawn beside the canvas. Shadows don't follow the context's scale.
  const aside = right - left;
  context.shadowOffsetX = canvas.width;
  for (const blur of SHADOW_BLURS) {
    context.shadowBlur = blur * scale;
    eachLine(context, (words, x, y) => writeLetters(context, "fillText", text, words, x - left - aside, y - top));
  }
  return canvas;
}

function linesOf(text: CollageText): readonly TextLine[] {
  return kept(keptLines, shapeOf(text), () => {
    const context = toMeasure();
    prepareLetters(context, text);
    return breakLines(text.words, roomOf(text), (words) => measureLetters(context, text, words).width);
  });
}

/** Rounded, so that making a text and its frame larger together keeps its lines and shadow. */
const roomOf = ({ width, size }: CollageText) => Math.round(((width / size) * EM - PADDING_X * 2) / ROOM_STEP) * ROOM_STEP;

/** Everything that decides where its letters are. Loaded fonts change it too. */
const shapeOf = (text: CollageText) => JSON.stringify([text.words, text.font, text.ownLetters, roomOf(text), loadedFileCount()]);

export function kept<T>(all: Map<string, T>, key: string, make: () => T, most = MOST_KEPT): T {
  const known = all.get(key);
  if (known) {
    all.delete(key); // Moves to the end, so what is still used isn't the oldest.
    all.set(key, known);
    return known;
  }
  if (all.size >= most) all.delete(all.keys().next().value!);
  const made = make();
  all.set(key, made);
  return made;
}

function frameOf({ x, y, width, size, angle, font }: CollageText, canvas: CanvasSize, lineCount: number): TextFrame {
  const height = ((lineCount * fontShapes[font].lineHeight * EM + PADDING_Y * 2) * size * canvas.width) / EM;
  return { x: x * canvas.width, y: y * canvas.height, width: width * canvas.width, height, angle };
}

export function prepareLetters(context: Context, { font }: Pick<CollageText, "font">): void {
  context.font = cssFont(font);
  context.textAlign = "left";
  context.textBaseline = "alphabetic";
  context.textRendering = "geometricPrecision"; // Widths don't depend on the size.
  // Chinese and Japanese share characters that they write differently. A worker doesn't know the page's language.
  if ("lang" in context) context.lang = navigator.language;
}

/** False when none of the text can be on the context's canvas, which is often so for one band of a large picture. */
function isInside(context: Context, { x, y, width, height }: TextFrame, view: View): boolean {
  // Letters and shadows can reach out of the frame.
  const reach = (Math.hypot(width, height) / 2 + height) * view.scale;
  const [middleX, middleY] = [x * view.scale + view.offsetX, y * view.scale + view.offsetY];
  return middleX + reach > 0 && middleX - reach < context.canvas.width && middleY + reach > 0 && middleY - reach < context.canvas.height;
}

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
  readonly isEmpty: boolean;
}

/** Joins the boxes of lines that touch into one shape with round corners. An empty line has no box. */
function addBoxes(context: Context, boxes: readonly Box[], radius: number): void {
  let group: Box[] = [];
  for (const box of [...boxes, undefined]) {
    if (box && !box.isEmpty) group.push({ ...box });
    else if (group.length > 0) {
      addShape(context, group, radius);
      group = [];
    }
  }
}

function addShape(context: Context, boxes: Box[], radius: number): void {
  for (let i = 1; i < boxes.length; i++) boxes[i]!.top = boxes[i - 1]!.bottom -= PADDING_Y;
  evenOut(boxes, "left", Math.min);
  evenOut(boxes, "right", Math.max);
  // Down the right side and up the left one.
  const corners = [
    ...boxes.flatMap(({ right, top, bottom }) => [[right, top], [right, bottom]] as const),
    ...boxes.toReversed().flatMap(({ left, top, bottom }) => [[left, bottom], [left, top]] as const),
  ].filter(([x, y], i, all) => {
    const [before, after] = [all.at(i - 1)!, all[(i + 1) % all.length]!];
    return !(before[0] === x && after[0] === x) && !(before[0] === x && before[1] === y);
  });
  const last = corners.at(-1)!;
  context.moveTo((last[0] + corners[0]![0]) / 2, (last[1] + corners[0]![1]) / 2);
  corners.forEach(([x, y], i) => {
    const [before, after] = [corners.at(i - 1)!, corners[(i + 1) % corners.length]!];
    const shortest = Math.min(Math.hypot(before[0] - x, before[1] - y), Math.hypot(after[0] - x, after[1] - y));
    context.arcTo(x, y, after[0], after[1], Math.min(radius, shortest / 2));
  });
  context.closePath();
}

/** Where a side would step by less than its two round corners need, the shorter line gets as wide as the longer one. */
function evenOut(boxes: Box[], side: "left" | "right", wider: (a: number, b: number) => number): void {
  for (let hasChanged = true; hasChanged; ) {
    hasChanged = false;
    for (let i = 1; i < boxes.length; i++) {
      const [above, below] = [boxes[i - 1]!, boxes[i]!];
      if (above[side] === below[side] || Math.abs(above[side] - below[side]) >= BOX_RADIUS * 2) continue;
      above[side] = below[side] = wider(above[side], below[side]);
      hasChanged = true;
    }
  }
}

function cssColor([red, green, blue, alpha]: CollageText["color"]): string {
  return `rgb(${red * 255} ${green * 255} ${blue * 255} / ${alpha})`;
}
