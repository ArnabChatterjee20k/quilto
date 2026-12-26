import type { CanvasSize, Color } from "@quilto/engine";

export const shadeNames = {
  palm: "Palm leaf", branch: "Branch", fern: "Fern", monstera: "Monstera", canopy: "Tree canopy", window: "Window", blinds: "Blinds", curtain: "Curtain", sill: "Plant on a sill",
} as const;
export type ShadeKind = keyof typeof shadeNames;

export const corners = { "top-left": "Top left", "top-right": "Top right", "bottom-left": "Bottom left", "bottom-right": "Bottom right" } as const;
export type Corner = keyof typeof corners;

/** Sunlight over the whole collage, and the shadow of what stands in it. */
export interface LightAndShadow {
  readonly kind: ShadeKind;
  readonly strength: number;
  readonly softness: number;
  /** Percent of the size it starts with. */
  readonly size: number;
  /** Where the leaves or the light come from. The other sides mirror it. */
  readonly from: Corner;
  /** Clockwise degrees. */
  readonly turn: number;
}

export const lightLimits = { strength: { min: 5, max: 100 }, softness: { min: 0, max: 100 }, size: { min: 50, max: 200 }, turn: { min: -45, max: 45 } } as const;
export const startingLight = (kind: ShadeKind): LightAndShadow => ({ kind, strength: 35, softness: 40, size: 100, from: "top-right", turn: 0 });

/** One shadow, drawn once for all collages: how much of the sun is covered, from 0 to 255, in rows of a square. */
export interface ShadeSheet {
  /** In pixels. */
  readonly side: number;
  /** The same with softer and softer edges, at the softness of `SOFTNESS_AT`. */
  readonly levels: readonly Uint8Array<ArrayBuffer>[];
}
export const SOFTNESS_AT = [0, 40, 70, 100] as const;

/** Which two levels a softness lies between, and how far it is from the first to the second. */
export function levelsAt(softness: number): readonly [number, number, number] {
  const above = Math.max(1, SOFTNESS_AT.findIndex((at) => at >= softness));
  const [from, to] = [SOFTNESS_AT[above - 1]!, SOFTNESS_AT[above]!];
  return [above - 1, above, (softness - from) / (to - from)];
}

export function softened({ levels }: ShadeSheet, softness: number): Uint8Array<ArrayBuffer> {
  const [first, second, part] = levelsAt(softness);
  const [one, other] = [levels[first]!, levels[second]!];
  if (part === 0 || part === 1) return part === 0 ? one : other;
  return Uint8Array.from(one, (value, i) => value + (other[i]! - value) * part + 0.5);
}

/** The side of a sheet, in units. A collage of 3:2 is one unit wide. */
export const SHEET_UNITS = 1.4;
/** Leaves hang into the collage from a corner of it, which is here on the sheet, the upper right one. The rest is around the middle. */
export const sheetCorner = { x: 1.1, y: 0.3 } as const;
const SHEET_MIDDLE = SHEET_UNITS / 2;
/** How much of the collage's shape light through a window takes on. A plant in it must not get long and thin. */
const stretch: Readonly<Partial<Record<ShadeKind, number>>> = { window: 0.6, blinds: 0.6, curtain: 0.6, sill: 0.35 };
const hangsFromCorner: ReadonlySet<ShadeKind> = new Set(["palm", "branch", "fern", "monstera"]);
/** Goes on with its mirror image outside of the sheet, where the others go on as they are at the edge. */
export const repeats = (kind: ShadeKind) => kind === "canopy";

/** From a point of the collage to its place on the sheet, both from 0 to 1: `[a, b, c, d, e, f]` gives ax + cy + e and bx + dy + f. */
export type OnSheet = readonly [number, number, number, number, number, number];

/** Leaves sway in the wind, where the light through a window only wanders. */
export const isOfLeaves = (kind: ShadeKind) => hangsFromCorner.has(kind) || kind === "canopy";

/** How far a shadow has swayed from where it is: in units and in clockwise degrees. */
export interface Swayed {
  readonly x: number;
  readonly y: number;
  readonly turn: number;
}
const UNMOVED: Swayed = { x: 0, y: 0, turn: 0 };

export function onSheet(light: LightAndShadow, { width, height }: CanvasSize, moved = UNMOVED): OnSheet {
  const [mirrorX, mirrorY] = [light.from.endsWith("left") ? -1 : 1, light.from.startsWith("bottom") ? -1 : 1];
  const isHung = hangsFromCorner.has(light.kind);
  const unit = (Math.sqrt(1.5 * width * height) * light.size) / 100;
  const longer = (width / height / 1.5) ** ((stretch[light.kind] ?? 0) / 2);
  const [startX, startY] = isHung ? [mirrorX > 0 ? 1 : 0, mirrorY > 0 ? 0 : 1] : [0.5, 0.5];
  const middle = isHung ? sheetCorner : { x: SHEET_MIDDLE, y: SHEET_MIDDLE };
  const radians = (-(light.turn + moved.turn) * mirrorX * mirrorY * Math.PI) / 180;
  const [cos, sin] = [Math.cos(radians), Math.sin(radians)];
  const [across, down] = [(mirrorX * width) / (unit * SHEET_UNITS), (mirrorY * height) / (unit * SHEET_UNITS)];
  // Turned first and then made longer, so that it turns without getting slanted.
  const [a, b, c, d] = [(cos * across) / longer, sin * across * longer, (-sin * down) / longer, cos * down * longer];
  return [a, b, c, d, (middle.x - moved.x) / SHEET_UNITS - a * startX - c * startY, (middle.y - moved.y) / SHEET_UNITS - b * startX - d * startY];
}

