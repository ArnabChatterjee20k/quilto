import type { FaceBox } from "@quilto/engine";

/** Someone who only turned their head stays this close to where they were, in face sizes. Whoever steps aside or changes places with a taller one doesn't. */
const SAME_PLACE = 0.75;
/** One face may be this many times as large as the other. Children and people further back differ by more. */
const SAME_SIZE = 1.4;
/** Points of a view along the height of the face. */
const POINTS = 8;
/** A view has the face in it, the hair, the clothes below and what is beside them: so many face heights across and down, and so much of it above the face. */
const [ACROSS, DOWN, ABOVE] = [3, 3, 0.6];
const [COLUMNS, ROWS] = [ACROSS * POINTS, DOWN * POINTS];
/** Smaller faces have too few points to tell people apart, in pixels of the picture. */
const SMALLEST_FACE = 9;
/** With more of them, there are always some that can't be told. */
const MOST_PEOPLE = 12;

/** Somebody's face with what is around it, in a few points: brightness, blue to red, and purple to green. NaN outside of the photo. */
interface View {
  readonly x: number;
  readonly y: number;
  readonly size: number;
  readonly values: Float32Array;
}

/** All that is needed of a photo to compare the people in it with those in a photo that is nearly the same. */
export interface PeopleInPhoto {
  /** Undefined when their faces are too small, or too many. */
  readonly views: readonly View[] | undefined;
  readonly count: number;
}

/** The faces are parts of the picture's width and height. */
export function peopleIn({ data, width, height }: Pick<ImageData, "data" | "width" | "height">, faces: readonly FaceBox[]): PeopleInPhoto {
  if (faces.length > MOST_PEOPLE || faces.some((face) => face.height * height < SMALLEST_FACE)) return { views: undefined, count: faces.length };
  // Two photos in a row are often a little brighter or darker.
  let light = 0;
  for (let at = 0; at < data.length; at += 4) light += data[at]! + data[at + 1]! + data[at + 2]!;
  const exposure = 110 / Math.max(30, light / ((data.length / 4) * 3));
  const views = faces.map((face): View => {
    const [size, x, y] = [face.height * height, (face.x + face.width / 2) * width, (face.y + face.height / 2) * height];
    const values = new Float32Array(COLUMNS * ROWS * 3).fill(NaN);
    const step = size / POINTS, left = x - (ACROSS * size) / 2, top = face.y * height - ABOVE * size;
    for (let row = 0; row < ROWS; row++) {
      for (let column = 0; column < COLUMNS; column++) {
        const averages = averageOf(data, width, height, left + column * step, top + row * step, step);
        if (!averages) continue;
        const [red, green, blue] = averages, at = (row * COLUMNS + column) * 3;
        values[at] = ((red + green + blue) / 3) * exposure;
        values[at + 1] = (red - blue) * exposure;
        values[at + 2] = (green - (red + blue) / 2) * exposure;
      }
    }
    return { x: x / height, y: y / height, size: size / height, values };
  });
  return { views, count: faces.length };
}

function averageOf(data: Uint8ClampedArray, width: number, height: number, left: number, top: number, side: number): [number, number, number] | undefined {
  const [firstX, firstY] = [Math.round(left), Math.round(top)], [lastX, lastY] = [Math.max(firstX, Math.round(left + side) - 1), Math.max(firstY, Math.round(top + side) - 1)];
  if (firstX < 0 || firstY < 0 || lastX >= width || lastY >= height) return undefined;
  let [red, green, blue, count] = [0, 0, 0, 0];
  for (let y = firstY; y <= lastY; y++) {
    for (let x = firstX; x <= lastX; x++) {
      const at = (y * width + x) * 4;
      red += data[at]!;
      green += data[at + 1]!;
      blue += data[at + 2]!;
      count++;
    }
  }
  return [red / count, green / count, blue / count];
}

/**
 * Whether two photos that are nearly the same show the same people, as far as the pictures tell: as many faces in the same places, and each looks
 * alike together with the hair and the clothes. Nobody is recognised, and nothing about a face is measured. When in doubt, it says no.
 */
export function showSamePeople(one: PeopleInPhoto, other: PeopleInPhoto): boolean {
  if (one.count !== other.count) return false;
  if (one.count === 0) return true;
  const pairs = one.views && other.views && pairsOf(one.views, other.views);
  return pairs?.every(([first, second]) => looksTheSame(first, second)) ?? false;
}

