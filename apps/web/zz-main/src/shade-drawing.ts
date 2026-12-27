import { SHEET_UNITS, sheetCorner } from "./light-and-shadow.ts";
import type { FirstShadeKind, ShadeSheet } from "./light-and-shadow.ts";

/**
 * Draws the shadows, as they fall in real sunlight: the sun is round and not a point, so an edge gets softer the farther
 * away it is from what its shadow falls on. Lengths are in units: a collage of 3:2 is one unit wide.
 */
export function drawSheet(shade: Shade, side: number): ShadeSheet {
  const sheet = new Sheet(side), draw = shade(sheet);
  const covers = [draw(0.45), draw(1)].map((cover) => (Array.isArray(cover) ? cover : [cover]) as readonly Cover[]) as [readonly Cover[], readonly Cover[]];
  const [sharp, usual] = covers, count = usual.length;
  const levels = [sharp, usual, ...[0.008, 0.02].map((radius) => usual.map((cover) => sheet.blurred(cover, radius)))];
  const bytes = levels.map((level) => {
    const all = new Uint8Array(side ** 2 * count);
    for (const [channel, cover] of level.entries()) for (let i = 0; i < cover.length; i++) all[i * count + channel] = Math.max(0, Math.min(255, Math.round(cover[i]! * 255)));
    return all;
  });
  return { side, ...(count > 1 && { isColored: true }), levels: bytes };
}

/** How much of the sun is covered at each pixel, from 0 to 1. */
export type Cover = Float32Array<ArrayBuffer>;
export type Context = OffscreenCanvasRenderingContext2D;
export type Pair = readonly [x: number, y: number];
export type Curve = readonly [Pair, Pair, Pair, Pair];
/** Draws what is in the sun, and gives its shadow, or one each for red, green and blue light. `softness` multiplies how soft the edges are. */
export type Shade = (sheet: Sheet) => (softness: number) => Cover | readonly [Cover, Cover, Cover];

export class Sheet {
  readonly side: number;
  /** Pixels in a unit. */
  readonly scale: number;
  constructor(side: number) {
    this.side = side;
    this.scale = side / SHEET_UNITS;
  }

  /** `draw` has the point `from` of the sheet as its 0, 0. */
  shape(from: { readonly x: number; readonly y: number }, draw: (context: Context) => void): Cover {
    const context = new OffscreenCanvas(this.side, this.side).getContext("2d", { willReadFrequently: true })!;
    context.scale(this.scale, this.scale);
    context.translate(from.x, from.y);
    context.lineCap = context.lineJoin = "round";
    draw(context);
    const { data } = context.getImageData(0, 0, this.side, this.side);
    return Float32Array.from({ length: this.side ** 2 }, (_, i) => data[i * 4 + 3]! / 255);
  }

  /** `value` gets the place on the sheet, in units. */
  map(cover: Cover, value: (covered: number, x: number, y: number) => number): Cover {
    const { side, scale } = this;
    return cover.map((covered, i) => value(covered, (i % side) / scale, Math.floor(i / side) / scale));
  }

  blurred(cover: Cover, radius: number): Cover {
    return blurred(cover, this.side, radius * this.scale);
  }

  /** Sharper where `distance` gives 0, softer where it gives 1. */
  penumbra(cover: Cover, from: number, to: number, distance: (x: number, y: number) => number): Cover {
    const steps = 4;
    const blurred = Array.from({ length: steps + 1 }, (_, i) => this.blurred(cover, from * (to / from) ** (i / steps)));
    const { side, scale } = this;
    return cover.map((_, i) => {
      const at = Math.max(0, Math.min(0.9999, distance((i % side) / scale, Math.floor(i / side) / scale))) * steps;
      const step = Math.floor(at);
      return blurred[step]![i]! * (1 - at + step) + blurred[step + 1]![i]! * (at - step);
    });
  }

