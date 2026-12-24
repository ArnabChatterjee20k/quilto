/** Changes to a photo's colors, each from -100 to 100. Fade goes from 0 to 100. 0 leaves it as it is. */
export interface PhotoAdjustments {
  /** Lighter or darker. Black stays black and white stays white. */
  readonly brightness: number;
  readonly contrast: number;
  /** -100 is black and white. More of it mostly lifts pale colors, so strong ones don't run together. */
  readonly saturation: number;
  /** Below 0 cooler. */
  readonly warmth: number;
  /** Lifts black to grey and softens the colors, as in an old print. */
  readonly fade: number;
}

export const adjustmentLimits = { min: -100, max: 100, minFade: 0 } as const;

export const noAdjustments: PhotoAdjustments = { brightness: 0, contrast: 0, saturation: 0, warmth: 0, fade: 0 };

export interface PhotoLook {
  /** Kept in saved collages, so it never changes. */
  readonly id: string;
  readonly name: string;
  readonly adjustments: PhotoAdjustments;
}

/**
 * Ready looks. They are only values, so a person can start from one and go on. Those with color keep saturation and
 * warmth low, because skin shows them first.
 */
export const photoLooks: readonly PhotoLook[] = [
  { id: "bright", name: "Bright", adjustments: { brightness: 30, contrast: 5, saturation: 8, warmth: 0, fade: 0 } },
  { id: "warm", name: "Warm", adjustments: { brightness: 8, contrast: 5, saturation: 0, warmth: 28, fade: 0 } },
  { id: "cool", name: "Cool", adjustments: { brightness: 5, contrast: 10, saturation: 0, warmth: -25, fade: 0 } },
  { id: "vivid", name: "Vivid", adjustments: { brightness: 22, contrast: 30, saturation: 30, warmth: 0, fade: 0 } },
  { id: "faded", name: "Faded", adjustments: { brightness: 0, contrast: -5, saturation: -20, warmth: 15, fade: 65 } },
  { id: "black-and-white", name: "Black and white", adjustments: { brightness: 17, contrast: 25, saturation: -100, warmth: 0, fade: 0 } },
];

/** Warmth, brightness, contrast, saturation and fade, from -1 to 1. What `adjustPixels` and the renderer's shader take. */
export type AdjustmentAmounts = readonly [warmth: number, brightness: number, contrast: number, saturation: number, fade: number];

/**
 * Undefined when nothing changes, so that it costs nothing. A photo's own values replace those of the whole collage: give
 * it `noAdjustments` to keep it as it is, and take its own away to go back to the collage's.
 */
export function adjustmentAmounts(collage: PhotoAdjustments | undefined, own?: PhotoAdjustments): AdjustmentAmounts | undefined {
  const from = own ?? collage;
  if (!from) return undefined;
  const amount = (value: number, min: number) => Math.max(min, Math.min(1, value / 100)) || 0; // Not a number: 0.
  const amounts: AdjustmentAmounts = [amount(from.warmth, -1), amount(from.brightness, -1), amount(from.contrast, -1), amount(from.saturation, -1), amount(from.fade, 0)];
  return amounts.some((value) => value !== 0) ? amounts : undefined;
}

/*
 * The colors change in OKLab, where equal steps look equal and lightness is apart from color. The steps, in order:
 * - Warmth shifts between blue and yellow-orange by a share of the lightness, as another light would. Black stays black.
 * - Brightness and contrast are curves from black to white that never clip. None makes the step between two greys more
 *   than 1.8 times as large, or 3 times together, so skies stay smooth. Color follows lightness, as with more light on the scene.
 * - Saturation scales the color. Above 0, strong colors get less of it, and so do the hues of skin.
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
 */
export function adjustPixels(pixels: Uint8ClampedArray, width: number, left: number, top: number, amounts: AdjustmentAmounts): void {
  const [warmth, brightness, contrast, saturation, fade] = amounts;
  const lift = 1.7 ** brightness;
  const added = (0.2 * fade) ** 3;
  for (let i = 0, x = left, y = top; i < pixels.length; i += 4, x++) {
    if (x === left + width) {
      x = left;
      y++;
    }
    if (pixels[i + 3] === 0) continue;
    const red = LINEAR[pixels[i]!]!, green = LINEAR[pixels[i + 1]!]!, blue = LINEAR[pixels[i + 2]!]!;
    const l = lookUp(CUBE_ROOT, 0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue);
    const m = lookUp(CUBE_ROOT, 0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue);
    const s = lookUp(CUBE_ROOT, 0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue);
    const lightness = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
    let a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s + 0.018 * warmth * lightness;
    let b = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s + 0.055 * warmth * lightness;

    let light = (lightness * lift) / (1 + (lift - 1) * lightness);
    light += contrast * 1.6 * light * (1 - light) * (light - 0.55);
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

/** Under half a step either way, the same for all channels, so greys stay grey and whole steps stay as they are. */
function roundingAt(x: number, y: number): number {
  let hash = Math.imul(x, 0x9e3779b1) ^ Math.imul(y, 0x85ebca77);
  hash = Math.imul(hash ^ (hash >>> 15), 0x2c1b3c6d);
  hash = Math.imul(hash ^ (hash >>> 12), 0x297a2d39);
  return ((hash >>> 16) / 65536 - 0.5) * 0.98;
}
