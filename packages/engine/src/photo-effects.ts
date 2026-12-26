import { adjustPixels, roundingAt } from "./photo-adjustments.ts";
import type { AdjustmentAmounts, PhotoAdjustments, PhotoPlace } from "./photo-adjustments.ts";
import type { Rgb } from "./oklab.ts";
import { effectTones } from "./effect-colors.ts";
import type { Thumbnail } from "./photo-colors.ts";

/** What lies over a photo besides its colors: light, dust, paper. All are calculated from the place in the photo. */
export type PhotoEffectKind = "warm-light" | "pink-light" | "leaves" | "dust" | "glow" | "old-paper" | "dots" | "two-colors" | "rainbow" | "soft-lights";

/** In the order that the row shows. The ids are kept in saved collages, so they never change. */
export const photoEffects: readonly { readonly id: PhotoEffectKind; readonly name: string }[] = [
  { id: "warm-light", name: "Warm light" },
  { id: "pink-light", name: "Pink light" },
  { id: "rainbow", name: "Rainbow" },
  { id: "soft-lights", name: "Soft lights" },
  { id: "leaves", name: "Leaves" },
  { id: "glow", name: "Glow" },
  { id: "dust", name: "Dust" },
  { id: "old-paper", name: "Old paper" },
  { id: "dots", name: "Dots" },
  { id: "two-colors", name: "Two colors" },
];

/** What `addEffect` and the renderer's shader take. */
export interface PhotoEffect {
  readonly kind: PhotoEffectKind;
  /** From 0 to 1. */
  readonly strength: number;
  /** A fixed whole number of the photo, so that light doesn't fall on all in the same way. */
  readonly seed: number;
  /** Only with a color that somebody chose. Whole steps of 255, so that the shader has the same ones. */
  readonly tones?: EffectTones;
}

/** What an effect does with its color: the deep, the middle and the soft one, or what is dark, in between and light. */
export type EffectTones = readonly [Rgb, Rgb, Rgb];

/** Undefined when there is none, so that it costs nothing. As with the colors, a photo's own values replace those of the whole collage. */
export function effectOf(collage: PhotoAdjustments | undefined, own: PhotoAdjustments | undefined, photoId: string): PhotoEffect | undefined {
  const { effect: kind, effectStrength, effectColors } = own ?? collage ?? {};
  const strength = Math.min(1, (effectStrength ?? 0) / 100);
  if (!kind || kind === "none" || !(strength > 0)) return undefined;
  const tones = effectColors && effectTones(kind, effectColors);
  return { kind, strength, seed: seedOf(photoId), ...(tones && { tones }) };
}

/** Ids stay with a kept collage, and so does this. Small enough for the shader's numbers. */
export function seedOf(photoId: string): number {
  let hash = 7;
  for (let i = 0; i < photoId.length; i++) hash = (Math.imul(hash, 31) + photoId.charCodeAt(i)) | 0;
  return Math.floor(numberAt(hash, 3, 0) * 4096);
}

/** Where a pixel is: in half short sides from the middle of the photo, which is not turned. */
interface Spot {
  x: number;
  y: number;
  /** Half the photo's sides, in the same measure. */
  readonly halfWidth: number;
  readonly halfHeight: number;
  /** How large a pixel is. */
  readonly pixel: number;
  readonly seed: number;
}

/**
 * Most effects lie over the photo like a veil: a share of the photo's color stays, and another color is added. Both change slowly from place
 * to place, so saving works them out for a grid and goes evenly from point to point. The first three are what stays, the others are added.
 */
type Veil = Float64Array;

const clamp = (value: number) => (value < 0 ? 0 : value > 1 ? 1 : value);
const mix = (from: number, to: number, part: number) => from + (to - from) * part;
const smooth = (from: number, to: number, value: number) => {
  const part = clamp((value - from) / (to - from));
  return part * part * (3 - 2 * part);
};
/** `Math.hypot` takes many times as long. */
const length = (x: number, y: number) => Math.sqrt(x * x + y * y);
const bell = (from: number) => Math.exp(-from * from);

function cover(veil: Veil, color: Rgb, part: number): void {
  const red = color[0], green = color[1], blue = color[2];
  const kept = 1 - part;
  veil[0]! *= kept;
  veil[1]! *= kept;
  veil[2]! *= kept;
  veil[3] = veil[3]! * kept + red * part;
  veil[4] = veil[4]! * kept + green * part;
  veil[5] = veil[5]! * kept + blue * part;
}

