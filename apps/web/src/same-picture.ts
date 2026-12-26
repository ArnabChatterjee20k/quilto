import type { FaceBox } from "@quilto/engine";

/** Averages of so many pixels across and down are compared: enough that noise and a little blur don't count, and few enough for a person far away. */
const SIDE = 4;
/** After both pictures lie over each other, a part of one may be this many pixels away in the other. */
const MOVED = 3;
/**
 * How far apart the colors of one part may be, of 765. Measured with drawn people of many sizes before photos of buildings and leaves, taken again
 * with the camera moved, brighter or darker, and partly out of focus. Most of the same people were below it, and hardly anybody else was.
 */
const MOST_APART = 8;
/** The same where somebody's face was found and compared closer: they may turn a little, or smile. */
const MOST_APART_AT_FACES = 20;
/** How far such a person reaches from the middle of the face to each side, and from its top up and down, in face heights. */
const [BESIDE, OVER, BELOW] = [1.2, 0.7, 3.5];
/** One picture is out of focus when the other is so many times as sharp. Then the sharp one is blurred by one of these before they are compared: averages of so many pixels to each side, twice. */
const CLEARLY_SHARPER = 1.25;
const BLURS = [1, 2, 3, 5];
/** From here on, a pixel may have been too bright for the camera, and says nothing about how bright it was. */
const BRIGHTEST = 245;
/** Of the first picture, so much must be in the other one too. */
const LEAST_SHARED = 0.6;

/** A small picture with what is needed to compare it: at each place the average color from there on, and the least and the most of it one pixel around. */
export interface ComparedPicture {
  readonly width: number;
  readonly height: number;
  readonly averages: Float32Array;
  readonly least: Float32Array;
  readonly most: Float32Array;
  /** How sharp it is: the squares of what changes from one pixel to the next, for the light that it has. Without squares, a wide soft edge would count like a sharp one. */
  readonly edges: number;
  blurred(by: number): ComparedPicture;
}

export function comparedPicture(picture: Pick<ImageData, "data" | "width" | "height">): ComparedPicture {
  const { width, height, averages, least, most, edges } = averagesOf(picture);
  return { width, height, averages, least, most, edges, blurred: (by) => comparedPicture(blurredPicture(picture, by)) };
}

function averagesOf({ data, width, height }: Pick<ImageData, "data" | "width" | "height">): Omit<ComparedPicture, "blurred"> {
  const across = Math.max(1, width - SIDE + 1), down = Math.max(1, height - SIDE + 1), size = across * down * 3;
  const averages = new Float32Array(size), rows = new Float32Array(across * height * 3);
  for (let y = 0; y < height; y++) for (let x = 0; x < across; x++) for (let i = 0; i < 3; i++) {
    let sum = 0;
    for (let k = 0; k < SIDE; k++) sum += data[(y * width + Math.min(width - 1, x + k)) * 4 + i]!;
    rows[(y * across + x) * 3 + i] = sum;
  }
  for (let y = 0; y < down; y++) for (let x = 0; x < across; x++) for (let i = 0; i < 3; i++) {
    let sum = 0;
    for (let k = 0; k < SIDE; k++) sum += rows[(Math.min(height - 1, y + k) * across + x) * 3 + i]!;
    averages[(y * across + x) * 3 + i] = sum / SIDE ** 2;
  }
  let [edges, light] = [0, 1];
  for (let at = 0; at < size - 3; at++) {
    edges += (averages[at]! - averages[at + 3]!) ** 2;
    light += averages[at]! ** 2;
  }
  const least = averages.slice(), most = averages.slice();
  for (let y = 0; y < down; y++) for (let x = 0; x < across; x++) {
    const at = (y * across + x) * 3;
    for (const from of [x > 0 && at - 3, x < across - 1 && at + 3, y > 0 && at - across * 3, y < down - 1 && at + across * 3]) {
      if (from === false) continue;
      for (let i = 0; i < 3; i++) {
        const value = averages[from + i]!;
        if (value < least[at + i]!) least[at + i] = value;
        if (value > most[at + i]!) most[at + i] = value;
      }
    }
  }
  return { width: across, height: down, averages, least, most, edges: edges / light };
}

