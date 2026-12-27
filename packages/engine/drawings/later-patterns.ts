/** What the later patterns are made of: drawings, and how a shader puts them on the canvas. Some have no drawings and are worked out from the place alone. */
import type { LaterPattern, PatternDrawings, PatternPart } from "../src/pattern-on-top.ts";
import { area, closed, curve, dot, hole, leaf, numbersFrom, patternDrawings, ring, round, soft, straight, through, type PatternDrawing, type Points } from "./patterns.ts";

const TURN = 2 * Math.PI;
const times = <T>(count: number, make: (i: number) => T) => Array.from({ length: count }, (_, i) => make(i));
/** Scales and turns points (in degrees, clockwise) around 0, 0, and then moves that to `x` and `y`. */
const placed = (points: Points, x: number, y: number, degrees = 0, scale = 1): number[] => {
  const [cos, sin] = [Math.cos((degrees * Math.PI) / 180) * scale, Math.sin((degrees * Math.PI) / 180) * scale];
  return times(points.length / 2, (i) => [x + points[i * 2]! * cos - points[i * 2 + 1]! * sin, y + points[i * 2]! * sin + points[i * 2 + 1]! * cos]).flat();
};
/** Goes up from 0, 0, and is widest at this share of its length. */
const petal = (from: number, to: number, wide: number, widest = 0.62): number[] => {
  const side = (sign: number) => times(15, (i) => [sign * wide * Math.sin(Math.PI * (i / 14) ** (Math.log(0.5) / Math.log(widest))), -(from + ((to - from) * i) / 14)]);
  return [...side(1), ...side(-1).slice(1, -1).reverse()].flat();
};
const around = (count: number, make: (degrees: number, i: number) => readonly PatternPart[]) => times(count, (i) => make((i * 360) / count, i)).flat();
const at = (degrees: number, far: number, x = 50, y = 50) => [x + far * Math.sin((degrees * Math.PI) / 180), y - far * Math.cos((degrees * Math.PI) / 180)] as const;

/** One drawing for each of its colors. */
type Toned = readonly PatternDrawing[];
/** For a color that a drawing doesn't have: far outside of what is measured. */
const none: PatternDrawing = [dot(-900, -900, 1)];

/** A dark ring in pieces around a warm middle. */
function rosette(seed: number): Toned {
  const next = numbersFrom(seed), pieces = 3 + Math.floor(next() * 3), tall = 0.78 + next() * 0.3, bumps = times(9, () => 0.84 + next() * 0.32);
  const edge = (share: number, radius: number) => {
    const i = (((share % 1) + 1) % 1) * 9, part = (1 - Math.cos((i % 1) * Math.PI)) / 2, far = radius * (bumps[Math.floor(i) % 9]! * (1 - part) + bumps[(Math.floor(i) + 1) % 9]! * part);
    return [50 + far * Math.cos(share * TURN), 50 + far * tall * Math.sin(share * TURN)];
  };
  const starts = times(pieces, (i) => (i + next() * 0.3) / pieces);
  return [
    starts.flatMap((start, i) => {
      const end = (starts[i + 1] ?? starts[0]! + 1) - 0.045 - next() * 0.05, thick = 9 + next() * 7;
      const [share, wide] = [(bit: number) => start + ((end - start) * bit) / 7, (bit: number) => 6 + thick * Math.sin((Math.PI * (bit + 0.6)) / 8.2)];
      return times(7, (bit) => straight([...edge(share(bit), 33), ...edge(share(bit + 0.5), 33), ...edge(share(bit + 1), 33)], wide(bit), wide(bit + 1)));
    }),
    [soft(times(14, (i) => edge(i / 14, 25)).flat())],
  ];
}
function spot(seed: number): Toned {
  const next = numbersFrom(seed), long = 18 + next() * 10, high = 11 + next() * 5;
  return [[soft(times(8, (i) => [50 + long * (0.8 + next() * 0.4) * Math.cos((i / 8) * TURN), 50 + high * (0.8 + next() * 0.4) * Math.sin((i / 8) * TURN)]).flat())], none];
}

