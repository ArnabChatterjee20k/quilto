import type { CanvasSize } from "./collage.ts";

/** Changes to a photo's colors, each from -100 to 100. Fade, vignette, grain and strength go from 0 to 100. 0 leaves it as it is. */
export interface PhotoAdjustments {
  /** Lighter or darker. Black stays black and white stays white. */
  readonly brightness: number;
  readonly contrast: number;
  /** Only what is light. Below 0 it brings back detail in a pale sky. */
  readonly highlights: number;
  /** Only what is dark. Above 0 it shows what is in the shade. */
  readonly shadows: number;
  /** -100 is black and white. More of it mostly lifts pale colors, so strong ones don't run together. */
  readonly saturation: number;
  /** Below 0 cooler. */
  readonly warmth: number;
  /** Below 0 greener, above 0 pinker. */
  readonly tint: number;
  /** Lifts black to grey and softens the colors, as in an old print. */
  readonly fade: number;
  /** Warmth and tint of what is dark, also in black and white. Black has none. */
  readonly shadowWarmth: number;
  readonly shadowTint: number;
  /** The same of what is light. White has none. */
  readonly highlightWarmth: number;
  readonly highlightTint: number;
  /** Darker blues, such as the sky, as behind a yellow glass. Mostly for black and white. */
  readonly deepBlues: number;
  /** Darker toward the corners of the photo as it is in the collage. */
  readonly vignette: number;
  /** Specks as on film. They have one size in the whole collage, whatever size it is shown or saved at. */
  readonly grain: number;
  /** How much of all of the above. 100 is all of it. */
  readonly strength: number;
}

export const adjustmentLimits = { min: -100, max: 100, minOfThoseWithoutLess: 0 } as const;

export const noAdjustments: PhotoAdjustments = {
  brightness: 0, contrast: 0, highlights: 0, shadows: 0, saturation: 0, warmth: 0, tint: 0, fade: 0,
  shadowWarmth: 0, shadowTint: 0, highlightWarmth: 0, highlightTint: 0, deepBlues: 0, vignette: 0, grain: 0, strength: 100,
};

export type FilterGroup = "natural" | "warm" | "cool" | "film" | "black and white" | "bold";

export interface PhotoFilter {
  /** Kept in saved collages, so it never changes. */
  readonly id: string;
  readonly name: string;
  readonly group: FilterGroup;
  readonly adjustments: PhotoAdjustments;
}

const filter = (group: FilterGroup, id: string, name: string, changes: Partial<PhotoAdjustments>): PhotoFilter => ({ id, name, group, adjustments: { ...noAdjustments, ...changes } });

/**
 * Ready filters. They are only values, so a person can start from one and go on, and a kept collage never changes with them. Those with color keep
 * saturation and warmth low, because skin shows them first. Most of their color is in the shade and in the light instead.
 */