  /** What falls through gaps far above: each point of light becomes a picture of the round sun. */
  throughGaps(cover: Cover, radius: number): Cover {
    const { side } = this, reach = radius * this.scale, rows = Math.ceil(reach);
    if (reach >= 6 && side % 2 === 0) return doubled(new Sheet(side / 2).throughGaps(halved(cover, side), radius), side / 2);
    const halves = Array.from({ length: rows * 2 + 1 }, (_, i) => Math.floor(Math.sqrt(Math.max(0, reach ** 2 - (i - rows) ** 2))));
    const area = halves.reduce((sum, half) => sum + half * 2 + 1, 0);
    const result: Cover = new Float32Array(side ** 2), sums = new Float64Array(side + 1);
    for (let y = -rows; y < side + rows; y++) {
      const from = Math.max(0, Math.min(side - 1, y)) * side, first = cover[from]!, last = cover[from + side - 1]!;
      for (let x = 0; x < side; x++) sums[x + 1] = sums[x]! + cover[from + x]!;
      for (const [i, half] of halves.entries()) {
        const to = y + i - rows;
        if (to < 0 || to >= side) continue;
        for (let x = 0; x < side; x++) {
          const [left, right] = [x - half, x + half + 1];
          result[to * side + x]! += sums[Math.min(side, right)]! - sums[Math.max(0, left)]! + Math.max(0, -left) * first + Math.max(0, right - side) * last;
        }
      }
    }
    return result.map((sum) => sum / area);
  }
}

/** `sigma` is in pixels. */
function blurred(cover: Cover, side: number, sigma: number): Cover {
  if (sigma >= 4 && side % 2 === 0) return doubled(blurred(halved(cover, side), side / 2, sigma / 2), side / 2); // Looks the same, and is much faster.
  const reach = Math.round((Math.sqrt(4 * sigma ** 2 + 1) - 1) / 2);
  if (reach < 1) return cover;
  let [from, to]: [Cover, Cover] = [cover.slice(), new Float32Array(cover.length)];
  for (const average of [averageRows, averageColumns]) for (let i = 0; i < 3; i++) {
    average(from, to, side, reach);
    [from, to] = [to, from];
  }
  return from;
}

/** Each pixel is the average of its row from `reach` before to `reach` after it. */
function averageRows(cover: Cover, result: Cover, side: number, reach: number): void {
  const part = 1 / (reach * 2 + 1);
  for (let from = 0; from < cover.length; from += side) {
    const to = from + side - 1;
    let sum = cover[from]! * reach;
    for (let x = 0; x <= reach; x++) sum += cover[Math.min(to, from + x)]!;
    for (let i = from; i <= to; i++) {
      result[i] = sum * part;
      sum += cover[Math.min(to, i + reach + 1)]! - cover[Math.max(from, i - reach)]!;
    }
  }
}

/** The same for columns, but row by row, because memory next to each other is read faster. */
function averageColumns(cover: Cover, result: Cover, side: number, reach: number): void {
  const part = 1 / (reach * 2 + 1), sums = new Float64Array(side), last = side - 1;
  for (let y = -reach; y <= reach; y++) for (let x = 0, from = Math.min(last, Math.max(0, y)) * side; x < side; x++) sums[x]! += cover[from + x]!;
  for (let y = 0; y < side; y++) {
    const row = y * side, enters = Math.min(last, y + reach + 1) * side, leaves = Math.max(0, y - reach) * side;
    for (let x = 0; x < side; x++) {
      result[row + x] = sums[x]! * part;
      sums[x]! += cover[enters + x]! - cover[leaves + x]!;
    }
  }
}

function halved(cover: Cover, side: number): Cover {
  const half = side / 2, result: Cover = new Float32Array(half ** 2);
  for (let y = 0; y < half; y++) for (let x = 0, i = y * 2 * side; x < half; x++, i += 2) result[y * half + x] = (cover[i]! + cover[i + 1]! + cover[i + side]! + cover[i + side + 1]!) / 4;
  return result;
}