// As on a bandana.
const drop = (scale: number) => through(placed([0, 40, -26, 34, -36, 12, -30, -10, -14, -26, 6, -36, 24, -38, 34, -30, 33, -20, 24, -22, 16, -16, 20, -4, 30, 10, 28, 28], 0, 4, 0, scale), true);
const paisley: PatternDrawing = [
  area(placed(drop(1), 50, 50)), hole(placed(drop(0.84), 49.5, 50.6)),
  ...times(17, (i) => {
    const edge = drop(1.17), j = Math.round((i / 17) * (edge.length / 2 - 1));
    return dot(50 + edge[j * 2]!, 50 + edge[j * 2 + 1]!, 1.9);
  }),
  ...around(7, (degrees) => [area(placed(petal(4.5, 14, 3.4), 47, 64, degrees))]), dot(47, 64, 3),
  curve([36, 47, 41, 36, 52, 27, 66, 22], 2.6, 1.8),
  ...([[37, 44, 115], [41, 37, 130], [48, 30, 150], [57, 25, 167]] as const).map(([x, y, degrees]) => area(placed(petal(0, 11, 2.7), x, y, degrees))),
  ...([[62, 47], [65, 55], [66, 63.5], [64, 72], [58, 79], [49, 82.5], [39, 81], [31, 75], [27.5, 66.5], [28, 57]] as const).map(([x, y]) => dot(x, y, 2.1)),
];
const mirrored = (drawing: PatternDrawing): PatternDrawing => drawing.map(([what, from, to, ...points]) => [what!, from!, to!, ...points.map((n, i) => (i % 2 ? n : 100 - n))]);
const bandanaFlower: PatternDrawing = [...around(8, (degrees) => [area(placed(petal(10, 34, 7.5), 50, 50, degrees)), dot(...at(degrees + 22.5, 40), 3.2)]), ring(50, 50, 7, 3.4)];

const blockPrint: Toned = [
  [...around(6, (degrees) => [area(placed(petal(5, 21, 7.4, 0.68), 50, 33, degrees))]), ...[27, 73].flatMap((x) => around(5, (degrees) => [area(placed(petal(0, 9.5, 4.3, 0.7), x, 57, degrees))]))],
  [curve([50, 56, 49, 74, 52, 95], 2.8, 2.2), curve([50, 78, 38, 74, 28, 66], 2.2, 1.6), curve([50, 78, 62, 74, 72, 66], 2.2, 1.6), ...leaf(50, 88, 24, 5.4, -160), ...leaf(51, 88, 24, 5.4, -20), ...leaf(49, 66, 13, 3.2, -150, false), ...leaf(51, 66, 13, 3.2, -30, false)],
  [dot(50, 33, 4.6), ...around(6, (degrees) => [dot(...at(degrees + 30, 21, 50, 33), 1.7)])],
];
const smallPrint: Toned = [around(5, (degrees) => [area(placed(petal(6, 25, 9, 0.7), 50, 50, degrees))]), around(5, (degrees) => [area(placed(petal(12, 34, 3.4), 50, 50, degrees + 36))]), [dot(50, 50, 6.5)]];

