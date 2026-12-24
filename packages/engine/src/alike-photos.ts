import type { Thumbnail } from "./photo-colors.ts";

/** Two photos count as alike when the part that both show is this similar. 1 is the same picture. */
const ALIKE = 0.82;
/** And when this much of their colors is the same. Looking for the part that both show takes long, so this comes first. */
const SAME_COLORS = 0.3;
/** Both must show this much of the smaller one. */
const SHARED = 0.5;
/** For each photo, only this many with the most similar colors are compared. */
const MOST_COMPARED = 16;
/** Longest sides of the copies: the small one finds where two photos could show the same, the other one tells whether they do. */
const [COARSE, FINE] = [8, 24];
/** From half as large to twice as large: someone went closer, or zoomed. */
const SCALES = Array.from({ length: 7 }, (_, i) => 2 ** ((i - 3) / 3));
/** So many of the best places are looked at again. */
const MOST_PLACES = 2;
/** Below this it can't become alike there, however closely it's looked at. */
const PROMISING = 0.6;
/** A part with less in it, like the sky, looks the same in photos of anything. */
const LEAST_CONTRAST = 150;
/** Of colors that are counted: brightness, blue to red, and purple to green. */
const [LIGHTS, HUES] = [4, 4];
/** Colors are counted as if every photo was about this bright, because the next moment is often a little darker. Very dark ones only partly: there, colors are noise. */
const [USUAL_LIGHTNESS, DARKEST] = [110, 30];

/** Brightness, blue to red, and purple to green, one after the other. */
interface RoughPicture {
  readonly width: number;
  readonly height: number;
  readonly values: Float32Array;
}

interface RoughPhoto {
  readonly coarse: RoughPicture;
  readonly fine: RoughPicture;
  /** How much of the photo has each color. */
  readonly colors: Float32Array;
}

/** The part of one photo in another: how large it is there, and where its middle is. */
interface Place {
  readonly scale: number;
  readonly x: number;
  readonly y: number;
  readonly likeness: number;
}

/**
 * Finds photos of the same thing, taken a moment later, from a little closer or cut in another way. For each photo, one after the
 * other, it gives the earlier ones that it looks like. When in doubt, photos count as different. It takes long, so it's for a worker.
 * The first `knownCount` photos were compared with each other before, and it starts after them.
 */
export function* alikePhotos(samples: readonly Thumbnail[], knownCount = 0): Generator<readonly number[], void> {
  const photos = samples.map(roughPhoto);
  for (let i = knownCount; i < photos.length; i++) {
    const photo = photos[i]!;
    const candidates: { readonly other: number; readonly sameColors: number }[] = [];
    for (let other = 0; other < i; other++) {
      const sameColors = sameColorsIn(photo, photos[other]!);
      if (sameColors >= SAME_COLORS) candidates.push({ other, sameColors });
    }
    candidates.sort((one, next) => next.sameColors - one.sameColors);
    yield candidates.slice(0, MOST_COMPARED).flatMap(({ other }) => (likeness(photo, photos[other]!) >= ALIKE ? [other] : []));
  }
}

function roughPhoto(sample: Thumbnail): RoughPhoto {
  const { width, height, pixels } = sample;
  const colors = new Float32Array(LIGHTS * HUES * HUES);
  let lightness = 0;
  for (let at = 0; at < width * height * 4; at += 4) lightness += channelsOf(pixels, at)[0] / (width * height);
  const exposure = USUAL_LIGHTNESS / Math.max(DARKEST, lightness);
  for (let at = 0; at < width * height * 4; at += 4) {
    const [light, blueToRed, purpleToGreen] = channelsOf(pixels, at).map((value) => value * exposure) as [number, number, number];
    const step = (value: number, size: number) => Math.min(HUES - 1, Math.max(0, Math.floor(value / size + HUES / 2)));
    const kind = (Math.min(LIGHTS - 1, Math.floor((light * LIGHTS) / 256)) * HUES + step(blueToRed, 48)) * HUES + step(purpleToGreen, 32);
    colors[kind]! += 1 / (width * height);
  }
  return { coarse: roughPicture(sample, COARSE), fine: roughPicture(sample, FINE), colors };
}

function channelsOf(pixels: Thumbnail["pixels"], at: number): [number, number, number] {
  const [red, green, blue] = [pixels[at]!, pixels[at + 1]!, pixels[at + 2]!];
  return [(red + green + blue) / 3, red - blue, green - (red + blue) / 2];
}

