import { clamp, usualAngle } from "./arrangement.ts";
import type { Color } from "./background.ts";

/** The fonts that come with the app, in the order they are offered. */
export const textFonts = [
  "montserrat", "oswald", "fraunces", "cormorant-garamond", "shantell-sans", "caveat", "pacifico", "courier-prime",
] as const;

export type TextFont = (typeof textFonts)[number];

export type TextAlign = "left" | "center" | "right";

/** What keeps a text readable on a busy photo. */
export type TextBacking =
  | { readonly kind: "none" }
  /** A soft shadow all around the letters. */
  | { readonly kind: "shadow"; readonly color: Color }
  /** A line around the letters. Its color is opaque, because letters can overlap. */
  | { readonly kind: "outline"; readonly color: Color }
  /** A rounded box behind the lines, as wide as each of them. */
  | { readonly kind: "box"; readonly color: Color };

/**
 * A text on top of the photos. Sizes are shares of the canvas's width, like the other lengths a person chooses,
 * so its lines break at the same words on every canvas and in every saved size.
 */
export interface CollageText {
  /** Never reused, so undo can bring a text back. */
  readonly id: string;
  /** Lines the person ended are separated by "\n". Longer lines are broken to fit the width. */
  readonly words: string;
  /** The middle of the text's frame, as shares of the canvas's width and height. */
  readonly x: number;
  readonly y: number;
  /** The width of the frame. Its height follows from the lines. */
  readonly width: number;
  /** The font size. */
  readonly size: number;
  /** Clockwise degrees, from -180 up to 180. */
  readonly angle: number;
  readonly font: TextFont;
  /** Opaque, because letters can overlap. */
  readonly color: Color;
  readonly align: TextAlign;
  readonly backing: TextBacking;
}

/** What `parseTexts` accepts, and what `changeText` keeps a text within. */
export const textLimits = {
  /** Texts on one collage. */
  texts: 50,
  /** Characters in one text, counted as JavaScript does. */
  length: 500,
  idLength: 256,
  minSize: 0.01,
  maxSize: 0.5,
  minWidth: 0.05,
  maxWidth: 1.5,
} as const;

/** Words as they can be drawn and kept: without control characters or halves of characters, and not too long. */
export function usableWords(words: string): string {
  const clean = words
    .replace(/\r\n?|[\u0085\u2028\u2029]/g, "\n")
    .replace(/\t/g, " ")
    .replace(/[^\P{Cc}\n]/gu, "");
  return withinLength(clean).replace(/\p{Surrogate}/gu, "\ufffd");
}

/** Ends before the character that no longer fits, so no emoji is cut in two. */
function withinLength(words: string): string {
  const { length } = textLimits;
  if (words.length <= length) return words;
  // Reads a little further, to see where a character that crosses the limit starts.
  const characters = [...new Intl.Segmenter("und", { granularity: "grapheme" }).segment(words.slice(0, length + 64))];
  return words.slice(0, characters.findLast(({ index }) => index <= length)!.index || length);
}

/** Puts a text on top of the others. With as many as fit already there, nothing changes. */
export function addText(texts: readonly CollageText[], text: CollageText): readonly CollageText[] {
  return texts.length < textLimits.texts ? [...texts, withinLimits(text)] : texts;
}

/** Changes one text and keeps it within the limits. What is not a number stays as it was. */
export function changeText(
  texts: readonly CollageText[], textId: string, changes: Partial<Omit<CollageText, "id">>,
): readonly CollageText[] {
  const index = texts.findIndex(({ id }) => id === textId);
  const text = texts[index];
  if (!text) return texts;
  const usable = Object.fromEntries(Object.entries(changes).filter(([, value]) => value !== undefined && !Number.isNaN(value)));
  return texts.with(index, withinLimits({ ...text, ...usable }));
}

function withinLimits(text: CollageText): CollageText {
  return {
    ...text,
    words: usableWords(text.words),
    x: clamp(text.x, 0, 1),
    y: clamp(text.y, 0, 1),
    width: clamp(text.width, textLimits.minWidth, textLimits.maxWidth),
    size: clamp(text.size, textLimits.minSize, textLimits.maxSize),
    angle: Number.isFinite(text.angle) ? usualAngle(text.angle) : 0,
  };
}
