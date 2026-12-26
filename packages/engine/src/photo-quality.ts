import type { Thumbnail } from "./photo-colors.ts";

/** Pixels to each side of an edge that belong to it. */
const REACH = 3;
/** Of 255. With less there, it is no edge but noise or a soft shade. */
const LEAST_CONTRAST = 36;
/** Only this part of the edges counts, the sharpest ones, because behind a person everything may be soft. */
const SHARPEST = 0.06;
/** Fewer edges than this part of the photo say nothing. */
const LEAST_EDGES = 0.001;
/** Of 255. A photo without edges that goes at least so far from dark to light is very blurry. With less, it is a clear sky or a wall. */
const CONTRAST_OF_BLUR = 90;
/** Only every second line is looked at. The next one is much the same, and this takes half the time. */
const LINE_STEP = 2;
const [RED, GREEN, BLUE] = [0.299, 0.587, 0.114];
/** Edges in a photo that is out of focus or was shaken take so much longer from dark to light. */
const BLURRY = 0.66;

/**
 * How sharp the sharpest edges are: from 0 to 1, where 1 goes from dark to light within one pixel. A shaken photo is sharp in one direction only,
 * so the other one counts. Give it a copy of about 256 pixels: in a smaller one everything is sharp. 0 when nothing has an edge, and undefined for a photo that says nothing about it.
 */
export function sharpnessOf({ width, height, pixels }: Thumbnail): number | undefined {
  const light = new Float32Array(width * height);
  for (let i = 0, from = 0; i < light.length; i++, from += 4) light[i] = RED * pixels[from]! + GREEN * pixels[from + 1]! + BLUE * pixels[from + 2]!;
  const both = [sharpnessAlong(light, 1, height, width, width), sharpnessAlong(light, width, width, 1, height)].filter((sharpness) => sharpness !== undefined);
  if (both.length > 0) return Math.min(...both);
  const sorted = light.filter((_, i) => i % 16 === 0).sort();
  const at = (part: number) => sorted[Math.floor((sorted.length - 1) * part)] ?? 0;
  return at(0.98) - at(0.02) >= CONTRAST_OF_BLUR ? 0 : undefined;
}

/** `step` leads to the next pixel of a line, which has `length` of them. */
function sharpnessAlong(light: Float32Array, step: number, lines: number, betweenLines: number, length: number): number | undefined {
  /** How many edges are so sharp, in hundredths. */
  const counts = new Uint32Array(101);
  let edgeCount = 0;
  for (let line = 0; line < lines; line += LINE_STEP) for (let at = REACH; at < length - REACH; at++) {
    const i = line * betweenLines + at * step;
    const rise = Math.abs(light[i + step]! - light[i - step]!);
    if (rise < LEAST_CONTRAST / (REACH * 2)) continue; // Most of a photo, so this is quick.
    let [least, most] = [255, 0];
    for (let away = -REACH; away <= REACH; away++) {
      const value = light[i + away * step]!;
      if (value < least) least = value;
      if (value > most) most = value;
    }
    if (most - least < LEAST_CONTRAST) continue;
    counts[Math.min(100, Math.round((rise / (most - least)) * 100))]!++;
    edgeCount++;
  }
  if (edgeCount * LINE_STEP < light.length * LEAST_EDGES) return undefined;
  let left = edgeCount * SHARPEST;
  for (let sharpness = 100; sharpness > 0; sharpness--) if ((left -= counts[sharpness]!) <= 0) return sharpness / 100;
  return 0;
}

export const isBlurry = (sharpness: number | undefined) => sharpness !== undefined && sharpness < BLURRY;

/** Of 255. When even the light parts are below it and most is black, one can hardly see what is there. */
const [DARK_LIGHTS, DARK_MIDDLE] = [80, 26];
/** What is above it is white, and shows nothing. */
const WHITE = 250;

export interface Exposure {
  /** Also the light parts. A city at night has bright ones, so it isn't. */
  readonly isVeryDark: boolean;
  /** Which part of the photo is white, from 0 to 1. */
  readonly white: number;
  /** How far it goes from dark to light, up to 1, without what is only white. A photo that is washed out, too dark or too bright has less than another one of the same thing. */
  readonly light: number;
}

/** Between these parts of all pixels are the lights that say how far a photo goes from dark to light. The rest can be a lamp or a hole. */
const [DARKEST, LIGHTEST] = [0.05, 0.95];

/** From a very small copy. */
export function exposureOf({ pixels }: Thumbnail): Exposure {
  /** How many pixels are so light, from 0 to 255. */
  const counts = new Uint32Array(256);
  let count = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] === 0) continue;
    counts[Math.round(RED * pixels[i]! + GREEN * pixels[i + 1]! + BLUE * pixels[i + 2]!)]!++;
    count++;
  }
  /** Which part of the photo is darker. */
  const below = (light: number) => counts.subarray(0, light).reduce((sum, some) => sum + some, 0) / (count || 1);
  /** The light that so large a part of the photo stays below. */
  const lightAt = (part: number) => {
    let light = 0;
    for (let sum = counts[0]!; sum < part * count && light < 255; sum += counts[light]!) light++;
    return light / 255;
  };
  const white = count === 0 ? 0 : 1 - below(WHITE);
  return { isVeryDark: below(DARK_LIGHTS) > 0.98 && below(DARK_MIDDLE) > 0.5, white, light: lightAt(LIGHTEST) - lightAt(DARKEST) - white };
}