/** Rings of petals and dots, as laid with colored powder. */
const rangoli: Toned = [
  [...around(8, (degrees) => [area(placed(petal(17, 37, 7.5, 0.6), 50, 50, degrees)), hole(placed(petal(21.5, 32.5, 3.6, 0.6), 50, 50, degrees))]), ...around(16, (degrees) => [dot(...at(degrees + 11.25, 48.5), 1.7)])],
  around(8, (degrees) => [area(placed(petal(27, 45, 6.6, 0.55), 50, 50, degrees + 22.5)), area(placed(petal(5.5, 14, 3.5), 50, 50, degrees))]),
  [...around(8, (degrees) => [dot(...at(degrees + 22.5, 17.5), 2.2), area(placed(petal(22.5, 31, 2.3), 50, 50, degrees)), dot(...at(degrees, 42.5), 2.4)]), dot(50, 50, 4)],
];
const smallRangoli: Toned = [around(8, (degrees) => [area(placed(petal(12, 40, 8.6), 50, 50, degrees))]), [ring(50, 50, 8.5, 5)], around(8, (degrees) => [dot(...at(degrees + 22.5, 39), 3.4)])];

/** As painted with rice paste on a floor. */
const alpona: PatternDrawing = [
  ...around(12, (degrees) => [area(placed(petal(20, 33, 4.3, 0.66), 50, 50, degrees))]), ring(50, 50, 17, 1.9), ...around(8, (degrees) => [area(placed(petal(3.5, 13.5, 3.5, 0.66), 50, 50, degrees))]),
  ...around(12, (degrees) => [straight(times(9, (i) => at(degrees - 15 + (i / 8) * 30, 36 + 7.5 * Math.sin((i / 8) * Math.PI))).flat(), 1.9), dot(...at(degrees, 48.5), 1.7)]),
];
const vine: PatternDrawing = [
  curve([50, 98, 44, 80, 54, 62, 48, 44, 52, 26, 50, 6], 2.8, 2.2), area(placed(petal(0, 13, 4), 50, 9)),
  ...([[47, 84, -1, 1], [51, 70, 1, 1], [51, 55, -1, 0.95], [48.5, 41, 1, 0.9], [51, 28, -1, 0.8]] as const).flatMap(([x, y, side, size]) => [
    curve(placed([0, 0, 2, -10, 0, -20, -7, -24, -11, -18, -6, -14], x, y, side * 42, size), 2.2, 1.6), area(placed(petal(3, 17, 4.6), x, y, side * 92, size)),
  ]),
];

/** A piece of broken stone. */
function chip(seed: number): PatternDrawing {
  const next = numbersFrom(seed), corners = 4 + Math.floor(next() * 3), long = 0.72 + next() * 0.5;
  return [area(times(corners, (i) => {
    const angle = ((i + (next() - 0.5) * 0.65) / corners) * TURN, far = 32 + next() * 14;
    return [50 + far * long * Math.cos(angle), 50 + (far / Math.sqrt(long)) * 0.82 * Math.sin(angle)];
  }).flat())];
}

const daisy = (petals: number, long: number, wide: number): Toned => [around(petals, (degrees, i) => [area(placed(petal(9, long * (0.94 + ((i * 7) % 3) * 0.05), wide, 0.74), 50, 50, degrees + ((i * 5) % 3) * 2 - 2))]), [dot(50, 50, 11)]];

const puffs = (...all: readonly (readonly [x: number, y: number, radius: number])[]): PatternDrawing => {
  const [left, right] = [all[0]!, all.at(-1)!];
  return [...all.map(([x, y, radius]) => dot(x, y, radius)), area([left[0], left[1], ...all.slice(1, -1).flatMap(([x, y]) => [x, y]), right[0], right[1], right[0], 69, left[0], 69])];
};
const clouds = [puffs([17, 58, 11], [35, 46, 18], [58, 42, 21], [82, 56, 13]), puffs([20, 57, 12], [42, 45, 20], [66, 52, 16], [85, 60, 9]), puffs([26, 56, 13], [50, 46, 19], [74, 57, 12]), puffs([12, 60, 9], [28, 52, 15], [48, 44, 17], [67, 50, 15], [86, 59, 10])];

