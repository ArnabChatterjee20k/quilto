import { clamp, usualAngle } from "./arrangement.ts";
import type { Color } from "./background.ts";
import type { TitleRoom } from "./collage.ts";
import { isSame } from "./edit-history.ts";

/** The fonts that come with the app, in the order they are offered. */
export const textFonts = [
  "montserrat", "oswald", "fraunces", "cormorant-garamond", "shantell-sans", "caveat", "pacifico", "courier-prime",
  "dancing-script", "kalam", "anton", "bebas-neue", "abril-fatface", "righteous",
] as const;

export type TextFont = (typeof textFonts)[number];

/** Fonts that older versions don't know, and what they show instead: they would leave out the whole text. */
const fontsBefore: Partial<Record<TextFont, TextFont>> = {
  "dancing-script": "caveat", kalam: "shantell-sans", anton: "oswald", "bebas-neue": "oswald", "abril-fatface": "fraunces", righteous: "montserrat",
};

/** A font as it is kept, for `keptFont`. */
export function fontForOlder<Font>(font: Font): { readonly font: Font | TextFont; readonly laterFont?: Font } {
  const before = fontsBefore[font as TextFont];
  return before ? { font: before, laterFont: font } : { font };
}

/** What was kept with `fontForOlder`. Of a font from a newer version, it is the one that this version shows instead. */
export const keptFont = ({ font, laterFont }: { readonly [Name in "font" | "laterFont"]?: unknown }): TextFont | undefined =>
  textFonts.find((one) => one === laterFont) ?? textFonts.find((one) => one === font);

export type TextAlign = "left" | "center" | "right";

/** What keeps a text readable on a busy photo. */
export type TextBacking =
  | { readonly kind: "none" }
  /** A soft shadow all around the letters. With `isHard`, a second copy of them below on the right, with a line around both. */
  | { readonly kind: "shadow"; readonly color: Color; readonly isHard?: true }
  /** A line around the letters. Its color is opaque, because letters can overlap. */
  | { readonly kind: "outline"; readonly color: Color }
  /** A box behind the lines, as wide as each of them. Its corners are round, or square with `isSquare`. */
  | { readonly kind: "box"; readonly color: Color; readonly isSquare?: true };

/**
 * A text on top of the photos. Sizes are shares of the canvas's width, like the other lengths a person chooses,
 * so its lines break at the same words on every canvas and in every saved size.
 */
/** What a text was like in the first of several sizes of the collage. */
export interface FirstPlace extends Pick<CollageText, "x" | "y" | "size" | "width"> {
  readonly canvas: { readonly width: number; readonly height: number };
}

/** What the app has done to a text, because this size of the collage has no room for all. In another size it is taken back. */
export interface MadeSmaller {
  /** Of the size that the person gave it. 1 for one that only made room for the others. */
  readonly part: number;
  /** Missing once a person has moved it. */
  readonly first?: FirstPlace;
  /** Since then, it has got other words or letters, so it can need more room. */
  readonly isChanged?: true;
  /** Where it was in the list, when smaller ones came in front. */
  readonly order?: number;
}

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
  /** It is in the strip at this edge, which no photo is under, below the ones there that come before it in the list. Its place follows from the strip. */
  readonly titleAt?: TitleRoom["side"];
  /** Its color is chosen to be readable on the background. False once the person chose its colors. Nobody knows about texts from before that was written down. */
  readonly followsBackground?: boolean;
  /** While it follows the background, a shadow comes and goes with it as well. Titles from before this was possible keep their look, and an older Quilto still follows without it. */
  readonly withShadow?: true;
  /** Somebody chose what is behind it, or that nothing is, so that stays wherever it goes. Its color was not chosen: with nothing or a shadow behind it, `followsBackground` says that another one is shown where nobody could read its own. Unset, false there stands for a chosen color. */
  readonly hasUsualColor?: true;
  /** In a strip of a story it stays off the parts that apps cover with their buttons. Titles from before this was possible keep their place. */
  readonly clearOfApps?: true;
  readonly madeSmaller?: MadeSmaller;
  /** Its Hindi and Bengali letters go with its font. Texts from before this was possible keep the device's letters until their words or font change. */
  readonly ownLetters?: true;
}

/** Whether words have Hindi or Bengali letters, which none of `textFonts` has itself. */
export const hasScripts = (words: string): boolean => /[\u0900-\u0963\u0966-\u09ff]/.test(words);

/** What `parseTexts` accepts, and what `addText` and `changeText` keep a text within. */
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

/** A photo's caption is one line. */
export const captionLimits = { length: 80 } as const;

/** Words as they can be drawn and kept: without control characters or halves of characters, and not too long. */
export function usableWords(words: string): string {
  return wordsWithin(words, textLimits.length);
}

/** Not only spaces and characters that nobody sees, like a zero-width space. */
const SOMETHING_TO_READ = /[^\s\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}]/u;

/** The same for a caption, in one line. Empty when there is nothing to read. */
export function usableCaption(words: string): string {
  const usable = wordsWithin(words.trim().replace(/\s+/g, " "), captionLimits.length).trim();
  return SOMETHING_TO_READ.test(usable) ? usable : "";
}

