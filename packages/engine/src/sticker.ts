import { clamp, usualAngle } from "./arrangement.ts";
import type { Color } from "./background.ts";
import { isSame } from "./edit-history.ts";
import { oklabFromSrgb, srgbFromOklab } from "./oklab.ts";
import { stickerDrawings } from "./sticker-drawing.ts";
import type { StickerDrawingId, StickerPart } from "./sticker-drawing.ts";
import { hasScripts, textLimits, usableCaption } from "./text.ts";
import type { TextFont } from "./text.ts";

/** A drawing on top of the photos and below the texts. */
export interface CollageSticker {
  /** Never reused, so undo can bring a sticker back. */
  readonly id: string;
  readonly drawing: StickerDrawingId;
  /** The middle, as shares of the canvas's width and height. */
  readonly x: number;
  readonly y: number;
  /** The longer side of the drawing, as a share of the canvas's width. */
  readonly size: number;
  /** Clockwise degrees, from -180 up to 180. */
  readonly angle: number;
  /** Opaque. Its other tones are made from it, see `stickerTones`. */
  readonly color: Color;
  /** With left and right swapped, before it is turned. */
  readonly isMirrored?: true;
  /** With a white edge, as if it were cut out of paper. It keeps the drawing readable on a busy photo. */
  readonly hasEdge?: true;
  /** Quilto chose where it is, and chooses again when the photos move. Not any more once the person has moved it. */
  readonly findsPlace?: true;
  /** It came with a preset, and goes with the next one. Quilto keeps it beside the photos until the person changes it. */
  readonly fromPreset?: true;
  /** One line of words that stand on it, for a drawing with room for them. Never mirrored. */
  readonly words?: StickerWords;
}

export interface StickerWords {
  /** Never empty, and as long as a caption at most. */
  readonly text: string;
  readonly font: TextFont;
  /** As in a text: only when Hindi or Bengali letters go with the font. */
  readonly ownLetters?: true;
}

export const stickerLimits = {
  /** Stickers on one collage. */
  stickers: 100,
  idLength: textLimits.idLength,
  minSize: 0.02,
  maxSize: 1.5,
} as const;

export function isStickerDrawing(value: unknown): value is StickerDrawingId {
  return typeof value === "string" && Object.hasOwn(stickerDrawings, value);
}

/** The width and height of a sticker, as shares of the canvas's width. */
export function stickerSides({ drawing, size }: Pick<CollageSticker, "drawing" | "size">): readonly [width: number, height: number] {
  const [, , width, height] = stickerDrawings[drawing].box;
  const scale = size / Math.max(width, height);
  return [width * scale, height * scale];
}

/** Used for a number of a new sticker that isn't one. */
const startingPlace = { x: 0.5, y: 0.5, size: 0.2, angle: 0 };

/** Puts a sticker on top of the others, kept within the limits. Nothing changes when there are as many as fit already, or when its id is used or can't be kept. */
export function addSticker(stickers: readonly CollageSticker[], sticker: CollageSticker): readonly CollageSticker[] {
  const isFull = stickers.length >= stickerLimits.stickers;
  const hasUsableId = sticker.id.length > 0 && sticker.id.length <= stickerLimits.idLength && !stickers.some(({ id }) => id === sticker.id);
  return isFull || !hasUsableId ? stickers : [...stickers, withOwnLetters(withinLimits(sticker, startingPlace))];
}

/** Changes one sticker and keeps it within the limits. What is not a number stays as it was, and `undefined` takes away what a sticker can be without. Gives the same list when nothing changes. */
export function changeSticker(stickers: readonly CollageSticker[], stickerId: string, changes: Partial<Omit<CollageSticker, "id">>): readonly CollageSticker[] {
  const index = stickers.findIndex(({ id }) => id === stickerId);
  const sticker = stickers[index];
  if (!sticker) return stickers;
  let changed = withinLimits({ ...sticker, ...changes, id: stickerId }, sticker);
  if (changed.words?.text !== sticker.words?.text || changed.words?.font !== sticker.words?.font) changed = withOwnLetters(changed);
  else if (changed.words) changed = { ...changed, words: sticker.words! };
  return isSame(sticker, changed) ? stickers : stickers.with(index, changed);
}

const withOwnLetters = (sticker: CollageSticker): CollageSticker => (sticker.words && hasScripts(sticker.words.text) ? { ...sticker, words: { ...sticker.words, ownLetters: true } } : sticker);

/** Undefined when nothing can be read, or when the drawing has no room for words. */
export function usableStickerWords(drawing: StickerDrawingId, words: StickerWords | undefined): StickerWords | undefined {
  const text = stickerDrawings[drawing].room && words ? usableCaption(words.text) : "";
  return text ? { text, font: words!.font, ...(words!.ownLetters && hasScripts(text) && { ownLetters: true }) } : undefined;
}

/** `before` has what to keep where a number isn't one. */
function withinLimits(sticker: CollageSticker, before: Pick<CollageSticker, "x" | "y" | "size" | "angle">): CollageSticker {
  const number = (key: "x" | "y" | "size", min: number, max: number) => clamp(Number.isNaN(sticker[key]) ? before[key] : sticker[key], min, max);
  const [red, green, blue] = sticker.color.map((part) => clamp(part || 0, 0, 1)) as [number, number, number, number];
  const words = usableStickerWords(sticker.drawing, sticker.words);
  return {
    id: sticker.id,
    drawing: sticker.drawing,
    x: number("x", 0, 1),
    y: number("y", 0, 1),
    size: number("size", stickerLimits.minSize, stickerLimits.maxSize),
    angle: usualAngle(Number.isFinite(sticker.angle) ? sticker.angle : before.angle),
    color: [red, green, blue, 1],
    ...(sticker.isMirrored && { isMirrored: true }),
    ...(sticker.hasEdge && { hasEdge: true }),
    ...(sticker.findsPlace && { findsPlace: true }),
    ...(sticker.fromPreset && { fromPreset: true }),
    ...(words && { words }),
  };
}

/** The chosen color with a shade and a tint of it, which can be told apart from it and from each other whatever it is. */
export function stickerTones([red, green, blue]: Color): Readonly<Record<StickerPart["tone"], Color>> {
  const [lightness, a, b] = oklabFromSrgb(red, green, blue);
  const tone = (l: number, chroma: number): Color => [...srgbFromOklab([l, a * chroma, b * chroma]), 1];
  const isNearlyBlack = lightness < 0.43;
  const isNearlyWhite = lightness > 0.86;
  return {
    color: [red, green, blue, 1],
    dark: isNearlyBlack ? tone(Math.max(lightness + 0.2, 0.34), 1) : tone(lightness * 0.72, 1.05),
    light: isNearlyWhite ? tone(lightness - 0.1, 1) : tone(lightness + (1 - lightness) * 0.7, 0.5),
    black: [0, 0, 0, 1],
    white: [1, 1, 1, 1],
  };
}