const flake = (make: (arm: (points: Points) => number[]) => readonly PatternPart[]): PatternDrawing => around(6, (degrees) => make((points) => placed(points, 50, 50, degrees)));
const twigs = (from: number, long: number) => [-long, -from - long * 0.8, 0, -from, long, -from - long * 0.8];
const snowflakes: readonly PatternDrawing[] = [
  flake((arm) => [straight(arm([0, 0, 0, -46]), 4), straight(arm(twigs(16, 9)), 3.6), straight(arm(twigs(28, 10)), 3.6)]),
  flake((arm) => [straight(arm([0, -8, 0, -45]), 3.8), straight(arm(twigs(27, 13)), 3.6), area(arm([0, -8, 6, -16, 0, -24, -6, -16]))]),
  [...flake((arm) => [straight(arm([0, 0, 0, -38]), 4), area(arm(round(0, -43, 4))), straight(arm(twigs(22, 9)), 3.6)]), straight(closed(times(6, (i) => at(i * 60, 13)).flat()), 3.4)],
  flake((arm) => [area(arm(petal(4, 34, 6.5, 0.5))), area(arm(round(0, -42, 3.4))), straight(arm([-13, -27, 0, -13, 13, -27]), 3)]),
];

/** A leaf with slits between its ribs, which are open at its edge. */
const slits = [[37, 66, -112, 42], [36, 51, -88, 42], [38, 36, -66, 42], [42, 24, -42, 34], [64, 66, 112, 42], [65, 51, 88, 42], [63, 36, 66, 42], [59, 24, 42, 34]] as const;
const monstera: PatternDrawing = [
  soft([50, 96, 50, 78, 36, 86, 20, 78, 9, 58, 12, 34, 26, 16, 44, 7, 56, 3, 68, 10, 84, 24, 92, 44, 88, 68, 74, 82, 60, 84]), hole([48.9, 90, 49.4, 12, 51, 12, 51.4, 90]),
  ...slits.map(([x, y, degrees, long]) => hole(placed([-1.1, 0, -4.6, -long, 4.6, -long, 1.1, 0], x, y, degrees))), curve([50, 78, 51, 90, 47, 104], 3.4, 2.8),
];
const palm: PatternDrawing = [curve([30, 104, 40, 74, 50, 46, 54, 8], 3.2, 1.6), ...times(12, (i) => {
  const t = i / 12, [x, y, long] = [35 + 18 * t ** 0.75, 90 - 78 * t, 46 * Math.sin(Math.PI * (0.26 + t * 0.62)) + 4];
  return [...leaf(x, y, long, 4, -168 + 62 * t, false), ...leaf(x, y, long, 4, 2 - 72 * t, false)];
}).flat()];
const banana: PatternDrawing = [
  soft([50, 98, 34, 84, 27, 60, 30, 34, 42, 12, 52, 2, 62, 14, 72, 36, 73, 62, 66, 84]), hole([49.2, 92, 51, 12, 52.4, 12, 51.2, 92]),
  ...times(7, (i) => [hole(placed([0, -0.7, 26, -1.3, 26, 1.3, 0, 0.7], 52, 80 - i * 10, -32)), hole(placed([0, -0.7, -26, -1.3, -26, 1.3, 0, 0.7], 49, 80 - i * 10, 32))]).flat(), curve([50, 92, 50, 100, 47, 108], 3.4, 2.8),
];

const eye = (x: number) => area(round(x, 41, 4.2, 7));
const smileys: readonly Toned[] = [
  [eye(37), eye(63), curve([27, 57, 36, 71, 50, 76, 64, 71, 73, 57], 4.6)], [eye(37), eye(63), soft([28, 57, 50, 60, 72, 57, 66, 72, 50, 79, 34, 72])],
  [eye(37), curve([56, 42, 62, 38, 69, 42], 4.4), curve([28, 58, 38, 70, 50, 73, 62, 70, 72, 58], 4.6)], [curve([30, 43, 37, 37, 44, 43], 4.4), curve([56, 43, 63, 37, 70, 43], 4.4), curve([31, 60, 42, 69, 54, 70, 68, 60], 4.6)],
].map((face) => [[dot(50, 50, 42)], face]);