/** What deep shade leaves of red, green and blue in linear light, and what the sun adds: warm light, cool shade. */
export interface ShadeColors {
  readonly shade: readonly [number, number, number];
  readonly sun: readonly [number, number, number];
}
export const GAMMA = 1 / 2.4;

export function shadeColors(strength: number): ShadeColors {
  // Gentler towards the end, because nobody can see anything in full darkness.
  const amount = 0.35 * (strength / 35) ** 0.72;
  const left = 1 - amount;
  return { shade: [left ** 2.16, left ** 2.02, left ** 1.83], sun: [amount * 0.16, amount * 0.125, amount * 0.05] };
}

/**
 * How bright a color comes out where so much of the sun is covered. Up to 1 the color is multiplied, and beyond that it gets lighter by the rest, so white stays white.
 * The shader and `shadeRows` do the same.
 */
export const brightness = ({ shade, sun }: ShadeColors, channel: number, covered: number) => (1 - covered + covered * shade[channel]!) ** GAMMA + sun[channel]! * (1 - covered);
const lit = (value: number, brightness: number) => (brightness <= 1 ? value * brightness : 1 - (1 - value) * (2 - brightness));

/** A color as it looks where so much of the sun is covered. */
export function shaded([red, green, blue, alpha]: Color, strength: number, covered: number): Color {
  const colors = shadeColors(strength);
  const [r, g, b] = [red, green, blue].map((value, channel) => lit(value, brightness(colors, channel, covered))) as [number, number, number];
  return [r, g, b, alpha];
}

/** How much of the sun is covered at a point of the collage, from 0 to 1. */
export function coveredAt(mask: Uint8Array, side: number, [a, b, c, d, e, f]: OnSheet, isRepeated: boolean, x: number, y: number): number {
  return sampled(mask, side, a * x + c * y + e, b * x + d * y + f, isRepeated) / 255;
}

function sampled(mask: Uint8Array, side: number, across: number, down: number, isRepeated: boolean): number {
  if (isRepeated) [across, down] = [mirrored(across), mirrored(down)];
  const x = Math.max(0, Math.min(side - 1, across * side - 0.5)), y = Math.max(0, Math.min(side - 1, down * side - 0.5));
  const left = Math.floor(x), top = Math.floor(y), right = left < side - 1 ? 1 : 0, below = top < side - 1 ? side : 0;
  const at = top * side + left, u = x - left, v = y - top;
  const upper = mask[at]! + (mask[at + right]! - mask[at]!) * u;
  const lower = mask[at + below]! + (mask[at + below + right]! - mask[at + below]!) * u;
  return upper + (lower - upper) * v;
}
const mirrored = (value: number) => 1 - Math.abs(value - 2 * Math.floor(value / 2) - 1);

/** Light and shadow with its sheet, at the softness that was chosen. A worker can take it. */
export interface DrawnLight {
  readonly light: LightAndShadow;
  readonly mask: Uint8Array<ArrayBuffer>;
  readonly side: number;
}
export const drawnLight = (light: LightAndShadow, sheet: ShadeSheet): DrawnLight => ({ light, mask: softened(sheet, light.softness), side: sheet.side });

const STEPS = 4096;

/**
 * Lays light and shadow over rows of a finished picture, `top` rows down in it. What is see-through stays as it is.
 * Soft edges get a little noise, less than anyone can see, so that they have no steps.
 */
export function shadeRows(rgba: Uint8ClampedArray, picture: CanvasSize, top: number, { light, mask, side }: DrawnLight, moved = UNMOVED): void {
  const [a, b, c, d, e, f] = onSheet(light, picture, moved);
  const colors = shadeColors(light.strength);
  const [reds, greens, blues] = [0, 1, 2].map((channel) => Float32Array.from({ length: STEPS + 1 }, (_, i) => brightness(colors, channel, i / STEPS))) as [Float32Array, Float32Array, Float32Array];
  const isRepeated = repeats(light.kind), { width, height } = picture;
  for (let i = 0, y = top; i < rgba.length; y++) {
    const down = (y + 0.5) / height;
    for (let x = 0; x < width; x++, i += 4) {
      if (rgba[i + 3] === 0) continue;
      const across = (x + 0.5) / width;
      const step = Math.round((sampled(mask, side, a * across + c * down + e, b * across + d * down + f, isRepeated) * STEPS) / 255);
      const noise = grain(x, y);
      for (let channel = 0; channel < 3; channel++) {
        const bright = (channel === 0 ? reds : channel === 1 ? greens : blues)[step]!, value = rgba[i + channel]!;
        rgba[i + channel] = Math.floor((bright <= 1 ? value * bright : 255 - (255 - value) * (2 - bright)) + noise);
      }
    }
  }
}

/** From 0 to nearly 1, evenly spread among neighbors. */
function grain(x: number, y: number): number {
  const one = 0.06711056 * (x + 0.5) + 0.00583715 * (y + 0.5), two = 52.9829189 * (one - Math.floor(one));
  return (two - Math.floor(two)) * 0.998 + 0.001;
}

/** The same over a finished small picture. */
export function shadeCanvas(context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, drawn: DrawnLight, moved = UNMOVED): void {
  const { width, height } = context.canvas;
  const image = context.getImageData(0, 0, width, height);
  shadeRows(image.data, { width, height }, 0, drawn, moved);
  context.putImageData(image, 0, 0);
}

export const isShadeKind = (value: unknown): value is ShadeKind => typeof value === "string" && Object.hasOwn(shadeNames, value);
export const isCorner = (value: unknown): value is Corner => typeof value === "string" && Object.hasOwn(corners, value);
