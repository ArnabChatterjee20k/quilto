import type { Thumbnail } from "./photo-colors.ts";

/** Two photos count as alike when the part that both show is this similar, once it lies exactly over each other. 1 is the same picture. */
const ALIKE = 0.72;
/** With this much they are nearly the same picture, taken a moment later. Two people before the same wall are alike, but not that alike. */
export const NEARLY_SAME = 0.9;
/** So much of that is about small differences. A bright sky above something dark is the same in photos of many places, but not what is in it. */
const DETAILS = 0.4;
/** Only photos that are this similar where they fit best are laid exactly over each other. */
const WORTH_LAYING_OVER = 0.7;
/** Photos also count as alike only when this much of their colors is the same. Looking for the part that both show takes long, so this comes first. */
const SAME_COLORS = 0.3;
/** Both must show this much of the smaller one. */
const SHARED = 0.5;
/** Laid exactly over each other, they can come to share a little less. */
const SHARED_WHEN_LAID_OVER = 0.4;
/** For each photo, only this many with the most similar colors are compared. */
const MOST_COMPARED = 16;
/** Longest sides of the copies: the small one finds where two photos could show the same, the other one tells whether they do. */
const [COARSE, FINE] = [8, 24];
/** From half as large to twice as large: someone went closer, or zoomed. */
const SCALES = Array.from({ length: 7 }, (_, i) => 2 ** ((i - 3) / 3));
/** To lie over each other, a photo may be stretched to one side by this much. With more, one tower becomes another. */
const MOST_STRETCHED = 1.2;
/** Small differences are those from what is around, up to this far away in the larger copy. */
const AROUND = 2;
/** Laying one photo over the other stops after so many steps, or when one brings less than this. */
const [MOST_STEPS, LEAST_GAIN] = [6, 0.002];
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

/** An earlier photo that looks like this one. */
export interface AlikePhoto {
  readonly other: number;
  /** From 0 to 1. `NEARLY_SAME` tells more. */
  readonly likeness: number;
}

/** Brightness, blue to red, and purple to green, one after the other. */
interface RoughPicture {
  readonly width: number;
  readonly height: number;
  readonly values: Float32Array;
}