function doubled(cover: Cover, half: number): Cover {
  const side = half * 2, result: Cover = new Float32Array(side ** 2);
  for (let y = 0; y < side; y++) {
    const near = (y >> 1) * half, far = Math.max(0, Math.min(half - 1, (y >> 1) + (y % 2 ? 1 : -1))) * half;
    for (let x = 0; x < side; x++) {
      const at = x >> 1, next = Math.max(0, Math.min(half - 1, at + (x % 2 ? 1 : -1)));
      result[y * side + x] = (9 * cover[near + at]! + 3 * (cover[near + next]! + cover[far + at]!) + cover[far + next]!) / 16;
    }
  }
  return result;
}

/** What several things cover together. */
export const together = (...covers: Cover[]): Cover => covers.reduce((all, cover) => all.map((covered, i) => 1 - (1 - covered) * (1 - cover[i]!)));
/** Lets some light through. */
export const lighter = (cover: Cover, part: number): Cover => cover.map((covered) => covered * part);

/** The same numbers each time. */
export function numbersFrom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

export function along([a, b, c, d]: Curve, part: number): { readonly x: number; readonly y: number; readonly angle: number } {
  const rest = 1 - part;
  const at = (i: 0 | 1) => rest ** 3 * a[i] + 3 * rest ** 2 * part * b[i] + 3 * rest * part ** 2 * c[i] + part ** 3 * d[i];
  const towards = (i: 0 | 1) => 3 * rest ** 2 * (b[i] - a[i]) + 6 * rest * part * (c[i] - b[i]) + 3 * part ** 2 * (d[i] - c[i]);
  return { x: at(0), y: at(1), angle: Math.atan2(towards(1), towards(0)) };
}

export function drawLine(context: Context, x: number, y: number, toX: number, toY: number, width: number): void {
  context.lineWidth = width;
  context.beginPath();
  context.moveTo(x, y);
  context.lineTo(toX, toY);
  context.stroke();
}

/** Thinner towards its end. */
export function drawStem(context: Context, curve: Curve, width: number, endWidth: number): void {
  const pieces = 40;
  for (let i = 0; i < pieces; i++) {
    const from = along(curve, i / pieces), to = along(curve, (i + 1) / pieces);
    drawLine(context, from.x, from.y, to.x, to.y, width + (endWidth - width) * (i / pieces));
  }
}

/** From its stalk along the angle. `bend` is part of its length. */
export function drawLeaf(context: Context, x: number, y: number, angle: number, length: number, width: number, bend = 0, widestAt = 0.35): void {
  context.save();
  context.translate(x, y);
  context.rotate(angle);
  context.beginPath();
  context.moveTo(0, 0);
  context.bezierCurveTo(length * widestAt * 0.5, -width * 1.1, length * (widestAt + 0.35), -width * 0.95 + bend * length * 0.5, length, bend * length);
  context.bezierCurveTo(length * (widestAt + 0.3), width * 0.85 + bend * length * 0.7, length * widestAt * 0.6, width * 1.15, 0, 0);
  context.fill();
  context.restore();
}

function drawPalmLeaf(context: Context, curve: Curve, length: number, seed: number, count: number): void {
  const next = numbersFrom(seed);
  drawStem(context, curve, 0.011, 0.002);
  for (let i = 3; i <= count; i++) {
    const part = i / count, { x, y, angle } = along(curve, part);
    const long = length * (0.45 + 0.75 * Math.sin(Math.PI * Math.min(1, part * 0.86 + 0.12)) ** 0.8) * (0.9 + next() * 0.2);
    for (const side of [-1, 1]) {
      const opening = (1.15 - 0.55 * part) * (0.93 + next() * 0.14);
      drawLeaf(context, x, y, angle + side * opening, long, 0.0074 * (0.7 + next() * 0.5) * (1.1 - 0.35 * part), side * -0.12 + 0.1 * (next() - 0.5), 0.3);
    }
  }
}

