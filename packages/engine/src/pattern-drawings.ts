/** What the drawn patterns are made of. All lengths are in hundredths of a drawing's side, from its top left corner. */

/** Points in pairs of x and y. */
type Points = readonly number[];

interface Line {
  readonly kind: "line";
  readonly points: Points;
  /** Widths at the start and at the end. */
  readonly from: number;
  readonly to: number;
  /** Paint that has run: its edge is sharp, also where the other lines are sprayed. */
  readonly isWet?: boolean;
}

interface Area {
  readonly kind: "area";
  readonly points: Points;
  /** Taken out of the areas before it. */
  readonly isHole?: boolean;
}

export type PatternDrawing = readonly (Line | Area)[];

/** A smooth curve through these points. */
function through(points: Points, isClosed = false, steps = 8): number[] {
  const count = points.length / 2;
  const at = (i: number) => {
    const j = isClosed ? (i + count) % count : Math.max(0, Math.min(count - 1, i));
    return [points[j * 2]!, points[j * 2 + 1]!] as const;
  };
  const curve: number[] = [];
  for (let i = 0; i < (isClosed ? count : count - 1); i++) {
    const [before, from, to, after] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let step = 0; step < steps; step++) {
      const t = step / steps;
      for (const side of [0, 1] as const) curve.push(0.5 * (2 * from[side] + (to[side] - before[side]) * t + (2 * before[side] - 5 * from[side] + 4 * to[side] - after[side]) * t * t + (3 * from[side] - before[side] - 3 * to[side] + after[side]) * t * t * t));
    }
  }
  curve.push(...at(isClosed ? 0 : count - 1));
  return curve;
}

const curve = (points: Points, from: number, to = from): Line => ({ kind: "line", points: through(points), from, to });
const loop = (points: Points, width: number): Line => ({ kind: "line", points: through(points, true), from: width, to: width });
const straight = (points: Points, from: number, to = from): Line => ({ kind: "line", points, from, to });
const round = (x: number, y: number, radius: number, high = radius): Points => Array.from({ length: 25 }, (_, i) => [x + radius * Math.cos((i / 24) * 2 * Math.PI), y + high * Math.sin((i / 24) * 2 * Math.PI)]).flat();
const ring = (x: number, y: number, radius: number, width: number, high = radius): Line => straight(round(x, y, radius, high), width);
const dot = (x: number, y: number, radius: number): Line => straight([x, y, x + 0.01, y], radius * 2);
const area = (points: Points): Area => ({ kind: "area", points });
const soft = (points: Points): Area => ({ kind: "area", points: through(points, true) });
const hole = (points: Points): Area => ({ kind: "area", points, isHole: true });
/** Paint that ran down from here. */
const drip = (x: number, y: number, length: number, width = 2.2): Line[] => [
  { kind: "line", points: [x, y, x + 0.3, y + length * 0.6, x, y + length], from: width, to: width * 0.75, isWet: true },
  { kind: "line", points: [x, y + length - 0.5, x, y + length + 0.8], from: width * 1.35, to: width * 1.5, isWet: true },
];
const starPoints = (x: number, y: number, radius: number, inner = 0.42, points = 5, turn = 0): number[] => Array.from({ length: points * 2 }, (_, i) => {
  const [angle, far] = [turn + (i * Math.PI) / points, i % 2 === 0 ? radius : radius * inner];
  return [x + far * Math.sin(angle), y - far * Math.cos(angle)];
}).flat();
const closed = (points: Points): number[] => [...points, points[0]!, points[1]!];
const heartPoints = (x: number, y: number, size: number): number[] => Array.from({ length: 41 }, (_, i) => {
  const t = (i / 40) * 2 * Math.PI;
  return [x + (size / 34) * 16 * Math.sin(t) ** 3, y - (size / 34) * (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t))];
}).flat();

/** Even numbers from 0 to 1, always the same. */
function numbersFrom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