export const photoFilters: readonly PhotoFilter[] = [
  filter("natural", "bright", "Bright", { brightness: 30, contrast: 5, saturation: 8 }),
  filter("natural", "clear", "Clear", { brightness: -4, contrast: 80, highlights: -100, shadows: 100, saturation: 40 }),
  filter("natural", "soft", "Soft", { brightness: 28, contrast: -14, highlights: -40, saturation: -30, warmth: 6 }),
  filter("warm", "warm", "Warm", { brightness: 8, contrast: 5, warmth: 28 }),
  filter("warm", "honey", "Honey", { brightness: 20, contrast: -4, saturation: 10, warmth: 24, shadowWarmth: 60, shadowTint: 10, highlightWarmth: 100, highlightTint: 4 }),
  filter("warm", "late-sun", "Late sun", { brightness: -6, contrast: 24, highlights: -30, saturation: 14, warmth: 18, shadowWarmth: -20, shadowTint: 60, highlightWarmth: 100, highlightTint: 40, vignette: 20 }),
  filter("warm", "clay", "Clay", { brightness: 2, contrast: 12, saturation: -44, warmth: 12, shadowWarmth: 80, shadowTint: 40, highlightWarmth: 40, highlightTint: 16, fade: 12 }),
  filter("cool", "cool", "Cool", { brightness: 5, contrast: 10, warmth: -25 }),
  filter("cool", "frost", "Frost", { brightness: 36, contrast: 18, highlights: -30, saturation: -38, warmth: -6, shadowWarmth: -70, highlightWarmth: -50 }),
  filter("cool", "lagoon", "Lagoon", { brightness: -16, contrast: 24, shadows: 10, saturation: 18, warmth: -14, tint: -10, shadowWarmth: -50, shadowTint: -80, highlightWarmth: -20, highlightTint: -50 }),
  filter("cool", "dawn", "Dawn", { brightness: 16, saturation: -10, warmth: -2, shadowWarmth: -60, shadowTint: 60, highlightTint: 64, fade: 4 }),
  filter("film", "faded", "Faded", { contrast: -5, saturation: -20, warmth: 15, fade: 65 }),
  filter("film", "album", "Album", { brightness: 4, contrast: 10, saturation: -20, warmth: 8, shadowWarmth: 10, shadowTint: -60, highlightWarmth: 90, fade: 44, vignette: 26, grain: 30 }),
  filter("film", "matinee", "Matinee", { brightness: -10, contrast: 36, highlights: -30, saturation: -12, shadowWarmth: -90, shadowTint: -40, highlightWarmth: 90, highlightTint: 30, fade: 12, vignette: 50, grain: 24 }),
  filter("film", "postcard", "Postcard", { brightness: 6, contrast: 22, saturation: 12, shadowWarmth: 20, shadowTint: 100, highlightWarmth: 90, highlightTint: 30, fade: 44, vignette: 20, grain: 24 }),
  filter("black and white", "black-and-white", "Black and white", { brightness: 17, contrast: 25, saturation: -100 }),
  filter("black and white", "pencil", "Pencil", { brightness: 22, contrast: 6, highlights: 20, shadows: 30, saturation: -100, fade: 14 }),
  filter("black and white", "ink", "Ink", { brightness: 0, contrast: 90, shadows: -30, saturation: -100, deepBlues: 70, vignette: 24, grain: 40 }),
  filter("black and white", "sepia", "Sepia", { brightness: 8, contrast: 10, saturation: -100, shadowWarmth: 70, shadowTint: 14, highlightWarmth: 72, highlightTint: 4, fade: 18, vignette: 26 }),
  filter("black and white", "moonlight", "Moonlight", { brightness: -6, contrast: 30, saturation: -100, shadowWarmth: -80, shadowTint: 4, highlightWarmth: -36, deepBlues: 25, vignette: 30 }),
  filter("bold", "vivid", "Vivid", { brightness: 22, contrast: 30, saturation: 30 }),
  filter("bold", "poster", "Poster", { brightness: 34, contrast: 96, shadows: 16, saturation: 100 }),
  filter("bold", "jungle", "Jungle", { brightness: -14, contrast: 40, highlights: -30, saturation: 26, warmth: 6, shadowWarmth: 10, shadowTint: -100, highlightWarmth: 40, highlightTint: -20, vignette: 36 }),
  filter("bold", "nightfall", "Nightfall", { brightness: -28, contrast: 30, saturation: 30, shadowWarmth: -100, shadowTint: 100, highlightWarmth: 20, highlightTint: 50, vignette: 50 }),
];

/** From -1 to 1. What `adjustPixels` and the renderer's shader take. The first five are as old as the saved collages, and the rest does nothing at 0. */
export type AdjustmentAmounts = readonly [
  warmth: number, brightness: number, contrast: number, saturation: number, fade: number, highlights: number, shadows: number, tint: number,
  shadowTint: number, shadowWarmth: number, highlightTint: number, highlightWarmth: number, deepBlues: number,
  vignette: number, grain: number,
];

/**
 * Undefined when nothing changes, so that it costs nothing. A photo's own values replace those of the whole collage: give
 * it `noAdjustments` to keep it as it is, and take its own away to go back to the collage's.
 */