export function drawBranch(context: Context, curve: Curve, seed: number, count: number, size: number, hasTwigs = true): void {
  const next = numbersFrom(seed);
  drawStem(context, curve, hasTwigs ? 0.007 : 0.0035, 0.0018);
  for (let i = 1; i <= count; i++) {
    const part = i / count, { x, y, angle } = along(curve, part), side = i % 2 ? 1 : -1;
    if (hasTwigs && i % 3 === 1 && part < 0.85) {
      const away = angle + side * (0.65 + next() * 0.35), long = size * (2.4 + 1.6 * next()) * (1.15 - part * 0.5);
      const point = (ahead: number, aside: number): Pair => [x + Math.cos(away) * long * ahead - Math.sin(away) * aside * long, y + Math.sin(away) * long * ahead + Math.cos(away) * aside * long];
      drawBranch(context, [point(0, 0), point(0.35, -0.05 * side), point(0.7, 0.03 * side), point(1, 0.12 * side)], seed * 7 + i, 7, size * 0.86, false);
    }
    const long = size * (0.75 + next() * 0.5), away = angle + side * (0.5 + next() * 0.65);
    const [startX, startY] = [x + Math.cos(away) * 0.18 * long, y + Math.sin(away) * 0.18 * long];
    drawLine(context, x, y, startX, startY, 0.002);
    drawLeaf(context, startX, startY, away, long, long * (0.13 + 0.24 * next()), (next() - 0.5) * 0.24); // Some are seen from the side.
  }
  const end = along(curve, 1);
  drawLeaf(context, end.x, end.y, end.angle, size * 0.95, size * 0.26, 0.06);
}

function drawFern(context: Context, curve: Curve, length: number, count: number): void {
  drawStem(context, curve, 0.006, 0.001);
  for (let i = 2; i <= count; i++) {
    const part = i / count, { x, y, angle } = along(curve, part);
    const long = length * Math.min(1, 0.45 + part * 2.4) * (1 - part) ** 0.72 + 0.006;
    for (const side of [-1, 1]) {
      const away = angle + side * (1.32 - 0.45 * part), leaves = Math.max(4, Math.round(long / 0.0095));
      for (let k = 0; k <= leaves; k++) {
        const at = k / leaves, bent = away - side * 0.22 * at;
        const size = 0.0135 * (1 - at) ** 0.6 * Math.min(1, long / (length * 0.5)) + 0.003;
        for (const turn of [-1.05, 1.05]) drawLeaf(context, x + Math.cos(bent) * long * at, y + Math.sin(bent) * long * at, bent + turn, size, size * 0.3);
      }
      drawLine(context, x, y, x + Math.cos(away - side * 0.2) * long, y + Math.sin(away - side * 0.2) * long, 0.002);
    }
  }
}

/** A heart with slits from its edge towards the middle, and small holes beside that. `width` is part of its length. */
function drawMonstera(context: Context, x: number, y: number, angle: number, length: number, width: number, seed: number): void {
  const next = numbersFrom(seed);
  context.save();
  context.translate(x, y);
  context.rotate(angle);
  context.scale(length, length * width);
  context.beginPath();
  context.moveTo(0.02, 0);
  context.bezierCurveTo(-0.2, -0.12, -0.2, -0.46, 0.12, -0.52);
  context.bezierCurveTo(0.5, -0.58, 0.86, -0.28, 1.06, 0.01);
  context.bezierCurveTo(0.84, 0.3, 0.48, 0.58, 0.12, 0.52);
  context.bezierCurveTo(-0.2, 0.46, -0.2, 0.12, 0.02, 0);
  context.fill();
  context.globalCompositeOperation = "destination-out";
  for (const side of [-1, 1]) for (let i = 0; i < 6; i++) {
    const at = 0.08 + i * 0.132 + (side > 0 ? 0.03 : 0), away = side * (1.42 - i * 0.135), inside = 0.17 - i * 0.012 + next() * 0.04, half = 0.03 + next() * 0.012;
    context.save();
    context.translate(at + Math.cos(away) * inside, Math.sin(away) * inside);
    context.rotate(away - side * 0.1);
    context.beginPath();
    context.moveTo(0, 0);
    context.bezierCurveTo(0.02, -half * 0.9, 0.14, -half * 0.8, 0.8, -half * 2.6);
    context.lineTo(0.8, half * 1.7);
    context.bezierCurveTo(0.14, half * 0.7, 0.02, half * 0.9, 0, 0);
    context.fill();
    context.restore();
    if (i === 5) continue;
    context.beginPath();
    context.ellipse(at + 0.075, side * (0.085 - i * 0.006), 0.034, 0.013, away * 0.75, 0, Math.PI * 2);
    context.fill();
  }
  context.restore();
}