function blurredPicture({ data, width, height }: Pick<ImageData, "data" | "width" | "height">, by: number): Pick<ImageData, "data" | "width" | "height"> {
  let from = Float32Array.from(data), to = new Float32Array(data.length);
  for (let turn = 0; turn < 2; turn++) for (const [step, length, lines, next] of [[4, width, height, width * 4], [width * 4, height, width, 4]] as const) {
    for (let line = 0; line < lines; line++) for (let i = 0; i < 3; i++) {
      const start = line * next + i, at = (place: number) => from[start + Math.min(length - 1, Math.max(0, place)) * step]!;
      let sum = 0;
      for (let away = -by; away <= by; away++) sum += at(away);
      for (let place = 0; place < length; place++) {
        to[start + place * step] = sum / (2 * by + 1);
        sum += at(place + by + 1) - at(place - by);
      }
    }
    [from, to] = [to, from];
  }
  return { data: Uint8ClampedArray.from(from), width, height };
}

/** Where the middle of the first picture is in the second, and how large it is there. */
interface Fit {
  readonly dx: number;
  readonly dy: number;
  readonly scale: number;
}

/**
 * Whether every part of the first picture is in the other one too, near the same place. Somebody who left, came or changed is a part that isn't.
 * `faces` are those in the first one whose people were compared already. `pause` lets the page do other things between the steps.
 */
export async function isSamePicture(one: ComparedPicture, other: ComparedPicture, faces: readonly FaceBox[] = [], pause?: () => Promise<void>): Promise<boolean> {
  if (isSameWhenAsSharp(one, other, faces)) return true;
  if (Math.max(one.edges, other.edges) < CLEARLY_SHARPER * Math.min(one.edges, other.edges)) return false;
  const isOneSharper = one.edges > other.edges;
  for (const by of BLURS) {
    await pause?.();
    const blurred = (isOneSharper ? one : other).blurred(by);
    await pause?.();
    if (isSameWhenAsSharp(isOneSharper ? blurred : one, isOneSharper ? other : blurred, faces)) return true;
  }
  return false;
}

function isSameWhenAsSharp(one: ComparedPicture, other: ComparedPicture, faces: readonly FaceBox[]): boolean {
  const fit = fitOf(one, other);
  const brighter = fit && brighterBy(one, other, fit);
  if (!brighter) return false;
  const part = SIDE * 2, [forOne, forOther] = [Math.sqrt(brighter), 1 / Math.sqrt(brighter)], brightest = BRIGHTEST * Math.min(forOne, forOther);
  const inOther = placeIn(one, other, fit, SIDE / 2); // The middle of four averages.
  for (let y = 0; y + SIDE < one.height; y += SIDE) {
    for (let x = 0; x + SIDE < one.width; x += SIDE) {
      const [left, top] = inOther(x, y);
      if (left < 0 || top < 0 || left + SIDE >= other.width || top + SIDE >= other.height) continue;
      if (!isNear(x, y, left, top, isAtFace(x + SIDE, y + SIDE) ? MOST_APART_AT_FACES : MOST_APART)) return false;
    }
  }
  return true;

  function isAtFace(x: number, y: number): boolean {
    return faces.some((face) => {
      const size = face.height * one.height, down = y - face.y * one.height;
      return Math.abs(x - (face.x + face.width / 2) * one.width) < BESIDE * size && down > -OVER * size && down < BELOW * size;
    });
  }

  function isNear(x: number, y: number, left: number, top: number, most: number): boolean {
    for (let away = 0; away <= MOVED; away++) { // Most are where they were.
      for (let dy = -away; dy <= away; dy++) for (let dx = -away; dx <= away; dx += Math.abs(dy) === away ? 1 : 2 * away) {
        const [u, v] = [left + dx, top + dy];
        if (u >= 0 && v >= 0 && u + part - SIDE < other.width && v + part - SIDE < other.height && apart(x, y, u, v, most) <= most) return true;
      }
    }
    return false;
  }

  /** Each quarter of the part counts, so that hair over a face isn't a face over hair. */
  function apart(x: number, y: number, u: number, v: number, most: number): number {
    let sum = 0;
    for (let quarter = 0; quarter < 4 && sum <= most * 4; quarter++) {
      const [across, down] = [(quarter & 1) * SIDE, (quarter >> 1) * SIDE];
      const from = ((y + down) * one.width + x + across) * 3, to = ((v + down) * other.width + u + across) * 3;
      for (let i = from, j = to; i < from + 3; i++, j++) {
        // An edge that is a part of a pixel further, or less sharp, is between the colors around it.
        const a = one.averages[i]! * forOne, b = other.averages[j]! * forOther;
        sum += Math.min(outside(a, other.least[j]! * forOther, other.most[j]! * forOther), outside(b, one.least[i]! * forOne, one.most[i]! * forOne));
      }
    }
    return sum / 4;
  }

  function outside(value: number, least: number, most: number): number {
    const seen = Math.min(value, brightest);
    return Math.max(0, Math.min(least, brightest) - seen, seen - Math.min(most, brightest));
  }
}