/** Light on top: never too light for the screen. */
function light(veil: Veil, color: Rgb, much: number): void {
  const red = color[0], green = color[1], blue = color[2];
  const keptRed = 1 - clamp(red * much), keptGreen = 1 - clamp(green * much), keptBlue = 1 - clamp(blue * much);
  shade(veil, keptRed, keptGreen, keptBlue);
  veil[3]! += 1 - keptRed;
  veil[4]! += 1 - keptGreen;
  veil[5]! += 1 - keptBlue;
}

function shade(veil: Veil, red: number, green: number, blue: number): void {
  veil[0]! *= red;
  veil[1]! *= green;
  veil[2]! *= blue;
  veil[3]! *= red;
  veil[4]! *= green;
  veil[5]! *= blue;
}

/** Light that also colors what is white already, as on film. */
function leak(veil: Veil, color: Rgb, much: number): void {
  cover(veil, color, 0.42 * much);
  light(veil, color, 0.8 * much);
}

/** 0 to 1, by whole numbers. */
function numberAt(x: number, y: number, seed: number): number {
  let hash = Math.imul(x + Math.imul(seed, 7919), 0x9e3779b1) ^ Math.imul(y, 0x85ebca77);
  hash = Math.imul(hash ^ (hash >>> 15), 0x2c1b3c6d);
  hash = Math.imul(hash ^ (hash >>> 12), 0x297a2d39);
  return (hash >>> 16) / 65536;
}

/** Soft hills between 0 and 1, about one in each unit. */
function hills(x: number, y: number, seed: number): number {
  const column = Math.floor(x), line = Math.floor(y);
  const across = x - column, down = y - line;
  const u = across * across * (3 - 2 * across), v = down * down * (3 - 2 * down);
  return mix(mix(numberAt(column, line, seed), numberAt(column + 1, line, seed), u), mix(numberAt(column, line + 1, seed), numberAt(column + 1, line + 1, seed), u), v);
}

const rough = (x: number, y: number, seed: number) => 0.55 * hills(x, y, seed) + 0.29 * hills(x * 2.1 + 5, y * 2.1, seed + 1) + 0.16 * hills(x * 4.3, y * 4.3 + 7, seed + 2);

/** Fine structure that a pixel can't show goes away, or it would flicker while somebody zooms. */
const seenAt = (size: number, pixel: number) => smooth(0.8, 2.4, size / pixel);

const ORANGE: Rgb = [1, 0.33, 0.12], AMBER: Rgb = [1, 0.72, 0.3];
function warmLight(veil: Veil, x: number, y: number, { halfWidth, halfHeight, seed }: Spot, tones?: EffectTones): void {
  const along = y / halfHeight, inside = (x + halfWidth) / (2 * halfWidth);
  const reach = 0.3 + 0.2 * hills(along * 1.1 + 3, 0, seed) + 0.1 * along;
  const near = bell((inside / reach) * 1.265), core = bell((inside / (reach * 0.45)) * 1.265);
  const streak = bell((inside - reach * 1.5) / 0.05) * 0.22 * hills(along * 1.6, 9, seed);
  leak(veil, tones ? tones[1] : ORANGE, Math.min(1, near * 0.95 + streak));
  leak(veil, tones ? tones[2] : AMBER, core * 0.8);
}

const PINK_LIGHT: EffectTones = [[0.62, 0.2, 0.78], [1, 0.3, 0.36], [1, 0.78, 0.5]];
function pinkLight(veil: Veil, x: number, y: number, { halfWidth, halfHeight, seed }: Spot, tones: EffectTones = PINK_LIGHT): void {
  const across = (x + halfWidth) / 2, down = (y + halfHeight) / 2;
  const away = length(across * 0.9, down * 1.15) * (0.86 + 0.28 * hills(Math.atan2(down, across + 0.001) * 2.4, 4, seed));
  leak(veil, tones[0], bell(away / 0.702) * 0.7);
  leak(veil, tones[1], bell(away / 0.474) * 0.8);
  leak(veil, tones[2], bell(away / 0.245) * 0.95);
}