interface RoughPhoto {
  readonly coarse: RoughPicture;
  readonly fine: RoughPicture;
  /** How `fine` differs from what is around each point. */
  readonly details: RoughPicture;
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

/** Where a point of one photo is in the other, counted from the middle of the first one. It can be turned and leaning, as when someone moved a little. */
type Warp = readonly [x: number, y: number, xAcross: number, xDown: number, yAcross: number, yDown: number];

/**
 * Finds photos of the same thing, taken a moment later, from a little closer or cut in another way. For each photo, one after the
 * other, it gives the earlier ones that it looks like. When in doubt, photos count as different. It takes long, so it's for a worker.
 * The first `knownCount` photos were compared with each other before, and it starts after them.
 */
export function* alikePhotos(samples: readonly Thumbnail[], knownCount = 0): Generator<readonly AlikePhoto[], void> {
  const photos = samples.map(roughPhoto);
  for (let i = knownCount; i < photos.length; i++) {
    const photo = photos[i]!;
    const candidates: { readonly other: number; readonly sameColors: number }[] = [];
    for (let other = 0; other < i; other++) {
      const sameColors = sameColorsIn(photo, photos[other]!);
      if (sameColors >= SAME_COLORS) candidates.push({ other, sameColors });
    }
    candidates.sort((one, next) => next.sameColors - one.sameColors);
    yield candidates.slice(0, MOST_COMPARED).flatMap(({ other }) => {
      const likeness = likenessOf(photo, photos[other]!);
      return likeness >= ALIKE ? [{ other, likeness }] : [];
    });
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
  const fine = roughPicture(sample, FINE);
  return { coarse: roughPicture(sample, COARSE), fine, details: detailsOf(fine), colors };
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

function detailsOf({ width, height, values }: RoughPicture): RoughPicture {
  const details = new Float32Array(values.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [left, right, top, bottom] = [Math.max(0, x - AROUND), Math.min(width - 1, x + AROUND), Math.max(0, y - AROUND), Math.min(height - 1, y + AROUND)];
      for (let i = 0; i < 3; i++) {
        let around = 0;
        for (let down = top; down <= bottom; down++) for (let across = left; across <= right; across++) around += values[(down * width + across) * 3 + i]!;
        const at = (y * width + x) * 3 + i;
        details[at] = values[at]! - around / ((right - left + 1) * (bottom - top + 1));
      }
    }
  }
  return { width, height, values: details };
}

function sameColorsIn(one: RoughPhoto, other: RoughPhoto): number {
  let same = 0;
  for (let i = 0; i < one.colors.length; i++) same += Math.min(one.colors[i]!, other.colors[i]!);
  return same;
}

/** How much what both show is the same. 0 when that is clearly not much. */
function likenessOf(one: RoughPhoto, other: RoughPhoto): number {
  let most = 0;
  for (const place of bestPlaces(one, other)) {
    if (most >= ALIKE) break; // Places are in order, so another one would rarely be better.
    const { scale, x, y, likeness } = closerLook(one, other, place);
    if (likeness >= WORTH_LAYING_OVER) most = Math.max(most, likenessWhenLaidOver(one, other, [x - 0.5, y - 0.5, scale, 0, 0, scale]));
  }
  return most;
}

/** `start` is about where the first photo is in the other one. */
function likenessWhenLaidOver(one: RoughPhoto, other: RoughPhoto, start: Warp): number {
  const { warp, likeness } = laidOver(one.fine, other.fine, start);
  if (isStretched(warp) || likeness * (1 - DETAILS) + DETAILS < ALIKE) return 0;
  return likeness * (1 - DETAILS) + compared(pointsInBoth(one.details, other.details, warp)).likeness * DETAILS;
}

/** Turning, and coming closer, don't stretch it. */
function isStretched([, , a, b, c, d]: Warp): boolean {
  return (a * a + b * b + c * c + d * d) / Math.abs(a * d - b * c) > MOST_STRETCHED + 1 / MOST_STRETCHED;
}

/** Slides one photo over the other in many sizes and gives where they fit best, in the small copies. */
function bestPlaces(one: RoughPhoto, other: RoughPhoto): Place[] {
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
  return places.sort((a, b) => b.likeness - a.likeness).slice(0, MOST_PLACES);
}

/** Looks around a place for a better one, in the larger copies. */
function closerLook(one: RoughPhoto, other: RoughPhoto, { scale, x, y }: Place): Place {
  const finer = other.fine.width / other.coarse.width;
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
  return best;
}

/** Colors of the points that are in both photos, how the second one changes there to the right and down, and where they are in the first one. All comparisons use the same memory. */
const [valuesOfOne, valuesOfOther, toRight, toBottom] = [0, 1, 2, 3].map(() => new Float32Array(FINE * FINE * 3)) as [Float32Array, Float32Array, Float32Array, Float32Array];
const [across, down] = [new Float32Array(FINE * FINE), new Float32Array(FINE * FINE)];
/** How much each point changes with each number of the warp, and at the end by how much the photos differ there. */
const slopes = new Float64Array(7);

/** Fills the lists above and gives how many points there are. */
function pointsInBoth(one: RoughPicture, other: RoughPicture, [x, y, xAcross, xDown, yAcross, yDown]: Warp): number {
  if (other.width < 2 || other.height < 2) return 0;
  const values = other.values;
  let count = 0;
  for (let row = 0; row < one.height; row++) {
    const v = row - (one.height - 1) / 2;
    for (let column = 0; column < one.width; column++) {
      const u = column - (one.width - 1) / 2;
      const otherX = x + xAcross * u + xDown * v;
      const otherY = y + yAcross * u + yDown * v;
      if (!(otherX >= 0 && otherY >= 0 && otherX <= other.width - 1 && otherY <= other.height - 1)) continue;
      const left = Math.min(other.width - 2, Math.floor(otherX));
      const top = Math.min(other.height - 2, Math.floor(otherY));
      const right = otherX - left;
      const lower = otherY - top;
      const from = (row * one.width + column) * 3;
      const at = (top * other.width + left) * 3;
      const below = at + other.width * 3;
      for (let i = 0; i < 3; i++) {
        const upperLeft = values[at + i]!;
        const lowerLeft = values[below + i]!;
        const upperChange = values[at + 3 + i]! - upperLeft;
        const lowerChange = values[below + 3 + i]! - lowerLeft;
        const change = lowerLeft + lowerChange * right - upperLeft - upperChange * right;
        const to = count * 3 + i;
        valuesOfOne[to] = one.values[from + i]!;
        valuesOfOther[to] = upperLeft + upperChange * right + change * lower;
        toRight[to] = upperChange + (lowerChange - upperChange) * lower;
        toBottom[to] = change;
      }
      across[count] = u;
      down[count++] = v;
    }
  }
  return count;
}

/** How similar the points are, from -1 to 1, the average of each color, and how much stronger the first photo's differences are. */
function compared(count: number): { readonly likeness: number; readonly averages: readonly number[]; readonly strength: number } {
  const averages = [0, 0, 0, 0, 0, 0];
  let [one, other, both] = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    let [ofA, ofB, aa, bb, ab] = [0, 0, 0, 0, 0];
    for (let at = i; at < count * 3; at += 3) {
      const a = valuesOfOne[at]!;
      const b = valuesOfOther[at]!;
      ofA += a;
      ofB += b;
      aa += a * a;
      bb += b * b;
      ab += a * b;
    }
    [averages[i], averages[i + 3]] = [ofA / count, ofB / count];
    one += aa - (ofA * ofA) / count;
    other += bb - (ofB * ofB) / count;
    both += ab - (ofA * ofB) / count;
  }
  return one > 0 && other > 0 ? { likeness: both / Math.sqrt(one * other), averages, strength: Math.sqrt(one / other) } : { likeness: 0, averages, strength: 0 };
}

/** Moves, turns and leans one photo step by step until it lies over the same things in the other (Gauss-Newton). */
function laidOver(one: RoughPicture, other: RoughPicture, start: Warp): { readonly warp: Warp; readonly likeness: number } {
  let best = { warp: start, likeness: 0 };
  let warp = start;
  for (let step = 0; ; step++) {
    const count = pointsInBoth(one, other, warp);
    const enlarged = Math.abs(warp[2] * warp[5] - warp[3] * warp[4]);
    if (count < Math.min(one.width * one.height, (other.width * other.height) / enlarged) * SHARED_WHEN_LAID_OVER) return best;
    const { likeness, averages, strength } = compared(count);
    const gain = likeness - best.likeness;
    if (gain > 0) best = { warp, likeness };
    if (gain < LEAST_GAIN || step === MOST_STEPS) return best;
    // Six equations, one a row, with what they come to at the end.
    const sums = new Float64Array(42);
    for (let i = 0; i < 3; i++) {
      const [average, otherAverage] = [averages[i]!, averages[i + 3]!];
      for (let point = 0; point < count; point++) {
        const at = point * 3 + i;
        const right = strength * toRight[at]!;
        const bottom = strength * toBottom[at]!;
        slopes[0] = right;
        slopes[1] = bottom;
        slopes[2] = right * across[point]!;
        slopes[3] = right * down[point]!;
        slopes[4] = bottom * across[point]!;
        slopes[5] = bottom * down[point]!;
        slopes[6] = valuesOfOne[at]! - average - strength * (valuesOfOther[at]! - otherAverage);
        for (let row = 0; row < 6; row++) for (let k = row; k < 7; k++) sums[row * 7 + k]! += slopes[row]! * slopes[k]!;
      }
    }
    const rows = Array.from({ length: 6 }, (_, row) => Array.from({ length: 7 }, (_, k) => sums[Math.min(row, k) * 7 + Math.max(row, k)]!));
    // Where there is little to hold on to, it stays as it is.
    rows.forEach((row, i) => (row[i]! += count * (i < 2 ? 2 : 200)));
    for (let i = 0; i < 6; i++) {
      for (let k = 0; k < 6; k++) {
        if (k === i) continue;
        const part = rows[k]![i]! / rows[i]![i]!;
        for (let to = i; to < 7; to++) rows[k]![to]! -= part * rows[i]![to]!;
      }
    }
    warp = warp.map((value, i) => value + rows[i]![6]! / rows[i]![i]!) as unknown as Warp;
  }
}

/** Places in both lists of values, across and down, that are compared. */
const [inOne, inOther, rowsInOne, rowsInOther] = [0, 1, 2, 3].map(() => new Int32Array(FINE)) as [Int32Array, Int32Array, Int32Array, Int32Array];

/** From -1 to 1, however bright or colorful each photo is as a whole. 0 when they share too little. */
function likenessAt(one: RoughPicture, other: RoughPicture, scale: number, middleX: number, middleY: number, step: number): number {
  const columnCount = pointsInside(middleX - ((one.width - 1) / 2) * scale - 0.5, scale, one.width, step, other.width, inOne, inOther);
  const rowCount = pointsInside(middleY - ((one.height - 1) / 2) * scale - 0.5, scale, one.height, step, other.height, rowsInOne, rowsInOther);
  const count = columnCount * rowCount;
  const smaller = Math.min(one.width * one.height, (other.width * other.height) / scale ** 2) / step ** 2;
  if (count === 0 || count < smaller * SHARED) return 0;
  const [values, otherValues] = [one.values, other.values];
  let [oneLight, oneRed, oneGreen, otherLight, otherRed, otherGreen] = [0, 0, 0, 0, 0, 0];
  let [ofOne, ofOther, ofBoth] = [0, 0, 0];
  for (let row = 0; row < rowCount; row++) {
    const start = rowsInOne[row]! * one.width;
    const otherStart = rowsInOther[row]! * other.width;
    for (let column = 0; column < columnCount; column++) {
      const at = (start + inOne[column]!) * 3;
      const otherAt = (otherStart + inOther[column]!) * 3;
      const a = values[at]!;
      const b = values[at + 1]!;
      const c = values[at + 2]!;
      const d = otherValues[otherAt]!;
      const e = otherValues[otherAt + 1]!;
      const f = otherValues[otherAt + 2]!;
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

/** Lists the points of a row, or of a column, that are also in the other photo, and gives how many there are. */
function pointsInside(start: number, scale: number, size: number, step: number, otherSize: number, places: Int32Array, otherPlaces: Int32Array): number {
  let count = 0;
  for (let at = step >> 1; at < size; at += step) {
    const other = Math.round(start + at * scale);
    if (other < 0 || other >= otherSize) continue;
    places[count] = at;
    otherPlaces[count++] = other;
  }
  return count;
}