/** The shapes of the eighties. */
const squiggles: readonly PatternDrawing[] = [
  [straight([6, 62, 21, 38, 36, 62, 51, 38, 66, 62, 81, 38, 94, 58], 9)], [straight(closed([50, 14, 88, 80, 12, 80]), 8)], [curve([8, 56, 20, 36, 33, 56, 46, 74, 59, 54, 72, 34, 84, 48, 92, 62], 10)],
  times(9, (i) => dot(24 + (i % 3) * 26, 24 + Math.floor(i / 3) * 26, 6)), [area(round(50, 34, 36).slice(0, 26))], [ring(50, 50, 30, 11)], [straight([50, 18, 50, 82], 12), straight([18, 50, 82, 50], 12)], [area([20, 20, 80, 26, 50, 78])],
];

const paw = (x: number, y: number, degrees: number, scale: number): PatternPart[] => [
  soft(placed([0, 2, 9, 5, 17, 17, 19, 27, 11, 32, 0, 29, -11, 32, -19, 27, -17, 17, -9, 5], x, y, degrees, scale)),
  ...([[-23, -3, 6.4, 9, -24], [-9, -16, 6.8, 10, -8], [9, -16, 6.8, 10, 8], [23, -3, 6.4, 9, 24]] as const).map(([dx, dy, wide, high, turn]) => area(placed(placed(round(0, 0, wide, high), dx, dy, turn), x, y, degrees, scale))),
];

const shine = (x: number, y: number, degrees: number) => hole(placed(round(0, 0, 2.4, 6), x, y, degrees));
const fruit: readonly Toned[] = [
  [[soft([30, 60, 40, 56, 48, 64, 48, 76, 40, 86, 28, 87, 18, 80, 15, 68, 20, 59]), shine(22.5, 69, 24), soft([66, 52, 76, 48, 84, 56, 85, 68, 77, 78, 65, 79, 55, 72, 52, 61, 56, 52]), shine(59.5, 62, 24)], none, [curve([31, 61, 36, 40, 48, 22, 58, 12], 2.8, 3), curve([68, 53, 67, 36, 62, 22, 58, 12], 2.8, 3), ...leaf(58, 13, 34, 9, 14)]],
  [none, [soft([14, 58, 21, 54, 26, 42, 40, 32, 58, 33, 71, 43, 77, 54, 85, 59, 79, 65, 73, 76, 58, 85, 40, 84, 27, 75, 21, 63]), shine(35, 50, 42)], [...leaf(62, 34, 34, 9, -40), curve([54, 36, 60, 32, 66, 24], 3, 2.4)]],
  [none, [ring(50, 50, 33, 5.5), ...around(8, (degrees) => [area(placed([-1, -6, -9, -25, -5, -27.5, 0, -28, 5, -27.5, 9, -25, 1, -6], 50, 50, degrees))])], none],
];