const SUN: Rgb = [1, 0.8, 0.42];
/** The shade of long leaves that hang one way, and warm light between them. */
function leaves(veil: Veil, mirroredX: number, mirroredY: number, { x: straightX, y: straightY, halfWidth, halfHeight, seed }: Spot): void {
  const x = mirroredX * 0.8 + mirroredY * 0.6, y = mirroredY * 0.8 - mirroredX * 0.6;
  let open = 1;
  for (let layer = 0; layer < 2; layer++) {
    const size = layer === 0 ? 0.62 : 0.44, here = seed + 5 + layer * 7;
    const column = Math.floor(x / size), line = Math.floor(y / size);
    for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) {
      const at = column + i, down = line + j;
      if (numberAt(at, down, here) > 0.62) continue;
      const turn = (numberAt(at, down, here + 1) - 0.5) * 1.3, fromX = x / size - at - numberAt(at, down, here + 2), fromY = y / size - down - numberAt(at, down, here + 3);
      const along = (fromX * Math.cos(turn) + fromY * Math.sin(turn)) / 0.86, across = Math.abs(fromY * Math.cos(turn) - fromX * Math.sin(turn)) / (0.2 + 0.1 * numberAt(at, down, here + 4));
      // Round in the middle and pointed at both ends.
      const leaf = 1 - smooth(0.25, 1.3, across + along * along);
      open *= 1 - leaf * 0.85;
    }
  }
  const sun = open * (0.55 + 0.45 * hills(x * 0.9, y * 0.9, seed + 3));
  // Less where a face is most of the time.
  const shaded = (1 - open) * mix(0.45, 1, smooth(0.35, 1, length(straightX / halfWidth, straightY / halfHeight + 0.12)));
  shade(veil, 1 - 0.27 * shaded, 1 - 0.23 * shaded, 1 - 0.2 * shaded);
  // Mostly by what is there: light that is only added would lie over dark photos like fog.
  shade(veil, 1 + 0.13 * sun, 1 + 0.03 * sun, 1 - 0.17 * sun);
  light(veil, SUN, 0.1 * sun);
}

const LAMPS: EffectTones = [[0, 0, 0], [1, 0.62, 0.22], [1, 0.84, 0.6]];
interface SoftLight {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly color: Rgb;
  readonly much: number;
}

/** Those of the whole photo, the large ones first. */
function softLightsOf({ halfWidth, halfHeight, seed }: Spot, tones: EffectTones | undefined): SoftLight[] {
  const [, lamp, candle] = tones ?? LAMPS, more = tones ? 1.45 : 1; // Without the yellow of a lamp, light is harder to see.
  const found: SoftLight[] = [];
  for (const { size, strength, layer } of [{ size: 0.62, strength: 0.5, layer: 60 }, { size: 0.36, strength: 0.44, layer: 71 }]) {
    const here = seed + layer, [lastColumn, lastLine] = [Math.floor(halfWidth / size) + 1, Math.floor(halfHeight / size) + 1];
    for (let column = -lastColumn - 1; column <= lastColumn; column++) for (let line = -lastLine - 1; line <= lastLine; line++) {
      if (numberAt(column, line, here) > 0.5) continue;
      const x = (column + numberAt(column, line, here + 1)) * size, y = (line + numberAt(column, line, here + 2)) * size, warm = numberAt(column, line, here + 4);
      // Few in the middle, where the faces are.
      const much = more * strength * smooth(0.35, 1.05, length(x / halfWidth, y / halfHeight)) * (0.5 + numberAt(column, line, here + 5));
      if (much > 0) found.push({ x, y, radius: size * (0.22 + 0.24 * numberAt(column, line, here + 3)), color: [mix(lamp[0], candle[0], warm), mix(lamp[1], candle[1], warm), mix(lamp[2], candle[2], warm)], much });
    }
  }
  return found;
}

function softLights(veil: Veil, { x, y, pixel }: Spot, lights: readonly SoftLight[]): void {
  for (const { x: middleX, y: middleY, radius, color, much } of lights) {
    const reach = radius + 0.01 + pixel;
    if (Math.abs(x - middleX) >= reach || Math.abs(y - middleY) >= reach) continue;
    const away = length(x - middleX, y - middleY);
    if (away < reach) leak(veil, color, much * (1 - smooth(radius - 0.025 - pixel, reach, away)) * (0.7 + 0.45 * smooth(radius * 0.6, radius, away)));
  }
}

const PRISM_WHITE: Rgb = [1, 0.97, 0.92];
function rainbow(veil: Veil, x: number, y: number, { halfWidth, halfHeight, seed }: Spot): void {
  // Past the middle, where the faces are.
  const from = (x / halfWidth) * 0.72 + (y / halfHeight) * 0.42 + 0.1 * x * x - 0.62 - 0.22 * numberAt(5, 5, seed);
  const band = from / 0.34 + 0.5, outward = smooth(0.3, 0.9, length(x / halfWidth, y / halfHeight));
  const fades = mix(0.45, 1, hills(y * 0.9 + 4, 3, seed)) * mix(0.4, 1, outward);
  light(veil, [bell((band - 0.12) / 0.24) + 0.45 * bell((band - 1.02) / 0.14), 0.92 * bell((band - 0.42) / 0.24), bell((band - 0.8) / 0.24)], 0.72 * fades);
  light(veil, PRISM_WHITE, 0.2 * bell((band - 0.4) / 0.75) * fades);
}