export function adjustmentAmounts(collage: PhotoAdjustments | undefined, own?: PhotoAdjustments): AdjustmentAmounts | undefined {
  const from = own ?? collage;
  if (!from) return undefined;
  const strength = Math.max(0, Math.min(1, from.strength / 100)) || 0;
  const amount = (value: number, min = -1) => Math.max(min, Math.min(1, value / 100)) * strength || 0; // Not a number: 0.
  const amounts: AdjustmentAmounts = [
    amount(from.warmth), amount(from.brightness), amount(from.contrast), amount(from.saturation), amount(from.fade, 0), amount(from.highlights), amount(from.shadows), amount(from.tint),
    amount(from.shadowTint), amount(from.shadowWarmth), amount(from.highlightTint), amount(from.highlightWarmth), amount(from.deepBlues),
    amount(from.vignette, 0), amount(from.grain, 0),
  ];
  return amounts.some((value) => value !== 0) ? amounts : undefined;
}

/*
 * The colors change in OKLab, where equal steps look equal and lightness is apart from color. The steps, in order:
 * - Warmth shifts between blue and yellow-orange by a share of the lightness, as another light would, and tint between
 *   green and pink. Black stays black.
 * - Deep blues darken what is blue, by how blue it is.
 * - Brightness and contrast are curves from black to white that never clip. None makes the step between two greys more
 *   than 1.8 times as large, or 3 times together, so skies stay smooth. Color follows lightness, as with more light on the scene.
 * - A vignette darkens by the place in the photo, as if less light had come through the lens there.
 * - Highlights and shadows are curves on top, each only for its end. Next to black, shadows does little, or noise would show. Both leave black, white and the order of greys.
 * - Grain makes the light uneven. The colors go along, and black and white have none.
 * - Saturation scales the color. Above 0, strong colors get less of it, and so do the hues of skin.
 * - The colors of the shade and of the light come after it, so that they are there in black and white, too. Colors like skin,
 *   whether dark or light, take little of them, and so does what is nearly black.
 * - Fade lifts black to dark grey, and adds a little light as well. Lifting alone would show steps between dark greys that
 *   nobody sees next to black, such as the blocks of a JPEG.
 * What is too light for the screen gets darker, and what is too colorful loses color. Clipping would turn bright skin
 * yellow, and losing color for both would turn bright yellow to cream. So white takes a tint with warmth, as under a warmer light.
 * The renderer has the same steps in its shader (`ADJUSTING` in photo-adjusting.ts). A check compares them.
 */

const LINEAR = Float64Array.from({ length: 256 }, (_, i) => (i <= 10 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4));
/** Powers are slow, so they are looked up at the square root of the light, which spreads dark values out. */
const STEPS = 4096;
const tableOf = (valueAt: (light: number) => number) => Float64Array.from({ length: STEPS + 2 }, (_, i) => valueAt(Math.min(1, (i / STEPS) ** 2)));
const SRGB = tableOf((light) => 255 * (light <= 0.0031308 ? light * 12.92 : 1.055 * light ** (1 / 2.4) - 0.055));
const CUBE_ROOT = tableOf(Math.cbrt);

function lookUp(table: Float64Array, light: number): number {
  const at = Math.sqrt(light < 0 ? 0 : light > 1 ? 1 : light) * STEPS;
  const step = at | 0;
  return table[step]! + (table[step + 1]! - table[step]!) * (at - step);
}

/**
 * Changes straight RGBA pixels. `left` and `top` say where they are in the picture: a color between two steps is
 * rounded up or down by its place, which keeps smooth skies from showing steps. So a picture can be done in parts.
 * Without `place` there is no vignette and no grain.
 */