/** Stands before each one's own part. */
const COMMON = `
struct Spread { float zoom, moved, rowShift, smallest, largest, turn, start, shifted, isThere, first, count; int tones; uint salt; };
/** One drawing in each cell of rows. With rowShift 0.5, every second row stands between the others. In several tones, a drawing has one picture for each color. */
vec4 spread(Spread how, vec2 at, float pixel) {
  at = at * how.zoom + how.moved;
  pixel *= how.zoom;
  vec4 paint = vec4(0);
  for (int i = 0; i < 4; i++) {
    float row = floor(at.y - 0.5) + float(i / 2);
    float x = at.x - how.rowShift * mod(row, 2.0);
    vec2 cell = vec2(floor(x - 0.5) + float(i % 2), row);
    vec3 place = randomIn(cell, how.salt), look = randomIn(cell, how.salt + 1u), more = randomIn(cell, how.salt + 2u);
    if (more.x > how.isThere) continue;
    float scale = mix(how.smallest, how.largest, look.y);
    vec2 inDrawing = turned((look.z - 0.5) * how.turn + how.start) * (vec2(x, at.y) - cell - 0.5 - (place.xy - 0.5) * how.shifted) / scale;
    if (max(abs(inDrawing.x), abs(inDrawing.y)) > 0.79) continue; // Nothing was measured there.
    float index = how.first + mod(floor(place.z * 2.0) * step(0.01, how.shifted) + cell.x * 7.0 + cell.y * 5.0 + floor(cell.y / 3.0) * 2.0, how.count);
    for (int tone = 0; tone < how.tones; tone++) {
      // The last tone of several has the last color, so a face can be in two.
      int color = how.tones == 1 || (how.tones == 2 && tone == 0 && FIRST_VARIES) ? int(mod(cell.x + cell.y * 2.0 + floor(look.x * 1.6), how.tones == 1 ? 3.0 : 2.0)) : how.tones == 2 && FIRST_VARIES ? 2 : tone;
      paint = paintOver(paint, colors[color], covered(drawingAt(inDrawing, index * float(how.tones) + float(tone)).x * scale, pixel));
    }
  }
  return paint;
}
`;
/** `spread` with these, in the order of its struct. */
const spread = (...all: readonly number[]) => `spread(Spread(${all.map((n, i) => (i === 11 ? `${n}` : i === 12 ? `${n}u` : Number.isInteger(n) ? `${n}.0` : `${n}`)).join(", ")}), at, pixel)`;
const pattern = (body: string, firstVaries = false) => `const bool FIRST_VARIES = ${firstVaries};${COMMON}vec4 laterPatternAt(vec2 at, float pixel) {${body}\n}`;
const layers = (all: readonly string[], firstVaries = false) => pattern(`\n  vec4 paint = vec4(0), layer;${all.map((one) => `\n  layer = ${one};\n  paint = layer + paint * (1.0 - layer.a);`).join("")}\n  return paint;`, firstVaries);

export interface LaterPatternMaking {
  readonly drawings: readonly PatternDrawing[];
  readonly shader: string;
}