const CREASE: Rgb = [0.9, 0.86, 0.76];
/** The photo has lost some of its color already: see `paled`. */
function oldPaper(veil: Veil, { x, y, halfWidth, halfHeight, pixel, seed }: Spot): void {
  shade(veil, 0.87, 0.85, 0.76);
  veil[3]! += 0.15;
  veil[4]! += 0.125;
  veil[5]! += 0.105;
  const stains = rough(x * 1.6 + 8, y * 1.6, seed + 20);
  const toEdge = Math.min(halfWidth - Math.abs(x), halfHeight - Math.abs(y));
  const worn = toEdge > 0.25 ? 0 : 1 - smooth(-0.03, 0.2, toEdge + 0.09 * (rough(x * 5, y * 5, seed + 21) - 0.5));
  const seenAcross = seenAt(0.042, pixel), seenDown = seenAt(0.048, pixel);
  const fibres = (seenAcross && (hills(x * 24, y * 6, seed + 22) - 0.5) * seenAcross) + (seenDown && (hills(x * 5, y * 21, seed + 23) - 0.5) * seenDown);
  const lightness = 1 - 0.14 * smooth(0.45, 0.75, stains) + 0.09 * fibres;
  shade(veil, lightness * mix(1, 0.8, worn), lightness * mix(0.98, 0.7, worn), lightness * mix(0.89, 0.54, worn));
  // Where it was folded once.
  const width = Math.max(0.018, pixel), nearFold = 0.012 + 3 * width;
  const fromX = x - (numberAt(1, 1, seed) - 0.5) * 0.7 * halfWidth, fromY = y - (numberAt(1, 2, seed) - 0.5) * 0.7 * halfHeight;
  if (Math.abs(fromX) > nearFold && Math.abs(fromY) > nearFold) return;
  const down = bell((fromX - 0.012 * hills(y * 3, 1, seed)) / width) * smooth(0.2, 0.7, hills(y * 4, 5, seed + 24));
  const across = bell((fromY - 0.012 * hills(x * 3, 2, seed)) / width) * smooth(0.2, 0.7, hills(x * 4, 6, seed + 24));
  light(veil, CREASE, 0.3 * Math.max(down, across));
}

/** A color mostly in that of the light. */
const inLight = (color: Rgb, tone: Rgb): Rgb => {
  const strongest = Math.max(...color);
  return [mix(color[0], strongest * tone[0], 0.75), mix(color[1], strongest * tone[1], 0.75), mix(color[2], strongest * tone[2], 0.75)];
};

/** Around what is bright. `near` is the photo's color there, blurred. */
function glow(veil: Veil, own: Rgb, tones?: EffectTones): void {
  const near = tones ? inLight(own, tones[1]) : own;
  const strong = smooth(0.12, 0.8, 0.299 * own[0] + 0.587 * own[1] + 0.114 * own[2]);
  // What lies between the lights gets a little darker, so that a face keeps its shape.
  shade(veil, 0.88, 0.87, 0.86);
  cover(veil, near, 0.16);
  light(veil, near, 0.15 + 0.6 * strong);
}

const WHITE_DUST: Rgb = [1, 0.97, 0.9];
/** Without the dust itself, which `dustRow` finds. */
function fadeForDust(veil: Veil): void {
  shade(veil, 0.88, 0.87, 0.855);
  veil[3]! += 0.075;
  veil[4]! += 0.07;
  veil[5]! += 0.065;
}

/** One layer of specks: how far apart their cells are, how many of these have one, and how wide it is. */
const DUST = [{ size: 0.17, part: 0.34, wide: 0.012, seed: 30 }, { size: 0.075, part: 0.2, wide: 0.0065, seed: 40 }] as const;

interface DustOfPhoto {
  /** Four for each: its middle, its radius and how white it is. */
  readonly specks: readonly number[];
  /** A curled one is a part of a ring: its middle, its radius, how flat it is, and where it begins. */
  readonly hairs: readonly (readonly number[])[];
  /** Scratches run down, as the film did. Where each is across the photo, and its number. */
  readonly scratches: readonly (readonly [number, number])[];
}

