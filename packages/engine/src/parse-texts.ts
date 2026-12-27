import type { Color } from "./background.ts";
import { color, fields, id, InvalidValue, number, oneOf } from "./checked-values.ts";
import { hasScripts, keptFont, textFonts, textLimits as limits, usableWords } from "./text.ts";
import type { CollageText, FirstPlace, MadeSmaller, TextBacking } from "./text.ts";
import { usualAngle } from "./arrangement.ts";

export interface ParsedTexts {
  readonly texts: readonly CollageText[];
  /** What was wrong with each text that was left out: plain sentences that never repeat the input. */
  readonly problems: readonly string[];
}

/**
 * Checks an unknown value, such as a saved collage's texts, and copies only the known fields out of it. Never throws.
 * A text that is damaged is left out, so it doesn't take the others with it.
 */
export function parseTexts(value: unknown): ParsedTexts {
  const texts: CollageText[] = [];
  const problems: string[] = [];
  const attempt = (read: () => void) => {
    try {
      read();
    } catch (error) {
      // Anything else comes from the value itself, such as a getter that throws.
      problems.push(error instanceof InvalidValue ? error.message : "A text could not be read.");
    }
  };
  attempt(() => {
    if (!Array.isArray(value)) throw new InvalidValue("The texts must be a list.");
    const { length } = value;
    const ids = new Set<string>();
    for (let i = 0; i < Math.min(length, limits.texts); i++) {
      attempt(() => {
        const read = text(value[i], `texts[${i}]`);
        if (ids.has(read.id)) throw new InvalidValue(`texts[${i}].id is used by another text.`);
        ids.add(read.id);
        texts.push(read);
      });
    }
    if (length > limits.texts) problems.push(`Only the first ${limits.texts} texts can be kept.`);
  });
  return { texts, problems };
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
    font: oneOf(keptFont(from), `${name}.font`, textFonts),
    color: opaqueColor(from.color, `${name}.color`),
    align: oneOf(from.align, `${name}.align`, ["left", "center", "right"]),
    backing: backing(from.backing, `${name}.backing`),
    ...(from.titleAt !== undefined && { titleAt: oneOf(from.titleAt, `${name}.titleAt`, ["top", "bottom"]) }),
    ...(from.followsBackground === false && { followsBackground: false }),
    ...(from.followsBackground === true && { followsBackground: true, ...(from.withShadow === true && { withShadow: true }) }),
    ...(typeof from.followsBackground === "boolean" && from.hasUsualColor === true && { hasUsualColor: true }),
    ...(from.clearOfApps === true && { clearOfApps: true }),
    ...madeSmaller(from.madeSmaller),
    ...(from.ownLetters === true && hasScripts(words) && { ownLetters: true }),
  };
}

/** Without it a text is only smaller than it could be, so what can't be read is left out. */
function madeSmaller(value: unknown): Pick<CollageText, "madeSmaller"> {
  if (typeof value !== "object" || value === null) return {};
  const { part, first, order, isChanged } = value as Partial<Record<keyof MadeSmaller, unknown>>;
  if (!isBetween(part, 0, 1) || part === 0) return {};
  return { madeSmaller: { part, ...firstPlace(first), ...(isChanged === true && { isChanged }), ...(isBetween(order, 0, limits.texts) && { order }) } };
}

function firstPlace(value: unknown): Pick<MadeSmaller, "first"> {
  if (typeof value !== "object" || value === null) return {};
  const { x, y, size, width, canvas } = value as Partial<Record<keyof FirstPlace, unknown>>;
  if (!isBetween(x, 0, 1) || !isBetween(y, 0, 1) || !isBetween(size, limits.minSize, limits.maxSize) || !isBetween(width, limits.minWidth, limits.maxWidth)) return {};
  if (typeof canvas !== "object" || canvas === null) return {};
  const { width: across, height: down } = canvas as { readonly width?: unknown; readonly height?: unknown };
  return isBetween(across, 1, Number.MAX_SAFE_INTEGER) && isBetween(down, 1, Number.MAX_SAFE_INTEGER) ? { first: { x, y, size, width, canvas: { width: across, height: down } } } : {};
}

const isBetween = (value: unknown, min: number, max: number): value is number => typeof value === "number" && value >= min && value <= max;

function backing(value: unknown, name: string): TextBacking {
  const from = fields(value, name);
  const kind = oneOf(from.kind, `${name}.kind`, ["none", "shadow", "outline", "box"]);
  if (kind === "none") return { kind };
  return {
    kind, color: (kind === "outline" ? opaqueColor : color)(from.color, `${name}.color`),
    ...(kind === "shadow" && from.isHard === true && { isHard: true }), ...(kind === "box" && from.isSquare === true && { isSquare: true }),
  };
}

function opaqueColor(value: unknown, name: string): Color {
  const [red, green, blue, alpha] = color(value, name);
  if (alpha !== 1) throw new InvalidValue(`${name} must be opaque.`);
  return [red, green, blue, 1];
}
