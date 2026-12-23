import type { Color } from "./background.ts";
import { color, fields, id, InvalidValue, list, number, oneOf } from "./checked-values.ts";
import { textFonts, textLimits as limits, usableWords } from "./text.ts";
import type { CollageText, TextBacking } from "./text.ts";
import { usualAngle } from "./arrangement.ts";

export type ParsedTexts =
  | { readonly ok: true; readonly texts: readonly CollageText[] }
  /** error is a plain sentence that never repeats the input. */
  | { readonly ok: false; readonly error: string };

/** Checks an unknown value, such as a saved collage's texts, and copies only the known fields out of it. Never throws. */
export function parseTexts(value: unknown): ParsedTexts {
  try {
    const texts = list(value, "texts", 0, limits.texts, text);
    if (new Set(texts.map((text) => text.id)).size < texts.length) throw new InvalidValue("Every text must have an id of its own.");
    return { ok: true, texts };
  } catch (error) {
    // Anything else comes from the value itself, such as a getter that throws.
    return { ok: false, error: error instanceof InvalidValue ? error.message : "The texts could not be read." };
  }
}

function text(value: unknown, name: string): CollageText {
  const from = fields(value, name);
  const words = from.words;
  if (typeof words !== "string" || words.length > limits.length) {
    throw new InvalidValue(`${name}.words must be text of at most ${limits.length} characters.`);
  }
  return {
    id: id(from.id, `${name}.id`, limits.idLength),
    words: usableWords(words),
    x: number(from.x, `${name}.x`, 0, 1),
    y: number(from.y, `${name}.y`, 0, 1),
    width: number(from.width, `${name}.width`, limits.minWidth, limits.maxWidth),
    size: number(from.size, `${name}.size`, limits.minSize, limits.maxSize),
    angle: usualAngle(number(from.angle, `${name}.angle`, -360, 360)),
    font: oneOf(from.font, `${name}.font`, textFonts),
    color: opaqueColor(from.color, `${name}.color`),
    align: oneOf(from.align, `${name}.align`, ["left", "center", "right"]),
    backing: backing(from.backing, `${name}.backing`),
  };
}

function backing(value: unknown, name: string): TextBacking {
  const from = fields(value, name);
  const kind = oneOf(from.kind, `${name}.kind`, ["none", "shadow", "outline", "box"]);
  if (kind === "none") return { kind };
  return { kind, color: (kind === "outline" ? opaqueColor : color)(from.color, `${name}.color`) };
}

function opaqueColor(value: unknown, name: string): Color {
  const [red, green, blue, alpha] = color(value, name);
  if (alpha !== 1) throw new InvalidValue(`${name} must be opaque.`);
  return [red, green, blue, 1];
}
