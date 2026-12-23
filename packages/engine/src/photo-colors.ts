import type { Color, LinearGradientBackground, MeshBackground } from "./background.ts";
import { oklabFromSrgb, srgbFromOklab } from "./oklab.ts";
import type { Oklab } from "./oklab.ts";

/** A small decoded copy of a photo: straight RGBA bytes, four per pixel, row by row. */
export interface Thumbnail {
  readonly width: number;
  readonly height: number;
  readonly pixels: Uint8Array | Uint8ClampedArray;
}

export interface PhotoColor {
  readonly color: Color;
  /** The share of the photos' visible pixels closest to this color. Shares add up to 1. */
  readonly share: number;
}

const maxColors = 6;
const sampleBudget = 60_000;
/** Colors closer than this in OKLab look like the same color. */
const sameColorDistance = 0.07;

/**
 * The main colors of the photos, most common first: up to six, none when nothing is visible.
 * The order of the photos doesn't matter. Pure, so it can run in a worker.
 */
export function photoColors(thumbnails: readonly Thumbnail[]): PhotoColor[] {
  const shades = photoShades(thumbnails);
  const centers = spreadOutCenters(shades);
  // Settle each center in the middle of the shades around it.
  for (let round = 0; round < 6; round++) moveToMiddle(centers, shades);
  mergeSameColors(centers);

  const counts = new Float64Array(centers.length);
  let total = 0;
  for (const shade of shades) {
    counts[nearest(centers, shade.lab)]! += shade.count;
    total += shade.count;
  }
  return centers
    .map(({ lab }, i) => ({ color: roundedColor(lab), share: counts[i]! / total }))
    .filter(({ share }) => share > 0)
    .sort((one, other) => other.share - one.share);
}

interface Shade {
  readonly lab: Oklab;
  readonly count: number;
  /** count, raised for colorful shades: a red coat matters more than the grey street around it. */
  readonly weight: number;
}

/** Counts sampled pixels in a 32 × 32 × 32 RGB grid. Whole-number sums make photo order irrelevant. */
function photoShades(thumbnails: readonly Thumbnail[]): Shade[] {
  // Four values per grid cell: count, then the sums of red, green and blue.
  const cells = new Uint32Array(32 ** 3 * 4);
  const samplesPerSide = Math.max(2, Math.min(64, Math.floor(Math.sqrt(sampleBudget / thumbnails.length))));
  for (const { width, height, pixels } of thumbnails) {
    if (!(width >= 1 && height >= 1 && pixels.length >= width * height * 4)) continue;
    const columns = Math.min(samplesPerSide, width);
    const rows = Math.min(samplesPerSide, height);
    for (let row = 0; row < rows; row++) {
      const rowStart = Math.floor(((row + 0.5) * height) / rows) * width;
      for (let column = 0; column < columns; column++) {
        const pixel = (rowStart + Math.floor(((column + 0.5) * width) / columns)) * 4;
        if (pixels[pixel + 3]! < 128) continue;
        const red = pixels[pixel]!;
        const green = pixels[pixel + 1]!;
        const blue = pixels[pixel + 2]!;
        const cell = (((red >> 3) << 10) | ((green >> 3) << 5) | (blue >> 3)) * 4;
        cells[cell]!++;
        cells[cell + 1]! += red;
        cells[cell + 2]! += green;
        cells[cell + 3]! += blue;
      }
    }
  }
  const shades: Shade[] = [];
  for (let cell = 0; cell < cells.length; cell += 4) {
    const count = cells[cell]!;
    if (count === 0) continue;
    const scale = 1 / (count * 255);
    const lab = oklabFromSrgb(cells[cell + 1]! * scale, cells[cell + 2]! * scale, cells[cell + 3]! * scale);
    shades.push({ lab, count, weight: count * (0.02 + chromaOf(lab)) });
  }
  return shades;
}

interface Center {
  lab: Oklab;
  weight: number;
}

/** Starts at the heaviest shade, then keeps adding the one that is both heavy and far from the rest. */
function spreadOutCenters(shades: readonly Shade[]): Center[] {
  const centers: Center[] = [];
  const farness = new Float64Array(shades.length).fill(1);
  while (centers.length < maxColors) {
    let best: Shade | undefined;
    let bestScore = 0;
    shades.forEach((shade, i) => {
      const score = shade.weight * farness[i]!;
      if (score > bestScore) {
        best = shade;
        bestScore = score;
      }
    });
    if (!best) break;
    const { lab } = best;
    centers.push({ lab, weight: 0 });
    shades.forEach((shade, i) => {
      const away = distanceSquared(shade.lab, lab);
      farness[i] = centers.length === 1 ? away : Math.min(farness[i]!, away);
    });
  }
  return centers;
}

function moveToMiddle(centers: Center[], shades: readonly Shade[]): void {
  const sums = centers.map(() => [0, 0, 0, 0] as [number, number, number, number]);
  for (const { lab, weight } of shades) {
    const sum = sums[nearest(centers, lab)]!;
    sum[0] += lab[0] * weight;
    sum[1] += lab[1] * weight;
    sum[2] += lab[2] * weight;
    sum[3] += weight;
  }
  sums.forEach(([lightness, a, b, weight], i) => {
    if (weight > 0) centers[i] = { lab: [lightness / weight, a / weight, b / weight], weight };
  });
}