/** Marks without any meaning, as somebody leaves them on a wall. */
const graffiti: readonly PatternDrawing[] = [
  // Loops with a long stroke under them.
  [curve([4, 38, 16, 18, 24, 26, 17, 52, 26, 62, 38, 40, 44, 20, 50, 34, 44, 60, 56, 62, 66, 38, 74, 22, 80, 34, 72, 58, 84, 62, 97, 40], 7, 5), curve([8, 82, 40, 74, 78, 73, 98, 66], 5.5, 1.5), ...drip(26, 63, 22), ...drip(56, 63, 14, 1.8), ...drip(82, 62, 27, 2.4)],
  // A crown.
  [curve([14, 78, 12, 60, 8, 34], 7), straight([8, 34, 28, 56, 47, 20, 66, 56, 90, 30], 7), curve([90, 30, 86, 60, 84, 78], 7), curve([12, 79, 48, 83, 86, 78], 7.5, 6), ...drip(30, 82, 17), ...drip(66, 82, 11, 1.8)],
  // A spiral.
  [curve([52, 50, 58, 44, 64, 52, 54, 63, 41, 54, 45, 36, 64, 30, 79, 46, 72, 72, 48, 80, 26, 66, 24, 38, 42, 16, 70, 12, 94, 24], 5.5, 7.5), ...drip(48, 80, 16)],
  // An arrow with a bend.
  [curve([6, 72, 22, 40, 42, 44, 46, 66, 34, 72, 32, 54, 52, 34, 88, 28], 8, 7), straight([68, 12, 91, 28, 74, 50], 7.5), ...drip(24, 44, 20, 2), ...drip(41, 71, 13)],
  // A star without lifting the hand.
  [straight([20, 90, 50, 8, 82, 88, 8, 38, 94, 36, 20, 90], 6.5), ...drip(20, 90, 9), ...drip(82, 88, 13, 2)],
  // Scribble, fast.
  [curve([4, 62, 20, 24, 16, 74, 34, 22, 31, 78, 49, 24, 46, 78, 64, 24, 62, 76, 80, 26, 78, 74, 97, 30], 6, 4.5), ...drip(31, 76, 19, 2), ...drip(62, 75, 11)],
  // A heart in two strokes.
  [curve([50, 88, 24, 62, 10, 38, 20, 18, 38, 18, 50, 36], 8, 6.5), curve([48, 38, 60, 17, 80, 16, 91, 34, 80, 60, 48, 91], 6.5, 8), ...drip(50, 90, 13, 2.4), ...drip(27, 66, 16, 1.8)],
  // Lightning.
  [straight([62, 4, 26, 52, 54, 50, 34, 97, 80, 38, 52, 41, 62, 4], 6), ...drip(54, 71, 16, 1.8)],
  // Two crosses and a halo.
  [straight([12, 34, 38, 64], 8, 6), straight([38, 32, 12, 66], 7, 8), straight([62, 34, 88, 64], 8, 6), straight([88, 32, 62, 66], 7, 8), ring(50, 14, 30, 5, 7), ...drip(13, 66, 19), ...drip(87, 64, 12, 2)],
  // A thick band that fades as the can moves away.
  [curve([4, 44, 34, 58, 62, 40, 98, 50], 21, 8), ...drip(22, 60, 28, 2.6), ...drip(31, 63, 15, 2), ...drip(43, 60, 23, 2.2)],
  // A cloud of fat curves.
  [curve([14, 66, 6, 48, 20, 36, 30, 38, 36, 18, 58, 16, 66, 32, 84, 30, 94, 48, 84, 66, 50, 70, 14, 66], 7), ...drip(34, 70, 18), ...drip(62, 70, 25, 2.4), ...drip(76, 68, 10, 1.8)],
  // Three quick waves.
  [curve([6, 30, 24, 18, 42, 32, 60, 20, 78, 32, 96, 20], 6, 4), curve([4, 54, 24, 42, 42, 56, 60, 44, 78, 56, 94, 46], 6.5, 4), curve([10, 78, 26, 66, 44, 80, 62, 68, 82, 78], 6, 3), ...drip(42, 57, 15, 1.8)],
];