function dustOf({ halfWidth, halfHeight, pixel, seed }: Spot, much: number): DustOfPhoto {
  const specks: number[] = [];
  for (const { size, part, wide, seed: layer } of DUST) {
    const here = seed + layer;
    for (let line = Math.floor(-halfHeight / size) - 1; line <= halfHeight / size + 1; line++) for (let column = Math.floor(-halfWidth / size) - 1; column <= halfWidth / size + 1; column++) {
      if (numberAt(column, line, here) > part * much) continue;
      specks.push(
        (column + numberAt(column, line, here + 3)) * size, (line + numberAt(column, line, here + 4)) * size,
        Math.max(wide * (0.3 + numberAt(column, line, here + 5) ** 2), pixel * 0.5), (0.4 + 0.6 * numberAt(column, line, here + 6)) * Math.min(1, wide / pixel),
      );
    }
  }
  const across = (i: number, row: number) => (numberAt(row, i, seed) * 2 - 1) * halfWidth;
  return {
    specks,
    hairs: [0, 1].filter((i) => numberAt(2, i, seed + 50) < (i === 0 ? 0.7 : 0.25) * much)
      .map((i) => [across(i, 13), (numberAt(14, i, seed) * 2 - 1) * halfHeight, 0.07 + 0.12 * numberAt(15, i, seed), 1 + 0.5 * numberAt(17, i, seed), numberAt(16, i, seed)]),
    scratches: [0, 1].filter((i) => numberAt(3, i, seed + 50) < (i === 0 ? 0.6 : 0.3) * much).map((i) => [across(i, 18), i]),
  };
}

/** Adds how white the dust is to a row of pixels. */
function addDust(row: Float64Array, { specks, hairs, scratches }: DustOfPhoto, left: number, y: number, spot: Spot, place: PhotoPlace): void {
  const { pixel, seed } = spot, [cos, sin] = place.turn, half = 1 / pixel;
  const eachNear = (x: number, down: number, reach: number, whiteAt: (fromX: number, fromY: number) => number) => {
    const middleX = place.middleX + (x * cos - down * sin) * half, fromY = (y + 0.5 - place.middleY - (x * sin + down * cos) * half) * pixel;
    if (Math.abs(fromY) > reach) return;
    const wide = Math.sqrt(reach * reach - fromY * fromY) * half, end = Math.min(row.length, Math.ceil(middleX + wide - left));
    for (let i = Math.max(0, Math.floor(middleX - wide - left)); i < end; i++) row[i]! += whiteAt((left + i + 0.5 - middleX) * pixel, fromY);
  };
  for (let i = 0; i < specks.length; i += 4) {
    const radius = specks[i + 2]!, white = specks[i + 3]!;
    eachNear(specks[i]!, specks[i + 1]!, radius + pixel, (fromX, fromY) => white * (1 - smooth(radius - pixel * 0.5, radius + pixel * 0.8, length(fromX, fromY))));
  }
  for (const [x, down, radius, flat, start] of hairs as readonly (readonly [number, number, number, number, number])[]) {
    eachNear(x, down, radius + pixel * 2 + 0.01, (screenX, screenY) => {
      const [fromX, fromY] = [screenX * cos + screenY * sin, screenY * cos - screenX * sin];
      const turned = Math.abs(((Math.atan2(fromY, fromX) / 6.2832 + start + 1) % 1) - 0.5) * 2;
      return 0.7 * (1 - smooth(0.002, 0.002 + pixel * 1.4, Math.abs(length(fromX, fromY * flat) - radius))) * (1 - smooth(0.3, 0.42, turned));
    });
  }
  for (const [x, number] of scratches) {
    // The pixels of this row that can be next to it.
    const reach = 0.014 + pixel * 2, fromY = y + 0.5 - place.middleY, startX = ((left + 0.5 - place.middleX) * cos + fromY * sin) * pixel - x, step = cos * pixel;
    let from = 0, end = row.length;
    if (Math.abs(step) * row.length > 1e-9) {
      const [one, other] = [(-reach - startX) / step, (reach - startX) / step];
      from = Math.max(0, Math.floor(Math.min(one, other)));
      end = Math.min(end, Math.ceil(Math.max(one, other)));
    } else if (Math.abs(startX) > reach) continue;
    for (let i = from; i < end; i++) {
      const along = (fromY * cos - (left + i + 0.5 - place.middleX) * sin) * pixel;
      const line = 1 - smooth(0.001, 0.001 + pixel * 1.3, Math.abs(startX + i * step - 0.012 * hills(along * 1.4, number, seed + 51)));
      row[i]! += 0.45 * line * smooth(0.5, 0.72, hills(along * 1.3 + number * 9, 2, seed + 52));
    }
  }
}