export const laterPatterns = {
  leopard: { drawings: [...[5, 23, 31, 47, 60, 88].flatMap(rosette), ...[4, 9, 15].flatMap(spot)], shader: layers([spread(1.6, 0.5, 0.5, 0.5, 0.95, 6.3, 0, 0.35, 0.95, 6, 3, 2, 71), spread(1.6, 0, 0.5, 0.9, 1.1, 6.3, 0, 0.16, 1, 0, 6, 2, 81)]).replace("tone = 0; tone < how.tones; tone++", "tone = 1; tone >= 0; tone--") },
  zebra: { drawings: [], shader: pattern(`
  // Waves of one length that start in many places. Where they don't meet, a stripe ends or forks, as on the animal.
  const float WAVE = 23.0;
  vec2 cell = floor(at * 1.3), wave = vec2(0);
  for (int i = 0; i < 16; i++) {
    vec2 other = cell + vec2(i % 4 - 1, i / 4 - 1);
    vec3 random = randomIn(other, 61u);
    vec2 away = at - (other + random.xy) / 1.3;
    float angle = 1.45 + (random.z - 0.5) * 0.9, phase = dot(away, vec2(cos(angle), sin(angle))) * WAVE + (randomIn(other, 62u).x - 0.5) * 3.4;
    wave += exp(-dot(away, away) * 4.6) * vec2(cos(phase), sin(phase));
  }
  float thick = 1.35 + 0.75 * (noise(at * 2.3, 63u, pixel * 2.3) - 0.5);
  return inOneColor(covered((abs(atan(wave.y, wave.x)) - thick) / WAVE, pixel));`) },
  cow: { drawings: [], shader: pattern(`
  at *= 1.5;
  pixel *= 1.5;
  vec3 values;
  for (int i = 0; i < 3; i++) { // Here and a little beside, for how steep it is.
    vec2 here = at + vec2(i == 1 ? 0.01 : 0.0, i == 2 ? 0.01 : 0.0);
    here += (vec2(noise(here * 2.1, 64u, 0.0), noise(here * 2.1, 65u, 0.0)) - 0.5) * 0.5;
    for (int j = 0; j < 9; j++) {
      vec2 other = floor(here) + vec2(j % 3 - 1, j / 3 - 1);
      vec3 random = randomIn(other, 61u);
      vec2 away = (here - other - 0.5 - (random.xy - 0.5) * 0.7) * vec2(0.8 + 0.5 * randomIn(other, 62u).x, 1);
      values[i] += exp(-dot(away, away) / (0.03 + 0.11 * random.z));
    }
  }
  return inOneColor(covered((0.4 - values.x) / max(length(values.yz - values.x) / 0.01, 0.4), pixel));`).replace("vec3 values;", "vec3 values = vec3(0);") },
  paisley: { drawings: [paisley, mirrored(paisley), bandanaFlower], shader: layers([spread(1.5, 0, 0.5, 0.3, 0.3, 0, 0, 0, 1, 2, 1, 1, 71).replace("), at,", "), at + vec2(0.3333, 0),"), spread(1.5, 0, 0.5, 0.94, 0.94, 0, 0, 0, 1, 0, 2, 1, 81)]) },
  block: { drawings: [...blockPrint, ...smallPrint], shader: layers([spread(1.55, 0.5, 0.5, 0.36, 0.36, 0, 0, 0, 1, 1, 1, 3, 71), spread(1.55, 0, 0.5, 0.82, 0.82, 0.06, 0, 0.03, 1, 0, 1, 3, 81)]).replace(/return paint;\n}$/, "return paint * (1.0 - 0.3 * smoothstep(0.62, 0.8, noise(at * 26.0, 41u, pixel * 26.0))); // The block didn't touch everywhere.\n}") },
  rangoli: { drawings: [...rangoli, ...smallRangoli], shader: layers([spread(1, 0.5, 0, 0.36, 0.36, 0, 0, 0, 1, 1, 1, 3, 71), spread(1, 0, 0, 0.96, 0.96, 0, 0, 0, 1, 0, 1, 3, 81)]) },
  alpona: { drawings: [alpona, vine], shader: layers([spread(1, 0.5, 0, 0.6, 0.6, 0, 0.7853982, 0, 1, 1, 1, 1, 71), spread(1, 0, 0, 0.92, 0.92, 0, 0, 0, 1, 0, 1, 1, 81)]) },
  scallops: { drawings: [], shader: pattern(`
  // Rows of discs, each in front of the one above it.
  at *= vec2(3.0, 6.0);
  float past = 1.0e3;
  for (int i = 1; i >= -1; i--) {
    float row = floor(at.y) + float(i);
    float far = length(vec2(fract(at.x - mod(row, 2.0) * 0.5) - 0.5, (at.y - row) * 0.5));
    if (far > 0.5) continue;
    past = min(abs(far - 0.47) - 0.028, min(abs(far - 0.33) - 0.018, min(abs(far - 0.2) - 0.018, far - 0.06)));
    break;
  }
  return inOneColor(covered(past, pixel * 3.0));`) },
  terrazzo: { drawings: [3, 8, 14, 21, 27, 36, 44, 52].map(chip), shader: layers([spread(4.6, 0.3, 0.5, 0.3, 0.62, 6.3, 0, 0.7, 0.75, 0, 8, 1, 71), spread(2.1, 0, 0.5, 0.45, 0.98, 6.3, 0, 0.4, 0.94, 0, 8, 1, 81)]) },
  daisies: { drawings: [daisy(13, 45, 7.6), daisy(11, 43, 9), daisy(15, 46, 6.4)].flat(), shader: layers([spread(2.6, 0.5, 0, 0.4, 0.55, 6.3, 0, 0.5, 0.4, 0, 3, 2, 71), spread(1.3, 0, 0.5, 0.68, 0.98, 6.3, 0, 0.24, 1, 0, 3, 2, 81)]) },
  clouds: { drawings: clouds, shader: layers([spread(1.15, 0.5, 0.5, 0.34, 0.5, 0, 0, 0.3, 0.8, 0, 4, 1, 71), spread(1.15, 0, 0.5, 0.72, 1, 0, 0, 0.24, 1, 0, 4, 1, 81)]) },
  snowflakes: { drawings: snowflakes, shader: layers([spread(2.6, 0.5, 0, 0.2, 0.5, 1, 0, 0.6, 0.7, 0, 4, 1, 71), spread(1.3, 0, 0.5, 0.5, 0.92, 1, 0, 0.3, 1, 0, 4, 1, 81)]) },
  tropical: { drawings: [monstera, palm, banana], shader: layers([spread(1.15, 0.5, 0, 0.75, 0.95, 6.3, 0, 0.3, 1, 0, 3, 1, 71), spread(1.15, 0, 0, 0.85, 1.08, 6.3, 0, 0.25, 1, 0, 3, 1, 81)]) },
  map: { drawings: [], shader: pattern(`
  vec3 heights;
  for (int i = 0; i < 3; i++) {
    vec2 here = at + vec2(i == 1 ? 0.002 : 0.0, i == 2 ? 0.002 : 0.0);
    heights[i] = noise(here * 1.25, 61u, 0.0) * 9.0 + noise(turned(0.7) * here * 2.4, 62u, 0.0) * 4.4 + noise(turned(1.3) * here * 5.0, 63u, 0.0) * 1.1;
  }
  float steep = max(length(heights.yz - heights.x) / 0.002, 0.8), level = floor(heights.x + 0.5);
  float halfWidth = mod(level, 5.0) < 0.5 ? 0.0085 : 0.0045; // Every fifth is thicker, as on a map.
  return inOneColor(covered(abs(heights.x - level) / steep - halfWidth, pixel));`) },
  smileys: { drawings: smileys.flat(), shader: layers([spread(1.35, 0, 0.5, 0.68, 0.86, 0.7, 0, 0.14, 1, 0, 4, 2, 81)], true) },
  squiggles: { drawings: squiggles, shader: layers([spread(1.6, 0.5, 0, 0.24, 0.42, 6.3, 0, 0.3, 0.8, 0, 8, 1, 71), spread(1.6, 0, 0, 0.6, 0.78, 6.3, 0, 0.26, 1, 0, 8, 1, 81)]) },
  paws: { drawings: [paw(50, 46, 0, 1.25), [...paw(31, 66, 14, 0.8), ...paw(68, 26, 14, 0.8)]], shader: layers([spread(1.3, 0, 0.5, 0.62, 0.86, 1.3, 0, 0.2, 1, 0, 2, 1, 81)]) },
  fruit: { drawings: fruit.flat(), shader: layers([spread(1.4, 0, 0.5, 0.78, 0.98, 1, 0, 0.14, 1, 0, 3, 3, 81)]) },
} as const satisfies Readonly<Record<LaterPattern, LaterPatternMaking>>;

/** All that the app reads when a pattern with drawings is shown or offered. */
export const patternFile: PatternDrawings = {
  ...patternDrawings, ...(Object.fromEntries((Object.entries(laterPatterns) as [LaterPattern, LaterPatternMaking][]).map(([name, { drawings }]) => [name, drawings.map((parts) => parts.map((part) => part.map((n) => Math.round(n * 10) / 10)))])) as unknown as Record<LaterPattern, readonly PatternDrawing[]>),
  shaders: Object.fromEntries(Object.entries(laterPatterns).map(([name, { shader }]) => [name, shader])) as Record<LaterPattern, string>,
};