/** Leaves can hang from outside of the collage. At the edge of the sheet they fade away, because the shadow can be turned that far. */
export function fadedAtEdge(sheet: Sheet, cover: Cover): Cover {
  return sheet.map(cover, (covered, x, y) => covered * Math.min(1, Math.min(x, y, SHEET_UNITS - x, SHEET_UNITS - y) / 0.05));
}
export const fromCorner = (across: number) => (x: number, y: number) => Math.hypot(x - sheetCorner.x, y - sheetCorner.y) / across;

/** For what stands in a room, the middle of the sheet is the middle of a collage of 3:2. */
export const room = { x: SHEET_UNITS / 2 - 0.5, y: SHEET_UNITS / 2 - 1 / 3 };
export const downTheWall = (far: number) => (_: number, y: number) => (y - room.y) / far;
/** The room gives its shade some light, and more of it beside the window's. */
export function inRoom(sheet: Sheet, cover: Cover): Cover {
  return sheet.map(cover, (covered, x, y) => {
    const [across, down] = [x - room.x - 0.56, (y - room.y) * 1.5 - 0.42];
    return covered * (0.56 + 0.17 * Math.min(1, 1.5 * Math.sqrt(across ** 2 + 0.7 * down ** 2)));
  });
}
/** Points of the light that a window throws on the collage, slanted. Its own sides go from 0 to 1. */
export const slanted = (x: number, y: number, width: number, height: number, lean: number, drop: number) => (across: number, down: number): Pair => [x + across * width - down * lean, y + down * height + across * drop];
export function fillAround(context: Context): void {
  context.fillRect(-SHEET_UNITS, -SHEET_UNITS, SHEET_UNITS * 3, SHEET_UNITS * 3);
  context.globalCompositeOperation = "destination-out";
}
export function fillPoints(context: Context, points: readonly Pair[]): void {
  context.beginPath();
  for (const [x, y] of points) context.lineTo(x, y);
  context.closePath();
  context.fill();
}