/** Where a place of the first picture is in the other one. `half` is from the place to the middle of what is compared there. */
function placeIn(one: ComparedPicture, other: ComparedPicture, { dx, dy, scale }: Fit, half: number): (x: number, y: number) => readonly [number, number] {
  return (x, y) => [Math.round((x + half - (one.width - 1) / 2) * scale + (other.width - 1) / 2 + dx - half), Math.round((y + half - (one.height - 1) / 2) * scale + (other.height - 1) / 2 + dy - half)];
}

/** The camera moved, turned or came a little closer. */
function fitOf(one: ComparedPicture, other: ComparedPicture): Fit | undefined {
  const [ofOne, ofOther] = [lightOf(one), lightOf(other)];
  let best: Fit | undefined, least = Infinity;
  const tryOne = (fit: Fit, step: number) => {
    const inOther = placeIn(one, other, fit, 0);
    let [sum, count, all] = [0, 0, 0];
    for (let y = 2; y < one.height; y += step) for (let x = 2; x < one.width; x += step) {
      all++;
      const [u, v] = inOther(x, y);
      if (u < 0 || v < 0 || u >= other.width || v >= other.height) continue;
      count++;
      const from = (y * one.width + x) * 3, to = (v * other.width + u) * 3;
      let apart = 0;
      for (let i = 0; i < 3; i++) apart += Math.abs(one.averages[from + i]! / ofOne - other.averages[to + i]! / ofOther);
      sum += Math.min(apart, 0.5); // Somebody who is new mustn't pull the pictures over each other.
    }
    if (count > all * LEAST_SHARED && sum / count < least) [best, least] = [fit, sum / count];
  };
  const tryAround = (from: Fit, scales: readonly number[], far: number, by: number, step: number) => {
    least = Infinity;
    for (const more of scales) for (let dy = -far; dy <= far; dy += by) for (let dx = -far; dx <= far; dx += by) tryOne({ dx: from.dx + dx, dy: from.dy + dy, scale: from.scale + more }, step);
  };
  tryAround({ dx: 0, dy: 0, scale: 1 }, [0], 12, 3, 8);
  if (best) tryAround(best, [-0.06, -0.03, 0, 0.03, 0.06], 3, 3, 8);
  if (best) tryAround(best, [0], 2, 1, 5);
  if (best) tryAround(best, [-0.015, 0, 0.015], 1, 1, 5);
  return best;
}

function lightOf({ width, height, averages }: ComparedPicture): number {
  let [sum, count] = [0, 0];
  for (let y = 0; y < height; y += 4) for (let x = 0; x < width; x += 4) for (let i = 0; i < 3; i++) {
    sum += averages[(y * width + x) * 3 + i]!;
    count++;
  }
  return Math.max(4, sum / count);
}

/** How many times as bright the other picture is, by the middle one of all places. Too bright and black places say nothing about it. */
function brighterBy(one: ComparedPicture, other: ComparedPicture, fit: Fit): number {
  const inOther = placeIn(one, other, fit, 0), times: number[] = [];
  const light = ({ averages }: ComparedPicture, at: number) => averages[at]! + averages[at + 1]! + averages[at + 2]!;
  for (let y = 2; y < one.height; y += 5) for (let x = 2; x < one.width; x += 5) {
    const [u, v] = inOther(x, y);
    if (u < 0 || v < 0 || u >= other.width || v >= other.height) continue;
    const [a, b] = [light(one, (y * one.width + x) * 3), light(other, (v * other.width + u) * 3)];
    if (Math.max(a, b) < 660 && Math.min(a, b) > 40) times.push(b / a);
  }
  return times.length > 20 ? times.sort((a, b) => a - b)[times.length >> 1]! : 1;
}