export function adjustPixels(pixels: Uint8ClampedArray, width: number, left: number, top: number, amounts: AdjustmentAmounts, place?: PhotoPlace): void {
  const [warmth, brightness, contrast, saturation, fade, highlights, shadows, tint, shadowTint, shadowWarmth, highlightTint, highlightWarmth, deepBlues, vignette, grain] = amounts;
  const [lightA, lightB] = [0.018 * warmth + 0.045 * tint, 0.055 * warmth - 0.015 * tint];
  const [shadeA, shadeB] = [0.12 * shadowWarmth + 0.3 * shadowTint, 0.37 * shadowWarmth - 0.1 * shadowTint];
  const [brightA, brightB] = [0.12 * highlightWarmth + 0.3 * highlightTint, 0.37 * highlightWarmth - 0.1 * highlightTint];
  const hasTones = shadowWarmth !== 0 || shadowTint !== 0 || highlightWarmth !== 0 || highlightTint !== 0;
  const lift = 1.7 ** brightness;
  const added = (0.2 * fade) ** 3;
  const [perX, perY] = place ? [1 / place.halfWidth, 1 / place.halfHeight] : [0, 0];
  const [cos, sin] = place?.turn ?? [1, 0];
  const specks = place && grain > 0 ? grainRows(width, left, place.speckPx) : undefined;
  let row = specks?.(top);
  for (let i = 0, x = left, y = top; i < pixels.length; i += 4, x++) {
    if (x === left + width) {
      x = left;
      y++;
      row = specks?.(y);
    }
    if (pixels[i + 3] === 0) continue;
    const red = LINEAR[pixels[i]!]!, green = LINEAR[pixels[i + 1]!]!, blue = LINEAR[pixels[i + 2]!]!;
    const l = lookUp(CUBE_ROOT, 0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue);
    const m = lookUp(CUBE_ROOT, 0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue);
    const s = lookUp(CUBE_ROOT, 0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue);
    const lightness = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
    let a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s + lightA * lightness;
    let b = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s + lightB * lightness;

    let base = lightness * (1 + 1.6 * deepBlues * Math.min(0, b));
    if (place && vignette > 0) {
      const [fromX, fromY] = [x + 0.5 - place.middleX, y + 0.5 - place.middleY];
      const across = (fromX * cos + fromY * sin) * perX, down = (fromY * cos - fromX * sin) * perY;
      const out = Math.min(1, (across * across + down * down) / 2);
      base *= 1 - 0.6 * vignette * out * out;
    }
    let light = (base * lift) / (1 + (lift - 1) * base);
    light += contrast * 1.6 * light * (1 - light) * (light - 0.55);
    light += light * light * (1 - light) * (3 * shadows * (1 - light) * (1 - light) + 0.8 * highlights * light);
    if (row) light += grain * 0.6 * row[x - left]! * light * (1 - light);
    const follow = lightness > 0.0001 ? light / lightness : 1;
    const chroma = Math.sqrt(a * a + b * b) * follow;
    let color = follow * (1 - 0.25 * fade);
    if (saturation < 0) color *= 1 + saturation;
    else if (saturation > 0 && chroma > 0) {
      const likeSkin = Math.min(1, Math.max(0, ((a * 0.574 + b * 0.819) * follow / chroma - 0.8) * 5));
      color *= 1 + 0.9 * saturation * (1 - 0.6 * likeSkin) * Math.max(0, 1 - chroma / 0.32);
    }
    a *= color;
    b *= color;
    if (hasTones) {
      const skin = Math.max(0, a * 0.574 + b * 0.819 - 0.7 * Math.abs(b * 0.574 - a * 0.819));
      const part = light * Math.min(1, 9 * light * light) * (1 - light) * (1 - 0.94 * Math.min(1, skin / (0.6 * Math.sqrt(a * a + b * b) + 0.016 * light + 0.0001)));
      a += (shadeA * (1 - light) + brightA * light) * part;
      b += (shadeB * (1 - light) + brightB * light) * part;
    }
    if (fade > 0) {
      const lit = lookUp(CUBE_ROOT, light * light * light * (1 - added) + added);
      a *= light / lit;
      b *= light / lit;
      light = 0.14 * fade + lit * (1 - 0.18 * fade);
    }

    const newL = light + 0.3963377774 * a + 0.2158037573 * b, l3 = newL * newL * newL;
    const newM = light - 0.1055613458 * a - 0.0638541728 * b, m3 = newM * newM * newM;
    const newS = light - 0.0894841775 * a - 1.291485548 * b, s3 = newS * newS * newS;
    let newRed = 4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3;
    let newGreen = -1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3;
    let newBlue = -0.0041960863 * l3 - 0.7034186147 * m3 + 1.707614701 * s3;
    const most = Math.max(newRed, newGreen, newBlue);
    if (most > 1) {
      newRed /= most;
      newGreen /= most;
      newBlue /= most;
    }
    const least = Math.min(newRed, newGreen, newBlue);
    if (least < 0) {
      const grey = Math.max(0, 0.2126 * newRed + 0.7152 * newGreen + 0.0722 * newBlue);
      const kept = grey / (grey - least);
      newRed = grey + (newRed - grey) * kept;
      newGreen = grey + (newGreen - grey) * kept;
      newBlue = grey + (newBlue - grey) * kept;
    }
    const rounding = roundingAt(x, y);
    pixels[i] = lookUp(SRGB, newRed) + rounding;
    pixels[i + 1] = lookUp(SRGB, newGreen) + rounding;
    pixels[i + 2] = lookUp(SRGB, newBlue) + rounding;
  }
}