/** One color with its share of dots, from 0 to 1 in place. */
function dotted(color: Float64Array, x: number, y: number, pitch: number, soft: number, stays: number, ink?: Rgb): void {
  const red = color[0]!, green = color[1]!, blue = color[2]!, lightness = 0.299 * red + 0.587 * green + 0.114 * blue;
  const across = (x + y) * 0.70711 / pitch, down = (y - x) * 0.70711 / pitch;
  // How far from the middle of the cell, from 0 to 1.
  const u = 2 * Math.abs(across - Math.floor(across) - 0.5), v = 2 * Math.abs(down - Math.floor(down) - 0.5);
  const away = 0.5 * (u * u * (3 - 2 * u) + v * v * (3 - 2 * v));
  // The share of a cell that is ink goes by the light.
  const share = 1 - clamp(0.05 + lightness * 1.02);
  const inked = (1 - smooth(share - soft, share + soft, away)) * smooth(0, 0.08, share);
  if (ink) {
    // One ink on paper. What shows of the photo between small dots has its color, too.
    color[0] = mix(mix(0.99, ink[0], 0.12), ink[0], inked);
    color[1] = mix(mix(0.97, ink[1], 0.12), ink[1], inked);
    color[2] = mix(mix(0.91, ink[2], 0.12), ink[2], inked);
    return;
  }
  const strongest = Math.max(red, green, blue, 0.001);
  // Next to black, the color is only noise.
  const vivid = smooth(0.03, 0.2, strongest);
  const pure = (value: number, grey: number) => mix(grey, (value / strongest) * (0.3 + (0.7 * value) / strongest), vivid);
  const [pureRed, pureGreen, pureBlue] = [pure(red, 0.42), pure(green, 0.4), pure(blue, 0.44)];
  color[0] = mix(mix(mix(0.99, pureRed, 0.42), pureRed * 0.5, inked), red, stays);
  color[1] = mix(mix(mix(0.97, pureGreen, 0.42), pureGreen * 0.42, inked), green, stays);
  color[2] = mix(mix(mix(0.91, pureBlue, 0.42), pureBlue * 0.5, inked), blue, stays);
}

const INKS: EffectTones = [[0.13, 0.08, 0.36], [0.86, 0.29, 0.46], [1, 0.9, 0.74]];
function inTwoColors(color: Float64Array, [dark, middle, pale]: EffectTones = INKS): void {
  const lightness = 0.299 * color[0]! + 0.587 * color[1]! + 0.114 * color[2]!, curved = lightness + 0.5 * lightness * (1 - lightness) ** 2; // More room between dark tones, for dark skin.
  const [from, to, part] = curved < 0.5 ? [dark, middle, curved * 2] : [middle, pale, curved * 2 - 1];
  for (let i = 0; i < 3; i++) color[i] = mix(from[i]!, to[i]!, part);
}

/** How many colors a soft copy has along each side. */
export const SOFT_SIDE = 24;

/** A photo blurred to very few colors, for the glow: `SOFT_SIDE` rows of as many, with 4 values each. Bright places count more than dark ones. */
export function softCopyOf({ width, height, pixels }: Thumbnail): Uint8ClampedArray<ArrayBuffer> {
  const sums = new Float64Array(SOFT_SIDE * SOFT_SIDE * 3), next = new Float64Array(sums.length);
  for (let row = 0; row < SOFT_SIDE; row++) for (let column = 0; column < SOFT_SIDE; column++) {
    const [fromX, fromY] = [(column * width) / SOFT_SIDE, (row * height) / SOFT_SIDE];
    const endX = Math.max(Math.floor(fromX) + 1, Math.floor(fromX + width / SOFT_SIDE)), endY = Math.max(Math.floor(fromY) + 1, Math.floor(fromY + height / SOFT_SIDE));
    let count = 0;
    const at = (row * SOFT_SIDE + column) * 3;
    for (let y = Math.floor(fromY); y < endY; y++) for (let x = Math.floor(fromX); x < endX; x++, count++) {
      const from = (y * width + x) * 4, seen = pixels[from + 3]! / 255;
      for (let c = 0; c < 3; c++) sums[at + c]! += (pixels[from + c]! * seen) ** 4;
    }
    for (let c = 0; c < 3; c++) sums[at + c]! /= count;
  }
  const soft = new Uint8ClampedArray(SOFT_SIDE * SOFT_SIDE * 4).fill(255);
  const inside = (value: number) => Math.max(0, Math.min(SOFT_SIDE - 1, value));
  for (let i = 0; i < next.length; i++) {
    const cell = Math.floor(i / 3), [column, row] = [cell % SOFT_SIDE, Math.floor(cell / SOFT_SIDE)];
    for (let y = -1; y < 2; y++) for (let x = -1; x < 2; x++) next[i]! += ((2 - Math.abs(x)) * (2 - Math.abs(y)) * sums[(inside(row + y) * SOFT_SIDE + inside(column + x)) * 3 + (i % 3)]!) / 16;
    soft[cell * 4 + (i % 3)] = next[i]! ** 0.25;
  }
  return soft;
}