export const shades: Readonly<Record<FirstShadeKind, Shade>> = {
  palm(sheet) {
    const near = sheet.shape(sheetCorner, (context) => drawPalmLeaf(context, [[0.05, -0.06], [-0.2, 0], [-0.46, 0.12], [-0.66, 0.42]], 0.3, 3, 38));
    const far = sheet.shape(sheetCorner, (context) => drawPalmLeaf(context, [[0.06, 0.1], [-0.06, 0.22], [-0.16, 0.42], [-0.2, 0.74]], 0.24, 9, 40));
    return (softness) => fadedAtEdge(sheet, together(sheet.penumbra(near, 0.0034 * softness, 0.0105 * softness, fromCorner(0.85)), lighter(sheet.blurred(far, 0.012 * softness), 0.8)));
  },
  branch(sheet) {
    const near = sheet.shape(sheetCorner, (context) => drawBranch(context, [[0.04, 0.02], [-0.22, 0.05], [-0.42, 0.2], [-0.7, 0.22]], 11, 15, 0.1));
    const far = sheet.shape(sheetCorner, (context) => {
      drawBranch(context, [[0.03, 0.3], [-0.12, 0.34], [-0.24, 0.46], [-0.34, 0.62]], 23, 12, 0.095);
      drawBranch(context, [[-0.42, -0.06], [-0.52, -0.02], [-0.66, 0.02], [-0.86, 0.02]], 5, 10, 0.085);
    });
    return (softness) => fadedAtEdge(sheet, together(sheet.penumbra(near, 0.003 * softness, 0.011 * softness, fromCorner(0.8)), lighter(sheet.blurred(far, 0.014 * softness), 0.8)));
  },
  fern(sheet) {
    const near = sheet.shape(sheetCorner, (context) => drawFern(context, [[0.05, -0.04], [-0.2, 0.02], [-0.45, 0.16], [-0.6, 0.46]], 0.19, 25));
    const far = sheet.shape(sheetCorner, (context) => {
      drawFern(context, [[0.04, 0.12], [-0.06, 0.24], [-0.2, 0.42], [-0.22, 0.68]], 0.15, 21);
      drawFern(context, [[-0.2, -0.08], [-0.42, -0.06], [-0.68, 0], [-0.86, 0.16]], 0.14, 21);
    });
    return (softness) => fadedAtEdge(sheet, together(sheet.penumbra(near, 0.0026 * softness, 0.0062 * softness, fromCorner(0.85)), lighter(sheet.blurred(far, 0.0075 * softness), 0.8)));
  },
  monstera(sheet) {
    const near = sheet.shape(sheetCorner, (context) => {
      drawStem(context, [[0.05, -0.1], [-0.02, 0], [-0.06, 0.02], [-0.1, 0.06]], 0.012, 0.009);
      drawMonstera(context, -0.1, 0.06, 2.62, 0.43, 0.9, 5);
    });
    const far = sheet.shape(sheetCorner, (context) => {
      drawStem(context, [[0.08, 0.2], [0.03, 0.24], [0.01, 0.3], [-0.03, 0.36]], 0.012, 0.009);
      drawMonstera(context, -0.03, 0.36, 2.1, 0.34, 0.8, 8);
      drawMonstera(context, -0.52, -0.08, 2.75, 0.3, 0.75, 2);
    });
    return (softness) => fadedAtEdge(sheet, together(sheet.penumbra(near, 0.0045 * softness, 0.014 * softness, fromCorner(0.75)), lighter(sheet.blurred(far, 0.013 * softness), 0.8)));
  },
  canopy(sheet) {
    const next = numbersFrom(41);
    // Leaves nearly everywhere, with fewer around some places.
    const clearings = [[0.3, 0.21, 0.17], [0.64, 0.37, 0.2], [0.14, 0.52, 0.13], [0.88, 0.13, 0.13], [0.92, 0.59, 0.14], [0.42, 0.6, 0.12], [0.58, 0.05, 0.1], [0.06, 0.08, 0.08],
      [-0.12, 0.3, 0.13], [1.1, 0.36, 0.13], [0.1, -0.2, 0.14], [0.42, -0.24, 0.16], [0.76, -0.18, 0.13], [1.08, -0.16, 0.13], [0.06, 0.88, 0.14], [0.34, 0.9, 0.13], [0.66, 0.86, 0.17], [1.02, 0.92, 0.14]] as const;
    const openAt = (x: number, y: number) => clearings.reduce((most, [atX, atY, size]) => Math.max(most, Math.exp(-((x - atX) ** 2 * 0.7 + (y - atY) ** 2) / size ** 2)), 0);
    const leaves = (count: number, size: number, open: number) => sheet.shape(room, (context) => {
      for (let i = 0; i < count; i++) {
        const [x, y] = [next() * SHEET_UNITS - room.x, next() * SHEET_UNITS - room.y];
        if (next() < openAt(x, y) * open) continue;
        const long = size * (0.6 + next() * 0.8);
        drawLeaf(context, x, y, next() * Math.PI * 2, long, long * (0.16 + next() * 0.2), (next() - 0.5) * 0.3);
      }
    });
    const [high, lower, lowest] = [leaves(1820, 0.085, 0.92), leaves(2880, 0.06, 0.55), leaves(4400, 0.045, 0.3)];
    // Twigs that hang lower reach into the light, and their leaves can be made out.
    const twigs = sheet.shape(room, (context) => {
      for (const [k, [x, y, size]] of clearings.entries()) for (let i = 0; i < 3; i++) {
        const angle = 2 * Math.PI * (k * 0.37 + i / 3 + next() * 0.12);
        const point = (away: number, turn: number): Pair => [x + Math.cos(angle + turn) * size * away * 1.15, y + Math.sin(angle + turn) * size * away];
        drawBranch(context, [point(1.75, 0), point(1.35, 0.14), point(0.95, 0.2), point(0.62, 0.02)], 100 + k * 9 + i, 8, 0.052, false);
      }
    });
    return (softness) => {
      // Spots of three sizes, by how high the gaps are.
      const [wide, small, tiny] = [sheet.throughGaps(high, 0.024 * softness), sheet.throughGaps(lower, 0.0105 * softness), sheet.throughGaps(lowest, 0.006 * softness)];
      const light = wide.map((_, i) => Math.exp(-1.25 * (2.9 * (1 - wide[i]!) ** 1.25 + 2.3 * (1 - small[i]!) ** 1.5 + 1.3 * (1 - tiny[i]!) ** 1.6)));
      const hanging = sheet.penumbra(twigs, 0.0026 * softness, 0.0075 * softness, (x, y) => 0.5 + 0.5 * Math.sin(x * 9 + y * 6));
      return lighter(together(sheet.blurred(light, 0.0032 * softness), lighter(hanging, 0.72)), 0.95);
    };
  },
  window(sheet) {
    const at = slanted(0.27, -0.08, 0.72, 0.8, 0.24, 0.09);
    const wall = sheet.shape(room, (context) => {
      fillAround(context);
      for (let i = 0; i < 2; i++) for (let j = 0; j < 3; j++) {
        const [left, right, top, bottom] = [i / 2 + 0.018, (i + 1) / 2 - 0.018, j / 3 + 0.014, (j + 1) / 3 - 0.014];
        fillPoints(context, [at(left, top), at(right, top), at(right, bottom), at(left, bottom)]);
      }
    });
    return (softness) => inRoom(sheet, sheet.penumbra(wall, 0.004 * softness, 0.014 * softness, downTheWall(0.66)));
  },
  blinds(sheet) {
    const at = slanted(0.27, -0.12, 0.86, 0.92, 0.27, 0.17), count = 16;
    const wall = sheet.shape(room, (context) => {
      fillAround(context);
      for (let i = 0; i < count; i++) fillPoints(context, [at(0, i / count), at(1, i / count), at(1, (i + 0.62) / count), at(0, (i + 0.62) / count)]);
      context.globalCompositeOperation = "source-over";
      for (const across of [0.2, 0.8]) drawLine(context, ...at(across, 0), ...at(across, 1), 0.004);
    });
    return (softness) => inRoom(sheet, sheet.penumbra(wall, 0.0036 * softness, 0.0095 * softness, downTheWall(0.66)));
  },
  curtain(sheet) {
    const at = slanted(0.17, -0.06, 0.92, 0.84, 0.14, 0.05);
    const wall = sheet.shape(room, (context) => {
      fillAround(context);
      fillPoints(context, [at(0, 0), at(1, 0), at(1, 1), at(0, 1)]);
    });
    // Thin cloth in folds: it covers more of the sun where more of it is behind each other.
    const wave = (at: number) => 0.5 + 0.5 * Math.sin(2 * Math.PI * at + 1.1 * Math.sin(2 * Math.PI * at * 0.37 + 1));
    const folds = sheet.map(wall, (_, x, y) => {
      const down = y - room.y, across = 7.4 * (x - room.x + down * 0.2 + 0.018 * Math.sin(down * 5.2 + 0.6) + 0.03 * down ** 2);
      const fold = (0.62 * wave(across) ** 1.7 + 0.26 * wave(across * 2.13 + 0.3) ** 2 + 0.14 * wave(across * 0.41 + 0.2)) * (0.8 + 0.25 * down);
      return Math.max(0, Math.min(0.92, fold));
    });
    return (softness) => inRoom(sheet, sheet.blurred(together(sheet.penumbra(wall, 0.006 * softness, 0.02 * softness, downTheWall(0.66)), folds), 0.006 * softness));
  },
  sill(sheet) {
    const at = slanted(0.2, -0.08, 0.78, 0.7, 0.17, 0.07);
    const wall = sheet.shape(room, (context) => {
      fillAround(context);
      for (const [left, right] of [[0, 0.485], [0.515, 1]] as const) for (const [top, bottom] of [[0, 0.27], [0.295, 1]] as const)
        fillPoints(context, [at(left, top), at(right, top), at(right, bottom), at(left, bottom)]);
    });
    const plant = sheet.shape(room, (context) => {
      context.translate(...at(0.64, 0.95));
      context.transform(1, 0.09, -0.24, 1, 0, 0);
      drawPot(context, 0.17);
      drawPlant(context, 0.17);
    });
    return (softness) => inRoom(sheet, together(sheet.penumbra(wall, 0.004 * softness, 0.013 * softness, downTheWall(0.6)), sheet.penumbra(plant, 0.004 * softness, 0.008 * softness, (_, y) => 1 - (y - room.y) / 0.6)));
  },
};