/** A smaller copy, each value the average of what it stands for. */
function roughPicture({ width, height, pixels }: Thumbnail, longestSide: number): RoughPicture {
  const scale = Math.min(1, longestSide / Math.max(width, height));
  const [across, down] = [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))];
  const values = new Float32Array(across * down * 3);
  const counts = new Float32Array(across * down);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const to = Math.floor((y * down) / height) * across + Math.floor((x * across) / width);
      channelsOf(pixels, (y * width + x) * 4).forEach((value, i) => (values[to * 3 + i]! += value));
      counts[to]!++;
    }
  }
  return { width: across, height: down, values: values.map((value, i) => value / counts[Math.floor(i / 3)]!) };
}

function sameColorsIn(one: RoughPhoto, other: RoughPhoto): number {
  let same = 0;
  for (let i = 0; i < one.colors.length; i++) same += Math.min(one.colors[i]!, other.colors[i]!);
  return same;
}

/** Slides one photo over the other in many sizes and gives how similar both are where they fit best. */
function likeness(one: RoughPhoto, other: RoughPhoto): number {
  const places: Place[] = [];
  for (const scale of SCALES) {
    let best: Place | undefined;
    for (let y = 0; y <= other.coarse.height; y++) {
      for (let x = 0; x <= other.coarse.width; x++) {
        const found = likenessAt(one.coarse, other.coarse, scale, x, y, 1);
        if (found > (best?.likeness ?? PROMISING)) best = { scale, x, y, likeness: found };
      }
    }
    if (best) places.push(best);
  }
  places.sort((a, b) => b.likeness - a.likeness);
  const finer = other.fine.width / other.coarse.width;
  return Math.max(0, ...places.slice(0, MOST_PLACES).map(({ scale, x, y }) => {
    let best: Place = { scale, x: x * finer, y: y * finer, likeness: 0 };
    for (let [step, stretch] = [1, 0.07]; step > 0.2; step /= 2, stretch /= 2) {
      const from = best;
      for (const zoom of [1 - stretch, 1, 1 + stretch]) {
        for (const down of [-step, 0, step]) {
          for (const right of [-step, 0, step]) {
            const next = { scale: from.scale * zoom, x: from.x + right, y: from.y + down };
            const found = likenessAt(one.fine, other.fine, next.scale, next.x, next.y, 2);
            if (found > best.likeness) best = { ...next, likeness: found };
          }
        }
      }
    }
    return best.likeness;
  }));
}

/** From -1 to 1, however bright or colorful each photo is as a whole. 0 when they share too little. */
function likenessAt(one: RoughPicture, other: RoughPicture, scale: number, middleX: number, middleY: number, step: number): number {
  const [startX, startY] = [middleX - ((one.width - 1) / 2) * scale - 0.5, middleY - ((one.height - 1) / 2) * scale - 0.5];
  const count = countInside(startX, scale, one.width, step, other.width) * countInside(startY, scale, one.height, step, other.height);
  const smaller = Math.min(one.width * one.height, (other.width * other.height) / scale ** 2) / step ** 2;
  if (count === 0 || count < smaller * SHARED) return 0;
  let [oneLight, oneRed, oneGreen, otherLight, otherRed, otherGreen] = [0, 0, 0, 0, 0, 0];
  let [ofOne, ofOther, ofBoth] = [0, 0, 0];
  for (let y = step >> 1; y < one.height; y += step) {
    const otherY = Math.round(startY + y * scale);
    if (otherY < 0 || otherY >= other.height) continue;
    for (let x = step >> 1; x < one.width; x += step) {
      const otherX = Math.round(startX + x * scale);
      if (otherX < 0 || otherX >= other.width) continue;
      const at = (y * one.width + x) * 3;
      const otherAt = (otherY * other.width + otherX) * 3;
      const a = one.values[at]!;
      const b = one.values[at + 1]!;
      const c = one.values[at + 2]!;
      const d = other.values[otherAt]!;
      const e = other.values[otherAt + 1]!;
      const f = other.values[otherAt + 2]!;
      oneLight += a;
      oneRed += b;
      oneGreen += c;
      otherLight += d;
      otherRed += e;
      otherGreen += f;
      ofOne += a * a + b * b + c * c;
      ofOther += d * d + e * e + f * f;
      ofBoth += a * d + b * e + c * f;
    }
  }
  const contrast = ofOne - (oneLight ** 2 + oneRed ** 2 + oneGreen ** 2) / count;
  const otherContrast = ofOther - (otherLight ** 2 + otherRed ** 2 + otherGreen ** 2) / count;
  if (Math.min(contrast, otherContrast) < LEAST_CONTRAST * count) return 0;
  return (ofBoth - (oneLight * otherLight + oneRed * otherRed + oneGreen * otherGreen) / count) / Math.sqrt(contrast * otherContrast);
}

/** How many of the points in a row are also in the other photo. */
function countInside(start: number, scale: number, size: number, step: number, otherSize: number): number {
  let count = 0;
  for (let at = step >> 1; at < size; at += step) {
    const other = Math.round(start + at * scale);
    if (other >= 0 && other < otherSize) count++;
  }
  return count;
}