/** What the glow needs to know of the photo around a place. */
export interface Surroundings {
  /** Of the whole photo, from `softCopyOf`. */
  readonly soft: Uint8ClampedArray;
  /** The part of the photo that shows: x, y, width and height, each as a share of the whole. */
  readonly part: readonly [number, number, number, number];
}

/** The four weights with which a value between two others follows them and their neighbours without a kink. */
const weights = (t: number): readonly [number, number, number, number] => [(1 - t) ** 3 / 6, (3 * t * t * t - 6 * t * t + 4) / 6, (-3 * t * t * t + 3 * t * t + 3 * t + 1) / 6, (t * t * t) / 6];

function nearIn({ soft, part: [left, top, width, height] }: Surroundings, across: number, down: number): Rgb {
  const x = (left + across * width) * SOFT_SIDE - 0.5, y = (top + down * height) * SOFT_SIDE - 0.5, column = Math.floor(x), row = Math.floor(y);
  const near: [number, number, number] = [0, 0, 0], ofColumns = weights(x - column), ofRows = weights(y - row);
  for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
    const at = (Math.max(0, Math.min(SOFT_SIDE - 1, row + j - 1)) * SOFT_SIDE + Math.max(0, Math.min(SOFT_SIDE - 1, column + i - 1))) * 4, weight = (ofRows[j]! * ofColumns[i]!) / 255;
    for (let c = 0; c < 3; c++) near[c]! += weight * soft[at + c]!;
  }
  return near;
}

function veilAt(veil: Veil, { kind, strength, seed, tones }: PhotoEffect, spot: Spot, lights: readonly SoftLight[], around: Surroundings | undefined): void {
  veil.fill(1, 0, 3).fill(0, 3);
  // Four ways to turn or mirror what falls in from one side.
  const x = numberAt(1, 0, seed) < 0.5 ? -spot.x : spot.x, y = numberAt(2, 0, seed) < 0.5 ? -spot.y : spot.y;
  switch (kind) {
    case "warm-light": warmLight(veil, x, y, spot, tones); break;
    case "pink-light": pinkLight(veil, x, y, spot, tones); break;
    case "leaves": leaves(veil, x, y, spot); break;
    case "rainbow": rainbow(veil, x, y, spot); break;
    case "soft-lights": softLights(veil, spot, lights); break;
    case "old-paper": oldPaper(veil, spot); break;
    case "dust": fadeForDust(veil); break;
    case "glow": if (around) glow(veil, nearIn(around, (spot.x / spot.halfWidth + 1) / 2, (spot.y / spot.halfHeight + 1) / 2), tones);
  }
  for (let i = 0; i < 3; i++) {
    veil[i] = mix(1, veil[i]!, strength);
    veil[i + 3]! *= strength;
  }
}

/** Everything that changes in the pixels of a photo. */
export interface PhotoChanges {
  readonly amounts?: AdjustmentAmounts | undefined;
  readonly effect?: PhotoEffect | undefined;
  /** Without it, a glow does nothing. */
  readonly around?: Surroundings | undefined;
}

/** `adjustPixels` and `addEffect` in the order of the renderer's shader. A glow comes first, as in a lens. */
export function changePhoto(pixels: Uint8ClampedArray, width: number, left: number, top: number, { amounts, effect, around }: PhotoChanges, place: PhotoPlace): void {
  const isGlow = effect?.kind === "glow";
  if (isGlow && around) addEffect(pixels, width, left, top, effect, place, around);
  if (amounts) adjustPixels(pixels, width, left, top, amounts, place);
  if (effect && !isGlow) addEffect(pixels, width, left, top, effect, place);
}

/** Points of the veil's grid along half a short side. Paper has fine fibres, and round lights have an edge. */
const GRID: Partial<Record<PhotoEffectKind, number>> = { "old-paper": 90, "soft-lights": 70, leaves: 48, rainbow: 48, "warm-light": 48, "pink-light": 48, glow: 48, dust: 1 };

/**
 * Lays the effect over straight RGBA pixels, `left` and `top` say
 * where they are in the picture, so it can be done in parts. The renderer has the same steps in its shader (`EFFECTS` in photo-effects.ts). A check compares them.
 */