/** Where a photo is in the picture, in its pixels. */
export interface PhotoPlace {
  readonly middleX: number;
  readonly middleY: number;
  /** Of the photo without its frame, before it is turned. */
  readonly halfWidth: number;
  readonly halfHeight: number;
  /** Cosine and sine of the clockwise turn. */
  readonly turn: readonly [number, number];
  /** How many pixels wide a speck of grain is: `speckSize` at the scale of the picture. */
  readonly speckPx: number;
}

/** In canvas pixels. A share of the canvas, so that a poster has the same grain as a small picture of the same collage. */
export const speckSize = ({ width, height }: CanvasSize): number => Math.max(width, height) / 1200;

/**
 * Two sizes of specks in pixels and how much of each. Where specks are smaller than a pixel, larger ones stand for all that are in it,
 * weaker by as much as those would even out. Two sizes, so that nothing jumps while somebody zooms.
 */
export function grainLevels(speckPx: number): readonly [size: number, nextSize: number, part: number, nextPart: number] {
  const level = Math.max(0, -Math.log2(speckPx)) || 0;
  const between = Math.min(1, (level % 1) * 4), next = between * between * (3 - 2 * between);
  const strength = 2 ** -level / Math.hypot(next, 1 - next), size = speckPx * 2 ** Math.floor(level);
  return [size, size * 2, strength * (1 - next), strength * next];
}

/** The grain of a row of pixels, from -1 to 1. The specks are at one place on the canvas, so a turned photo has the same as those beside it. */
function grainRows(width: number, left: number, speckPx: number): (y: number) => Float64Array {
  const [size, nextSize, part, nextPart] = grainLevels(speckPx);
  const row = new Float64Array(width);
  const add = (y: number, size: number, part: number, seed: number) => {
    const down = (y + 0.5) / size, line = Math.floor(down), below = down - line;
    const at = (column: number) => speckAt(column, line, seed) * (1 - below) + speckAt(column, line + 1, seed) * below;
    let column = Math.floor((left + 0.5) / size), here = at(column), after = at(column + 1);
    for (let i = 0; i < width; i++) {
      const across = (left + i + 0.5) / size, next = Math.floor(across);
      if (next !== column) {
        here = next === column + 1 ? after : at(next);
        after = at(next + 1);
        column = next;
      }
      row[i]! += part * (here + (after - here) * (across - next));
    }
  };
  return (y) => {
    row.fill(0);
    if (part > 0) add(y, size, part, 1);
    if (nextPart > 0) add(y, nextSize, nextPart, 2);
    return row;
  };
}

const speckAt = (column: number, line: number, seed: number) => hashAt(column + seed * 7919, line) / 32768 - 1;

/** Under half a step either way, the same for all channels, so greys stay grey and whole steps stay as they are. */
function roundingAt(x: number, y: number): number {
  return (hashAt(x, y) / 65536 - 0.5) * 0.98;
}

/** 0 to 65535, by whole numbers. */
function hashAt(x: number, y: number): number {
  let hash = Math.imul(x, 0x9e3779b1) ^ Math.imul(y, 0x85ebca77);
  hash = Math.imul(hash ^ (hash >>> 15), 0x2c1b3c6d);
  hash = Math.imul(hash ^ (hash >>> 12), 0x297a2d39);
  return hash >>> 16;
}