/** Stands on 0, 0. */
function drawPot(context: Context, size: number): void {
  context.beginPath();
  context.moveTo(-size * 0.43, -size * 0.7);
  context.bezierCurveTo(-size * 0.46, -size * 0.36, -size * 0.34, -size * 0.1, -size * 0.26, 0);
  context.quadraticCurveTo(0, size * 0.09, size * 0.26, 0);
  context.bezierCurveTo(size * 0.34, -size * 0.1, size * 0.46, -size * 0.36, size * 0.43, -size * 0.7);
  context.fill();
  for (const [y, half] of [[-0.8, 0.5], [-0.7, 0.49]] as const) {
    context.beginPath();
    context.ellipse(0, size * y, size * half, size * 0.1, 0, 0, Math.PI * 2);
    context.fill();
  }
  context.fillRect(-size * 0.495, -size * 0.8, size * 0.99, size * 0.1);
}

function drawPlant(context: Context, potSize: number): void {
  const next = numbersFrom(31), top = -potSize * 0.8, count = 17;
  for (let i = 0; i < count; i++) {
    const side = i / (count - 1) - 0.5, long = 0.13 + 0.16 * (1 - Math.abs(side) * 1.15) + next() * 0.045, angle = -Math.PI / 2 + side * 2.5;
    const end: Pair = [Math.cos(angle) * long + side * 0.06, top + Math.sin(angle) * long + Math.abs(side) * 0.07];
    const stem: Curve = [[side * potSize * 0.7, top + 0.01], [side * potSize * 0.95, top - long * 0.42], [end[0] * 0.72, end[1] + long * 0.1], end];
    drawStem(context, stem, 0.0048, 0.0022);
    const tip = along(stem, 1);
    drawLeaf(context, tip.x, tip.y, tip.angle + side * 0.8, 0.078 + next() * 0.03, 0.022 + next() * 0.014, side * 0.25);
    for (const [part, first] of [[0.34, 1], [0.56, -1], [0.78, 1]] as const) {
      const { x, y, angle } = along(stem, part), size = 0.05 + next() * 0.025;
      drawLeaf(context, x, y, angle + (i % 2 ? first : -first) * (0.7 + next() * 0.4), size, size * (0.22 + next() * 0.12), side * 0.2);
    }
  }
}