/** Each with the one in the same place. Undefined when somebody has none. */
function pairsOf(one: readonly View[], other: readonly View[]): (readonly [View, View])[] | undefined {
  const average = (views: readonly View[], key: "x" | "y" | "size") => views.reduce((sum, view) => sum + view[key], 0) / views.length;
  // The camera moved a little with all of them.
  const [dx, dy] = [average(other, "x") - average(one, "x"), average(other, "y") - average(one, "y")];
  if (Math.hypot(dx, dy) > average(one, "size")) return undefined;
  const left = new Set(other), pairs: (readonly [View, View])[] = [];
  for (const view of [...one].sort((a, b) => b.size - a.size)) {
    const away = ({ x, y }: View) => Math.hypot(x - dx - view.x, y - dy - view.y);
    const nearest = [...left].reduce((best, next) => (away(next) < away(best) ? next : best));
    if (away(nearest) > SAME_PLACE * view.size || Math.max(nearest.size / view.size, view.size / nearest.size) > SAME_SIZE) return undefined;
    // Whoever moved against the others isn't in the same place, also when half of that counts as the camera's.
    const isApart = pairs.some(([before, after]) => Math.hypot(nearest.x - view.x - after.x + before.x, nearest.y - view.y - after.y + before.y) > SAME_PLACE * view.size);
    if (isApart) return undefined;
    left.delete(nearest);
    pairs.push([view, nearest]);
  }
  return pairs;
}

/** In points of a view: from where to where across, and down. */
type Area = readonly [left: number, right: number, top: number, bottom: number];
const part = (left: number, right: number, top: number, bottom: number): Area => [(ACROSS / 2 + left) * POINTS, (ACROSS / 2 + right) * POINTS, (ABOVE + top) * POINTS, (ABOVE + bottom) * POINTS].map(Math.round) as unknown as Area;
/** The hair, the face and the clothes. */
const PARTS: readonly Area[] = [part(-0.6, 0.6, -0.4, 0.3), part(-0.4, 0.4, 0, 1), part(-0.8, 0.8, 1.2, 2.2)];
const WHOLE = part(-0.8, 0.8, -0.4, 2.2);

/** How the colors of an area differ on average, and how much both change in the same places, from -1 to 1. */
export interface Likeness {
  readonly apart: number;
  readonly likeness: number;
}

/** The second one is moved by so many points, and `scale` is how large it is. Undefined when too little of the area is in both. */
function compared(one: View, other: View, [left, right, top, bottom]: Area, dx: number, dy: number, scale: number): Likeness | undefined {
  const sums = new Float64Array(15);
  let count = 0;
  const middle = (COLUMNS - 1) / 2, face = (ABOVE + 0.5) * POINTS;
  for (let row = top; row < bottom; row++) {
    const y = Math.round((row - face) * scale + face + dy);
    if (y < 0 || y >= ROWS) continue;
    for (let column = left; column < right; column++) {
      const x = Math.round((column - middle) * scale + middle + dx);
      const at = (row * COLUMNS + column) * 3, to = (y * COLUMNS + x) * 3;
      if (x < 0 || x >= COLUMNS || Number.isNaN(one.values[at]!) || Number.isNaN(other.values[to]!)) continue;
      count++;
      for (let i = 0; i < 3; i++) {
        const a = one.values[at + i]!, b = other.values[to + i]!;
        sums[i * 5]! += a;
        sums[i * 5 + 1]! += b;
        sums[i * 5 + 2]! += a * a;
        sums[i * 5 + 3]! += b * b;
        sums[i * 5 + 4]! += a * b;
      }
    }
  }
  if (count < ((right - left) * (bottom - top)) / 2) return undefined;
  let [apart, both, ofOne, ofOther] = [0, 0, 0, 0];
  for (let i = 0; i < 3; i++) {
    const [a, b, aa, bb, ab] = sums.subarray(i * 5, i * 5 + 5) as unknown as [number, number, number, number, number];
    apart += Math.abs(a - b) / count;
    ofOne += aa - (a * a) / count;
    ofOther += bb - (b * b) / count;
    both += ab - (a * b) / count;
  }
  return { apart, likeness: both / Math.sqrt(Math.max(1, ofOne) * Math.max(1, ofOther)) };
}

/** Laid over each other where they fit best. The head can move without the clothes, so each part may move a little more. */
export function likenessOf(one: View, other: View): readonly (Likeness | undefined)[] {
  let best = { dx: 0, dy: 0, scale: 1, likeness: -1 };
  for (const scale of [0.88, 1, 1.13])
    for (let dy = -3; dy <= 3; dy++)
      for (let dx = -3; dx <= 3; dx++) {
        const likeness = compared(one, other, WHOLE, dx, dy, scale)?.likeness ?? -1;
        if (likeness > best.likeness) best = { dx, dy, scale, likeness };
      }
  return PARTS.map((area) => {
    let most: Likeness | undefined;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const found = compared(one, other, area, best.dx + dx, best.dy + dy, best.scale);
      if (found && found.likeness > (most?.likeness ?? -2)) most = found;
    }
    return most;
  });
}

/** The hair, the face and the clothes have to be this much alike, and their colors may be this far apart. Measured with portraits before the same background: of the same person moved a little, and of others dressed in the same colors. */
const LEAST_LIKE = [0.65, 0.8, 0.5];
const MOST_APART = [40, 20, 40];

function looksTheSame(one: View, other: View): boolean {
  const [hair, face, clothes] = likenessOf(one, other);
  const isSame = (found: Likeness | undefined, i: number) => found !== undefined && found.likeness >= LEAST_LIKE[i]! && found.apart <= MOST_APART[i]!;
  return isSame(hair, 0) && isSame(face, 1) && (clothes === undefined || isSame(clothes, 2)); // At the lower edge there are none.
}
