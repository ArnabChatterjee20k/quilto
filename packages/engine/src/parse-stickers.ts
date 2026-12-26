import { usualAngle } from "./arrangement.ts";
import { color, fields, id, InvalidValue, number, oneOf } from "./checked-values.ts";
import { moreDrawingOf } from "./more-drawing.ts";
import { isStickerDrawing, stickerLimits as limits, usableStickerWords } from "./sticker.ts";
import type { CollageSticker, StickerWords } from "./sticker.ts";
import { captionLimits, keptFont, textFonts } from "./text.ts";

export interface ParsedStickers {
  readonly stickers: readonly CollageSticker[];
  /** What was wrong with each sticker that was left out: plain sentences that never repeat the input. */
  readonly problems: readonly string[];
}

/**
 * Checks an unknown value, such as a saved collage's stickers, and copies only the known fields out of it. Never throws.
 * A sticker that is damaged is left out, so it doesn't take the others with it.
 */
export function parseStickers(value: unknown): ParsedStickers {
  const stickers: CollageSticker[] = [];
  const problems: string[] = [];
  const attempt = (read: () => void) => {
    try {
      read();
    } catch (error) {
      // Anything else comes from the value itself, such as a getter that throws.
      problems.push(error instanceof InvalidValue ? error.message : "A sticker could not be read.");
    }
  };
  attempt(() => {
    if (!Array.isArray(value)) throw new InvalidValue("The stickers must be a list.");
    const { length } = value;
    const ids = new Set<string>();
    for (let i = 0; i < Math.min(length, limits.stickers); i++) {
      attempt(() => {
        const read = sticker(value[i], `stickers[${i}]`);
        if (ids.has(read.id)) throw new InvalidValue(`stickers[${i}].id is used by another sticker.`);
        ids.add(read.id);
        stickers.push(read);
      });
    }
    if (length > limits.stickers) problems.push(`Only the first ${limits.stickers} stickers can be kept.`);
  });
  return { stickers, problems };
}

function sticker(value: unknown, name: string): CollageSticker {
  const from = fields(value, name);
  const { drawing } = from;
  const svg = drawing === "more" && typeof from.svg === "string" && moreDrawingOf(from.svg) ? from.svg : undefined;
  if (drawing === "more" ? svg === undefined : !isStickerDrawing(drawing)) throw new InvalidValue(`${name}.drawing is not one that there is.`);
  const [red, green, blue, alpha] = color(from.color, `${name}.color`);
  if (alpha !== 1) throw new InvalidValue(`${name}.color must be opaque.`);
  const words = from.words === undefined ? undefined : usableStickerWords(drawing as CollageSticker["drawing"], wordsOf(from.words, `${name}.words`));
  return {
    id: id(from.id, `${name}.id`, limits.idLength),
    drawing: drawing as CollageSticker["drawing"],
    ...(svg !== undefined && { svg }),
    x: number(from.x, `${name}.x`, 0, 1),
    y: number(from.y, `${name}.y`, 0, 1),
    size: number(from.size, `${name}.size`, limits.minSize, limits.maxSize),
    angle: usualAngle(number(from.angle, `${name}.angle`, -360, 360)),
    color: [red, green, blue, 1],
    ...(from.isMirrored === true && { isMirrored: true }),
    ...(from.hasEdge === true && { hasEdge: true }),
    ...(from.findsPlace === true && { findsPlace: true }),
    ...(words && { words }),
  };
}

function wordsOf(value: unknown, name: string): StickerWords {
  const from = fields(value, name);
  const { text } = from;
  if (typeof text !== "string" || text.length > captionLimits.length) throw new InvalidValue(`${name}.text must be text of at most ${captionLimits.length} characters.`);
  return { text, font: oneOf(keptFont(from), `${name}.font`, textFonts) };
}