const PEN = 3;
const doodles: readonly PatternDrawing[] = [
  // Sun.
  [ring(50, 50, 17, PEN), ...Array.from({ length: 9 }, (_, i) => {
    const angle = (i / 9) * 2 * Math.PI + 0.2, far = i % 2 ? 40 : 44;
    return straight([50 + 26 * Math.cos(angle), 50 + 26 * Math.sin(angle), 50 + far * Math.cos(angle), 50 + far * Math.sin(angle)], PEN);
  })],
  // Cloud.
  [loop([22, 68, 10, 58, 18, 44, 30, 44, 36, 28, 56, 26, 66, 40, 82, 40, 92, 54, 82, 68, 52, 69], PEN)],
  // Flower.
  [ring(50, 38, 8, PEN), ...Array.from({ length: 6 }, (_, i) => ring(50 + 17 * Math.cos((i / 6) * 2 * Math.PI), 38 + 17 * Math.sin((i / 6) * 2 * Math.PI), 9, PEN)), curve([50, 64, 47, 80, 52, 98], PEN), curve([49, 84, 62, 72, 74, 74, 66, 86, 50, 88], PEN)],
  // Heart, not quite closed.
  [curve([51, 84, 24, 60, 12, 38, 22, 20, 40, 22, 50, 38, 60, 20, 80, 20, 88, 38, 76, 62, 55, 81], PEN)],
  // Lightning.
  [straight(closed([58, 6, 28, 54, 48, 54, 38, 94, 74, 42, 53, 43]), PEN)],
  // Paper plane.
  [straight(closed([8, 46, 92, 14, 62, 86, 44, 60]), PEN), straight([92, 14, 44, 60, 42, 84, 54, 72], PEN)],
  // Smile.
  [ring(50, 50, 38, PEN), dot(37, 40, 3.4), dot(63, 40, 3.4), curve([30, 58, 40, 70, 60, 70, 70, 57], PEN)],
  // Planet.
  [ring(50, 50, 24, PEN), curve([27, 60, 8, 72, 16, 78, 50, 62, 84, 38, 92, 24, 74, 32], PEN), dot(43, 42, 2.6), dot(56, 52, 1.8)],
  // Crown.
  [straight(closed([14, 78, 10, 32, 32, 54, 50, 22, 68, 54, 90, 32, 86, 78]), PEN), dot(50, 14, 3), dot(9, 24, 3), dot(91, 24, 3)],
  // Moon with a small star.
  [curve([56, 10, 30, 18, 20, 46, 32, 74, 60, 84, 78, 76, 58, 66, 48, 46, 50, 24, 57, 11], PEN), straight(closed(starPoints(78, 32, 13, 0.45)), PEN * 0.9)],
  // Notes.
  [straight([32, 74, 32, 22, 78, 12, 78, 64], PEN), straight([32, 36, 78, 26], PEN), ring(24, 75, 9, PEN, 7), ring(70, 65, 9, PEN, 7)],
  // Spiral.
  [curve([50, 52, 56, 46, 60, 54, 50, 62, 40, 52, 46, 38, 62, 36, 72, 52, 62, 72, 40, 74, 26, 56, 32, 32, 54, 22, 78, 32], PEN)],
  // Star in one go.
  [straight([24, 86, 50, 10, 78, 86, 12, 40, 90, 39, 26, 85], PEN)],
  // Cactus.
  [curve([40, 88, 40, 30, 50, 16, 60, 30, 60, 88], PEN), curve([40, 62, 22, 60, 20, 40], PEN), curve([60, 54, 78, 52, 80, 34], PEN), curve([26, 88, 50, 90, 76, 88], PEN), straight([50, 36, 50, 44], PEN), straight([49, 58, 49, 66], PEN)],
  // Mountains.
  [straight([6, 80, 36, 28, 54, 58, 66, 42, 94, 80], PEN), straight([27, 44, 35, 50, 40, 43, 46, 46], PEN), curve([4, 82, 50, 80, 96, 82], PEN)],
  // Mug.
  [curve([24, 34, 26, 78, 34, 86, 60, 86, 68, 78, 70, 34, 24, 34], PEN), curve([70, 44, 88, 44, 88, 66, 68, 68], PEN), curve([38, 24, 34, 17, 42, 12, 38, 5], PEN), curve([54, 24, 50, 17, 58, 12, 54, 5], PEN)],
];