function mergeSameColors(centers: Center[]): void {
  for (let i = 0; i < centers.length; i++) {
    for (let j = centers.length - 1; j > i; j--) {
      const one = centers[i]!;
      const other = centers[j]!;
      if (distanceSquared(one.lab, other.lab) >= sameColorDistance ** 2) continue;
      const weight = one.weight + other.weight;
      const mean = (part: 0 | 1 | 2) => (one.lab[part] * one.weight + other.lab[part] * other.weight) / weight;
      if (weight > 0) centers[i] = { lab: [mean(0), mean(1), mean(2)], weight };
      centers.splice(j, 1);
      j = centers.length;
    }
  }
}

function nearest(centers: readonly Center[], lab: Oklab): number {
  let best = 0;
  let bestDistance = Infinity;
  for (let i = 0; i < centers.length; i++) {
    const distance = distanceSquared(centers[i]!.lab, lab);
    if (distance < bestDistance) {
      best = i;
      bestDistance = distance;
    }
  }
  return best;
}

function distanceSquared(one: Oklab, other: Oklab): number {
  return (one[0] - other[0]) ** 2 + (one[1] - other[1]) ** 2 + (one[2] - other[2]) ** 2;
}

function chromaOf(lab: Oklab): number {
  return Math.hypot(lab[1], lab[2]);
}

/** Whole bytes, so tiny floating point differences between browsers don't show. */
function roundedColor(lab: Oklab): Color {
  const [red, green, blue] = srgbFromOklab(lab);
  return [Math.round(red * 255) / 255, Math.round(green * 255) / 255, Math.round(blue * 255) / 255, 1];
}

/** What a background takes from a photo color. tone() sets the lightness. */
interface Tint {
  readonly hue: number;
  readonly chroma: number;
}

/** Warm off-white, for when the photos have no color of their own to offer. */
const emptyTint: Tint = { hue: 1.4, chroma: 0.015 };

/** The photos' two strongest hues, or two tones of one. */
export function photoGradient(colors: readonly PhotoColor[]): LinearGradientBackground {
  const [first, second] = strongestTints(colors);
  const dark = photosAreDark(colors);
  const from = tone(first, dark ? 0.36 : 0.88);
  const to = tone(second, dark ? 0.2 : 0.74);
  // Clear, far-apart hues meet in a pale or dark band. Mixing them would add hues the photos lack.
  const farApart = hueGap(first, second) > 1.75 && Math.min(first.chroma, second.chroma) > 0.02;
  const middle = farApart ? [{ position: 0.5, color: tone({ hue: 0, chroma: 0 }, dark ? 0.24 : 0.91) }] : [];
  return {
    kind: "linear-gradient",
    angle: 155,
    stops: [{ position: 0, color: from }, ...middle, { position: 1, color: to }],
    grain: 0,
  };
}

/** Up to four of the photos' hues, one near each corner. */
export function photoMesh(colors: readonly PhotoColor[]): MeshBackground {
  const tints = strongestTints(colors);
  const lightness = photosAreDark(colors) ? [0.36, 0.28, 0.18, 0.24] : [0.92, 0.84, 0.74, 0.82];
  const corners = [[0.1, -0.1], [1.1, 0.2], [0.8, 1.1], [-0.1, 0.8]] as const;
  return {
    kind: "mesh",
    points: corners.map(([x, y], i) => ({ x, y, color: tone(tints[i % tints.length]!, lightness[i]!) })),
    grain: 0,
  };
}

/** Two to four tints, strongest first. Colorful photo colors win over common grey ones. */
function strongestTints(colors: readonly PhotoColor[]): [Tint, Tint, ...Tint[]] {
  const tints = colors
    .map(({ color, share }) => {
      const [, a, b] = oklabFromSrgb(color[0], color[1], color[2]);
      const chroma = Math.hypot(a, b);
      return { hue: Math.atan2(b, a), chroma, strength: share * (0.03 + chroma) };
    })
    .sort((one, other) => other.strength - one.strength);
  const strongest = tints[0] ?? { ...emptyTint, strength: 1 };
  // Faint colors would only look like dirt next to the strongest one.
  const kept = tints.filter(({ strength, chroma }) => strength >= strongest.strength * 0.12 && chroma >= strongest.chroma * 0.3);
  return [kept[0] ?? strongest, kept[1] ?? strongest, ...kept.slice(2, 4)];
}

/** Calm enough to stay behind the photos; dark tones need less chroma to look as calm. */
function tone({ hue, chroma }: Tint, lightness: number): Color {
  const shown = Math.min(chroma, lightness * 0.1);
  return roundedColor([lightness, shown * Math.cos(hue), shown * Math.sin(hue)]);
}

function hueGap(one: Tint, other: Tint): number {
  const gap = Math.abs(one.hue - other.hue);
  return Math.min(gap, Math.PI * 2 - gap);
}

/** The limit lies between a real evening photo under a blue sky, 0.36, and dim daylight and stadium ones, 0.45. */
function photosAreDark(colors: readonly PhotoColor[]): boolean {
  const lightness = colors.reduce((sum, { color, share }) => sum + oklabFromSrgb(color[0], color[1], color[2])[0] * share, 0);
  return colors.length > 0 && lightness < 0.4;
}