function wordsWithin(words: string, length: number): string {
  const clean = words
    .replace(/\r\n?|[\u0085\u2028\u2029]/g, "\n")
    .replace(/\t/g, " ")
    .replace(/[^\P{Cc}\n]/gu, "");
  return withinLength(clean, length).replace(/\p{Surrogate}/gu, "\ufffd");
}

/** Ends before the character that no longer fits, so no emoji is cut in two. */
function withinLength(words: string, length: number): string {
  if (words.length <= length) return words;
  // Reads a little further, to see where a character that crosses the limit starts.
  const characters = [...new Intl.Segmenter("und", { granularity: "grapheme" }).segment(words.slice(0, length + 64))];
  return words.slice(0, characters.findLast(({ index }) => index <= length)!.index || length);
}

/** Used for a number of a new text that isn't one. */
const startingPlace = { x: 0.5, y: 0.5, width: 0.8, size: 0.08, angle: 0 };

/**
 * Puts a text on top of the others, kept within the limits. Nothing changes when there are as many as fit already, or
 * when its id is used or can't be kept.
 */
export function addText(texts: readonly CollageText[], text: CollageText): readonly CollageText[] {
  const isFull = texts.length >= textLimits.texts;
  const hasUsableId = text.id.length > 0 && text.id.length <= textLimits.idLength && !texts.some(({ id }) => id === text.id);
  return isFull || !hasUsableId ? texts : [...texts, withOwnLetters(withinLimits(text, { ...text, ...startingPlace }))];
}

/** Changes one text and keeps it within the limits. What is not a number stays as it was, and `undefined` takes away what a text can be without. Gives the same list when nothing changes. */
export function changeText(
  texts: readonly CollageText[], textId: string, changes: Partial<Omit<CollageText, "id">>,
): readonly CollageText[] {
  const index = texts.findIndex(({ id }) => id === textId);
  const text = texts[index];
  if (!text) return texts;
  const asked = Object.fromEntries(Object.entries(changes).filter(([, value]) => value !== undefined));
  const { titleAt, followsBackground, withShadow, hasUsualColor, clearOfApps, madeSmaller, ownLetters, ...always } = text;
  const kept = {
    ...always, ...(titleAt && !("titleAt" in changes) && { titleAt }), ...(followsBackground !== undefined && !("followsBackground" in changes) && { followsBackground, ...(withShadow && { withShadow }), ...(hasUsualColor && { hasUsualColor }) }),
    ...(clearOfApps && !("clearOfApps" in changes) && { clearOfApps }), ...(madeSmaller && !("madeSmaller" in changes) && { madeSmaller }), ...(ownLetters && !("ownLetters" in changes) && { ownLetters }),
  };
  let changed = withinLimits({ ...kept, ...asked, id: textId }, text);
  if (madeSmaller?.first && !("madeSmaller" in changes)) {
    const { first, ...others } = madeSmaller;
    const isMoved = changed.x !== text.x || changed.y !== text.y;
    const isChanged = changed.words !== text.words || changed.font !== text.font || changed.angle !== text.angle || changed.backing.kind !== text.backing.kind;
    changed = { ...changed, madeSmaller: { ...others, ...(!isMoved && { first, ...(isChanged && { isChanged }) }) } };
  }
  if (!("ownLetters" in changes) && (changed.words !== text.words || changed.font !== text.font)) changed = withOwnLetters(changed);
  return isSame(text, changed) ? texts : texts.with(index, changed);
}

/** For a text with other words or another font. `changeText` does it by itself, unless `ownLetters` is among the changes. */
export function withOwnLetters({ ownLetters: _, ...text }: CollageText): CollageText {
  return hasScripts(text.words) ? { ...text, ownLetters: true } : text;
}

/** `before` has what to keep where a number isn't one. */
function withinLimits(text: CollageText, before: CollageText): CollageText {
  const number = (key: "x" | "y" | "width" | "size", min: number, max: number) =>
    clamp(Number.isNaN(text[key]) ? before[key] : text[key], min, max);
  const { backing } = text;
  return {
    ...text,
    words: usableWords(text.words),
    x: number("x", 0, 1),
    y: number("y", 0, 1),
    width: number("width", textLimits.minWidth, textLimits.maxWidth),
    size: number("size", textLimits.minSize, textLimits.maxSize),
    angle: usualAngle(Number.isFinite(text.angle) ? text.angle : before.angle),
    color: usableColor(text.color, true),
    backing: backing.kind === "none" ? backing : { ...backing, color: usableColor(backing.color, backing.kind === "outline") },
  };
}

/** A part that isn't a number counts as 0. */
function usableColor([red, green, blue, alpha]: Color, isOpaque: boolean): Color {
  return [clamp(red || 0, 0, 1), clamp(green || 0, 0, 1), clamp(blue || 0, 0, 1), isOpaque ? 1 : clamp(alpha || 0, 0, 1)];
}