/** Small things between the doodles. */
const between: readonly PatternDrawing[] = [
  [straight([50, 22, 50, 78], 7), straight([22, 50, 78, 50], 7)],
  [ring(50, 50, 24, 7)],
  [curve([10, 56, 24, 40, 40, 58, 56, 40, 72, 58, 90, 42], 7)],
  [dot(30, 58, 7), dot(56, 36, 7), dot(72, 66, 7)],
];

/** Fingers and drops around a wet middle. */
function splash(seed: number): PatternDrawing {
  const next = numbersFrom(seed);
  const middle = 15 + next() * 7;
  const count = 15 + Math.floor(next() * 6);
  const parts: (Line | Area)[] = [soft(Array.from({ length: 14 }, (_, i) => {
    const angle = (i / 14) * 2 * Math.PI, far = middle * (0.85 + 0.4 * next());
    return [50 + far * Math.cos(angle), 50 + far * Math.sin(angle)];
  }).flat())];
  for (let i = 0; i < count; i++) {
    const angle = ((i + next() * 0.8) / count) * 2 * Math.PI, far = middle + 5 + next() ** 1.8 * 27;
    const at = (distance: number) => [50 + distance * Math.cos(angle), 50 + distance * Math.sin(angle)];
    const thick = 1 + next() * 1.8;
    parts.push(straight([...at(middle * 0.7), ...at(middle * 1.2)], thick * 4.5, thick * 1.7), straight([...at(middle * 1.2), ...at(far)], thick * 1.7, thick * 0.8), dot(...(at(far) as [number, number]), thick * (0.8 + next() * 0.8)));
    if (next() < 0.55) parts.push(straight([...at(far + 3 + next() * 3), ...at(far + 6 + next() * 6)], thick * 1.2, thick * 1.9));
  }
  return parts;
}

function leaf(x: number, y: number, length: number, wide: number, degrees: number, hasVein = true): Area[] {
  const angle = (degrees * Math.PI) / 180;
  const at = (along: number, across: number) => [x + along * Math.cos(angle) - across * Math.sin(angle), y + along * Math.sin(angle) + across * Math.cos(angle)];
  const side = (sign: number) => Array.from({ length: 11 }, (_, i) => at((i / 10) * length, sign * wide * Math.sin(Math.PI * (i / 10) ** 0.8) * (1 - 0.025 * i)));
  const vein = hole([...at(length * 0.12, 0.7), ...at(length * 0.86, 0.15), ...at(length * 0.86, -0.15), ...at(length * 0.12, -0.7)]);
  return [area([...side(1), ...side(-1).reverse()].flat()), ...(hasVein ? [vein] : [])];
}

