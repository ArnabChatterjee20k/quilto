import { breakLines, widthsNeeded } from "@quilto/engine";
import type { TextFont, TextLine } from "@quilto/engine";
import { prepareLetters } from "./text-drawing.ts";
import { fontShapes, loadedFileCount } from "./text-fonts.ts";

/** At the font size `EM`. */
export interface CaptionLine extends TextLine {
  /** How far its letters reach up or down from its middle. */
  readonly reach: number;
}

/** Lines are measured at this font size, as in `text-drawing.ts`. */
export const EM = 100;
/** Beside the letters, on each side. */
export const PADDING = 0.45 * EM;

/** With what is free beside them. */
export const widthOf = (lines: readonly TextLine[], size: number) => ((Math.max(...lines.map(({ width }) => width)) + PADDING * 2) * size) / EM;

/** Measured for one font. The other files of a font can come later. */
let measured: { readonly font: TextFont; readonly fileCount: number; readonly lines: Map<string, CaptionLine>; readonly halves: Map<string, readonly CaptionLine[]>; readonly ends: Map<string, readonly number[]>; readonly widest: Map<string, number> } | undefined;
let measuring: OffscreenCanvasRenderingContext2D | undefined;
const characters = new Intl.Segmenter("und", { granularity: "grapheme" });
/** Then the ones that nobody uses any more go. */
const MOST_LINES = 5000;

/** No file arrives before the running task ends, and counting them for each of many captions takes long. */
let fileCountNow: number | undefined;

function measuredFor(font: TextFont) {
  if (fileCountNow === undefined) queueMicrotask(() => (fileCountNow = undefined));
  const fileCount = (fileCountNow ??= loadedFileCount());
  if (measured?.font !== font || measured.fileCount !== fileCount || measured.lines.size > MOST_LINES) measured = { font, fileCount, lines: new Map(), halves: new Map(), ends: new Map(), widest: new Map() };
  return measured;
}

/** All in one line. */
export function lineOf(words: string, font: TextFont): CaptionLine {
  const { lines } = measuredFor(font);
  let line = lines.get(words);
  if (!line) {
    const context = measuringContext(font);
    const baseline = fontShapes[font].baseline * EM;
    const { actualBoundingBoxAscent: up, actualBoundingBoxDescent: down } = context.measureText(words);
    line = { ...breakLines(words, Infinity, (part) => context.measureText(part).width)[0]!, reach: Math.max(up - baseline, down + baseline) };
    lines.set(words, line);
  }
  return line;
}

/** A line that is narrower would break it. */
export function widestWord(words: string, font: TextFont): number {
  const { widest } = measuredFor(font);
  let width = widest.get(words);
  if (width === undefined) widest.set(words, (width = widthsNeeded(words, (part) => measuringContext(font).measureText(part).width).word));
  return width;
}

/** In two lines that are about as long, or in one when there is no place to break it. */
export function halvesOf(words: string, font: TextFont): readonly CaptionLine[] {
  const { halves } = measuredFor(font);
  let lines = halves.get(words);
  if (!lines) {
    const measure = (part: string) => measuringContext(font).measureText(part).width;
    const whole = lineOf(words, font);
    const room = whole.width * 0.999;
    lines = widestWord(words, font) > room ? [whole] : breakLines(words, room, measure).map((line) => ({ ...line, reach: lineOf(line.words, font).reach }));
    halves.set(words, lines);
  }
  return lines;
}

/** The first part of a line that is wider than `room`, with a sign that there is more. */
export function shortened(words: string, font: TextFont, room: number): CaptionLine {
  const { ends: known } = measuredFor(font);
  let ends = known.get(words);
  if (!ends) known.set(words, (ends = Array.from(characters.segment(words), ({ index }) => index)));
  const upTo = (end: number) => lineOf(`${words.slice(0, end).trimEnd()}…`, font);
  let [fits, tooMany] = [0, ends.length];
  while (tooMany - fits > 1) {
    const kept = (fits + tooMany) >> 1;
    if (upTo(ends[kept]!).width <= room) fits = kept;
    else tooMany = kept;
  }
  return upTo(ends[fits]!);
}

/** As much of the words as fits in two lines of this width, with a sign that there is more. */
export function shortenedInTwo(words: string, font: TextFont, room: number): readonly CaptionLine[] {
  const [first] = breakLines(words, room, (part) => measuringContext(font).measureText(part).width);
  const rest = words.slice(words.indexOf(first!.words) + first!.words.length).trim();
  return [{ ...first!, reach: lineOf(first!.words, font).reach }, shortened(rest, font, room)];
}

function measuringContext(font: TextFont): OffscreenCanvasRenderingContext2D {
  const context = (measuring ??= new OffscreenCanvas(1, 1).getContext("2d")!);
  prepareLetters(context, { font });
  return context;
}