export function addEffect(pixels: Uint8ClampedArray, width: number, left: number, top: number, effect: PhotoEffect, place: PhotoPlace, around?: Surroundings): void {
  const { kind, strength, seed, tones } = effect;
  const half = Math.min(place.halfWidth, place.halfHeight), pixel = 1 / half, speck = place.speckPx * pixel, [cos, sin] = place.turn;
  const spot: Spot = { x: 0, y: 0, halfWidth: place.halfWidth * pixel, halfHeight: place.halfHeight * pixel, pixel, seed };
  const isVeil = kind !== "dots" && kind !== "two-colors";
  const lights = kind === "soft-lights" ? softLightsOf(spot, tones) : [];
  const dust = kind === "dust" ? dustOf(spot, roomForDust(2 / speck)) : undefined;
  const paled = kind === "old-paper" ? 0.3 * strength : 0;
  const pitch = Math.max(0.034, speck * 5), soft = clamp(1.1 * pixel / pitch) + 0.05, stays = 0.45 * smooth(0.034, 0.07, pitch);
  const color = new Float64Array(3);
  const goTo = (x: number, y: number) => {
    const [fromX, fromY] = [(x - place.middleX) * pixel, (y - place.middleY) * pixel];
    spot.x = fromX * cos + fromY * sin;
    spot.y = fromY * cos - fromX * sin;
  };
  // The points of the grid are at whole multiples of its step in the picture, so that all parts have the same.
  const step = Math.max(1, Math.round(half / (GRID[kind] ?? 1))), firstColumn = Math.floor(left / step), columns = isVeil ? Math.floor((left + width - 1) / step) - firstColumn + 2 : 0;
  const lines = [new Float64Array(columns * 6), new Float64Array(columns * 6)] as [Float64Array, Float64Array], veil = new Float64Array(6);
  let lineAt = NaN;
  const fillLine = (line: Float64Array, y: number) => {
    for (let i = 0; i < columns; i++) {
      goTo((firstColumn + i) * step + 0.5, y * step + 0.5);
      veilAt(veil, effect, spot, lights, around);
      line.set(veil, i * 6);
    }
  };
  const line = new Float64Array(columns * 6), white = new Float64Array(dust ? width : 0);
  for (let y = top, i = 0; i < pixels.length; y++) {
    if (isVeil) {
      const next = Math.floor(y / step), below = y / step - next;
      if (next !== lineAt) {
        if (next === lineAt + 1) lines.reverse();
        else fillLine(lines[0], next);
        fillLine(lines[1], next + 1);
        lineAt = next;
      }
      const [above, under] = lines;
      for (let k = 0; k < line.length; k++) line[k] = above[k]! + (under[k]! - above[k]!) * below;
    }
    if (dust) addDust(white.fill(0), dust, left, y, spot, place);
    for (let x = left; x < left + width; x++, i += 4) {
      if (pixels[i + 3] === 0) continue;
      const rounding = roundingAt(x, y);
      let red = pixels[i]!, green = pixels[i + 1]!, blue = pixels[i + 2]!;
      if (isVeil) {
        const column = Math.floor(x / step), across = x / step - column, at = (column - firstColumn) * 6;
        if (paled > 0) {
          const grey = (0.299 * red + 0.587 * green + 0.114 * blue) * paled;
          red = red * (1 - paled) + grey;
          green = green * (1 - paled) + grey;
          blue = blue * (1 - paled) + grey;
        }
        red = red * (line[at]! + (line[at + 6]! - line[at]!) * across) + 255 * (line[at + 3]! + (line[at + 9]! - line[at + 3]!) * across);
        green = green * (line[at + 1]! + (line[at + 7]! - line[at + 1]!) * across) + 255 * (line[at + 4]! + (line[at + 10]! - line[at + 4]!) * across);
        blue = blue * (line[at + 2]! + (line[at + 8]! - line[at + 2]!) * across) + 255 * (line[at + 5]! + (line[at + 11]! - line[at + 5]!) * across);
        if (dust && white[x - left]! > 0) {
          const much = Math.min(0.92, white[x - left]!) * strength;
          red += (255 - red) * much * WHITE_DUST[0];
          green += (255 - green) * much * WHITE_DUST[1];
          blue += (255 - blue) * much * WHITE_DUST[2];
        }
      } else {
        color[0] = red / 255;
        color[1] = green / 255;
        color[2] = blue / 255;
        if (kind === "dots") {
          goTo(x + 0.5, y + 0.5);
          dotted(color, spot.x, spot.y, pitch, soft, stays, tones?.[1]);
        } else inTwoColors(color, tones);
        red += (color[0] * 255 - red) * strength;
        green += (color[1] * 255 - green) * strength;
        blue += (color[2] * 255 - blue) * strength;
      }
      pixels[i] = red + rounding;
      pixels[i + 1] = green + rounding;
      pixels[i + 2] = blue + rounding;
    }
  }
}

/** From 0.2 to 1: a small photo in the collage has less dust, or that would hide what is in it. `shortSide` is counted in specks of grain, so the saved picture has as much as the screen. */
export const roomForDust = (shortSide: number): number => mix(0.2, 1, smooth(120, 700, shortSide));