const leaves: readonly PatternDrawing[] = [
  // A twig with leaves on both sides.
  [...([[84, 1], [66, 1], [48, 1], [32, 0.8]] as const).flatMap(([y, size]) => [...leaf(49, y, 32 * size, 8 * size, -38), ...leaf(49, y - 6, 32 * size, 8 * size, -142)]), ...leaf(50, 20, 20, 6, -90), curve([50, 98, 46, 70, 52, 40, 50, 14], 2.2, 1.2)],
  // One large leaf.
  [...leaf(18, 84, 92, 21, -48), curve([4, 98, 12, 90, 20, 82], 2.4)],
  // Round leaves along a twig.
  [...([[26, 76, 10], [41, 58, 9.5], [56, 44, 8.5], [70, 30, 7]] as const).flatMap(([x, y, r]) => [soft([x - 2, y - 1, x - r * 1.1, y - r * 0.5, x - r, y - r * 1.7, x - r * 0.1, y - r * 1.3]), soft([x + 1, y + 2, x + r * 0.5, y + r * 1.1, x + r * 1.7, y + r, x + r * 1.3, y + r * 0.1])]), ...leaf(82, 20, 18, 5.5, -45, false), curve([14, 92, 34, 66, 56, 44, 88, 14], 2, 1.2)],
  // Fern.
  [curve([50, 96, 50, 60, 56, 30, 68, 8], 2, 0.8), ...Array.from({ length: 9 }, (_, i) => {
    const t = i / 9, x = 50 + 18 * t ** 2.2, y = 88 - 78 * t, size = 30 * (1 - t * 0.75) * Math.min(1, 0.5 + i * 0.25);
    return [...leaf(x, y, size, size * 0.12, -28 - 14 * t, false), ...leaf(x, y - 3, size, size * 0.12, -152 + 26 * t, false)];
  }).flat()],
  // Three leaves together.
  [...leaf(50, 64, 54, 13, -90), ...leaf(48, 68, 44, 11, -150), ...leaf(52, 68, 44, 11, -30), curve([50, 96, 50, 80, 50, 62], 2.4)],
];

const sparkle = (x: number, y: number, high: number, wide: number): Area => area(Array.from({ length: 48 }, (_, i) => {
  const [across, up] = [Math.cos((i / 48) * 2 * Math.PI), Math.sin((i / 48) * 2 * Math.PI)];
  return [x + wide * Math.sign(across) * Math.abs(across) ** 3.4, y + high * Math.sign(up) * Math.abs(up) ** 3.4];
}).flat());
const sparkles: readonly PatternDrawing[] = [
  [sparkle(50, 50, 48, 32)],
  [sparkle(42, 56, 40, 27), sparkle(80, 22, 17, 12), dot(16, 20, 2.6)],
  [sparkle(50, 50, 34, 34), dot(84, 80, 3), dot(20, 78, 2)],
];
const stars: readonly PatternDrawing[] = [
  [area(starPoints(50, 52, 46, 0.45))],
  [area(starPoints(50, 52, 46, 0.45)), hole(starPoints(50, 52, 34, 0.45))],
  [area(starPoints(34, 58, 30, 0.45)), area(starPoints(76, 28, 18, 0.45, 5, 0.4))],
];
const hearts: readonly PatternDrawing[] = [
  [area(heartPoints(50, 48, 88))],
  [area(heartPoints(50, 48, 88)), hole(heartPoints(50, 48.5, 66))],
  [area(heartPoints(36, 54, 58)), area(heartPoints(78, 26, 32))],
];
const strokes: readonly PatternDrawing[] = [
  [curve([6, 58, 36, 44, 64, 50, 96, 38], 26, 19)],
  [curve([8, 38, 40, 56, 70, 46, 94, 60], 21, 15)],
  [curve([10, 66, 24, 30, 42, 66, 58, 32, 76, 64, 92, 34], 15, 9)],
  [curve([6, 50, 50, 46, 95, 50], 31, 24)],
  [curve([22, 78, 16, 40, 50, 16, 82, 38, 76, 72, 48, 82], 14, 8)],
];

/** The patterns that are drawings, scattered over the background. */
export const patternDrawings = { graffiti, doodles: [...doodles, ...between], splashes: [3, 17, 29, 41, 58, 77, 91].map(splash), strokes, leaves, sparkles, stars, hearts } as const;

/** So much around a drawing is measured as well, for what is sprayed past its lines. */
const AROUND = 30;
/** Pixels on each side of a measured drawing. */
export const MEASURED_SIDE = 128;

/**
 * For each pixel four numbers: how far outside the drawing it is, in shares of its side, and negative inside. How far along the line, also
 * in sides. How far across the line, from -1 to 1. And 1 where the paint has run, else 0.
 */
export function measure(drawing: PatternDrawing): Float32Array<ArrayBuffer> {
  const measured = new Float32Array(MEASURED_SIDE * MEASURED_SIDE * 4);
  const parts = drawing.map((part) => ({ part, pieces: part.kind === "line" ? piecesOf(part) : [] }));
  for (let i = 0; i < MEASURED_SIDE * MEASURED_SIDE; i++) {
    const x = (((i % MEASURED_SIDE) + 0.5) / MEASURED_SIDE) * (100 + 2 * AROUND) - AROUND;
    const y = ((Math.floor(i / MEASURED_SIDE) + 0.5) / MEASURED_SIDE) * (100 + 2 * AROUND) - AROUND;
    let [outside, along, across, wet] = [Infinity, 0, 0, 0];
    for (const { part, pieces } of parts) {
      if (part.kind === "area") {
        const past = outsideArea(part.points, x, y);
        outside = part.isHole ? Math.max(outside, -past) : Math.min(outside, past);
        continue;
      }
      for (const piece of pieces) {
        const [fromX, fromY] = [x - piece.x, y - piece.y];
        const reached = fromX * piece.toX + fromY * piece.toY;
        const at = Math.max(0, Math.min(piece.length, reached));
        const [awayX, awayY] = [fromX - piece.toX * at, fromY - piece.toY * at];
        const half = piece.half + piece.growing * at;
        const farthest = outside + half;
        const squared = awayX * awayX + awayY * awayY;
        if (farthest <= 0 || squared >= farthest * farthest) continue;
        [outside, along, across, wet] = [Math.sqrt(squared) - half, piece.before + reached, (piece.toX * fromY - piece.toY * fromX) / half, part.isWet ? 1 : 0];
      }
    }
    measured.set([outside / 100, along / 100, across, wet], i * 4);
  }
  return measured;
}

/** The straight pieces of a line, each with its direction, and with half its width where it starts. */
function piecesOf({ points, from, to }: Line) {
  const whole = lengthOf(points);
  const growing = (to - from) / whole / 2;
  let before = 0;
  return Array.from({ length: points.length / 2 - 1 }, (_, i) => {
    const [x, y, endX, endY] = points.slice(i * 2, i * 2 + 4) as [number, number, number, number];
    const length = Math.hypot(endX - x, endY - y);
    const piece = { x, y, toX: (endX - x) / length, toY: (endY - y) / length, length, before, half: from / 2 + growing * before, growing };
    before += length;
    return piece;
  });
}

function lengthOf(points: Points): number {
  let length = 0;
  for (let i = 0; i + 3 < points.length; i += 2) length += Math.hypot(points[i + 2]! - points[i]!, points[i + 3]! - points[i + 1]!);
  return length;
}

function outsideArea(points: Points, x: number, y: number): number {
  let [nearest, isInside] = [Infinity, false];
  for (let i = 0, before = points.length - 2; i < points.length; before = i, i += 2) {
    const [startX, startY, endX, endY] = [points[before]!, points[before + 1]!, points[i]!, points[i + 1]!];
    const [sideX, sideY] = [endX - startX, endY - startY];
    const at = Math.max(0, Math.min(1, ((x - startX) * sideX + (y - startY) * sideY) / (sideX * sideX + sideY * sideY || 1)));
    const [awayX, awayY] = [x - startX - sideX * at, y - startY - sideY * at];
    nearest = Math.min(nearest, awayX * awayX + awayY * awayY);
    if (startY > y !== endY > y && x < startX + (sideX * (y - startY)) / sideY) isInside = !isInside;
  }
  return isInside ? -Math.sqrt(nearest) : Math.sqrt(nearest);
}
