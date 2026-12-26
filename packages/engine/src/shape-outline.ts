import type { Area } from "./photomosaic.ts";

/** What photos can form together. Letters are drawn here, because the engine has no fonts. */
export type ShapeForm = { readonly kind: "heart" | "star" | "circle" } | { readonly kind: "letters"; readonly words: string };

/** One heart, or one letter. Whether a point of the canvas is in it, and the box around it. */
export interface Figure {
  readonly box: Area;
  isIn(x: number, y: number): boolean;
}

/** How much wider or narrower than its own shape a figure may get to fill the space. */
const MOST_STRETCH = 1.12;
/** Width over height of a letter with one stroke at each side, at its narrowest and widest. */
const NARROWEST = 0.42, WIDEST = 0.8;
const LETTER_GAP = 0.12;
const SHAPES = { heart: 1.08, star: 1.05, circle: 1 };

export function figuresIn(form: ShapeForm, area: Area): Figure[] {
  if (form.kind !== "letters") {
    const own = SHAPES[form.kind];
    const shape = Math.min(own * MOST_STRETCH, Math.max(own / MOST_STRETCH, area.width / area.height));
    const [width, height] = [Math.min(area.width, area.height * shape), Math.min(area.height, area.width / shape)];
    const box = centered(area, width, height);
    const isIn = { heart: isInHeart, star: isInStar, circle: isInCircle }[form.kind];
    return [{ box, isIn: (x, y) => isIn((x - box.x) / width * 2 - 1, (y - box.y) / height * 2 - 1) }];
  }
  const letters = [...lettersIn(form.words)].map((letter) => ({ draw: drawings[letter]!, wide: widths[letter] ?? 1 }));
  if (letters.length === 0) return [];
  const total = letters.reduce((sum, { wide }) => sum + wide, 0) + LETTER_GAP * (letters.length - 1);
  const each = Math.min(area.height * WIDEST, area.width / total);
  const height = Math.min(area.height, each / NARROWEST);
  const stroke = Math.min(each * 0.38, height * 0.27);
  let { x } = centered(area, each * total, height);
  const { y } = centered(area, each * total, height);
  return letters.map(({ draw, wide }) => {
    const box = { x, y, width: each * wide, height };
    x += each * (wide + LETTER_GAP);
    const parts = draw(box.width, height, Math.min(stroke, box.width), Math.min(stroke * 0.92, height * 0.2));
    return { box, isIn: (px, py) => parts(px - box.x, py - box.y) };
  });
}

/** A little above the middle, where it looks as if it were in the middle, and a title has more room below. */
const ABOVE = 0.42;
const centered = (area: Area, width: number, height: number): Area => ({ x: area.x + (area.width - width) / 2, y: area.y + (area.height - height) * ABOVE, width, height });

/** From -1 to 1 in both directions. Two round halves that lean on each other and end in a point. */
function isInHeart(x: number, y: number): boolean {
  const across = Math.abs(x);
  if (across > 1 || y < -1 || y > 1) return false;
  const middle = 0.51, radius = 0.49, top = -0.42;
  if (y <= top) return ((across - middle) / radius) ** 2 + ((y - top) / 0.58) ** 2 <= 1 || (across < middle && y > -0.62 - 0.36 * Math.sqrt(across / middle));
  const down = (y - top) / (1 - top);
  return across <= (1 - down ** 1.75) ** 0.86;
}

function isInStar(x: number, y: number): boolean {
  // Its points don't reach the bottom of the circle around it, so it is moved down to fill its box.
  const px = x * 0.951, py = (y * (1 + 0.809)) / 2 - (1 - 0.809) / 2;
  const part = Math.PI / 5;
  const turn = Math.abs(((Math.atan2(px, -py) + part * 21) % (part * 2)) - part);
  const radius = Math.hypot(px, py);
  const inner = 0.52;
  // On the line from a point to the next hollow.
  const bx = inner * Math.cos(part) - 1, by = inner * Math.sin(part);
  return bx * radius * Math.sin(turn) - by * (radius * Math.cos(turn) - 1) >= 0;
}

const isInCircle = (x: number, y: number): boolean => x * x + y * y <= 1;

type Part = (x: number, y: number) => boolean;
const box = (left: number, top: number, right: number, bottom: number): Part => (x, y) => x >= left && x <= right && y >= top && y <= bottom;

/** A box with round corners: top left, top right, bottom right, bottom left. */
function rounded(left: number, top: number, right: number, bottom: number, radii: readonly [number, number, number, number]): Part {
  return (x, y) => {
    if (!(x >= left && x <= right && y >= top && y <= bottom)) return false;
    const isRight = x > (left + right) / 2, isBelow = y > (top + bottom) / 2;
    const radius = Math.min(radii[isBelow ? (isRight ? 2 : 3) : isRight ? 1 : 0], (right - left) / 2, (bottom - top) / 2);
    const dx = radius - (isRight ? right - x : x - left), dy = radius - (isBelow ? bottom - y : y - top);
    return dx <= 0 || dy <= 0 || Math.hypot(dx, dy) <= radius;
  };
}

/** From a place at the top to one at the bottom, cut off level at both. `wide` is measured along the line. */
const slanted = (from: number, top: number, to: number, bottom: number, wide: number): Part => (x, y) =>
  y >= top && y <= bottom && Math.abs(x - from - ((to - from) * (y - top)) / (bottom - top)) <= wide / 2;

const any = (...parts: Part[]): Part => (x, y) => parts.some((part) => part(x, y));
const without = (part: Part, ...holes: Part[]): Part => (x, y) => part(x, y) && !holes.some((hole) => hole(x, y));
/** A frame with round corners: strokes at the sides are `wide`, those at the top and bottom `high`. */
function ring(left: number, top: number, right: number, bottom: number, wide: number, high: number): Part {
  const round = Math.min(right - left, bottom - top) / 2;
  const inner = Math.max(Math.min(wide, high) * 0.25, round - (wide + high) / 2);
  return without(rounded(left, top, right, bottom, [round, round, round, round]), rounded(left + wide, top + high, right - wide, bottom - high, [inner, inner, inner, inner]));
}

/** Like a frame, but with a straight left side, as in B, D and P. */
const bowl = (left: number, top: number, right: number, bottom: number, wide: number, high: number): Part => {
  const round = Math.min(right - left, (bottom - top) / 2);
  const inner = Math.max(Math.min(wide, high) * 0.25, round - (wide + high) / 2);
  return without(rounded(left, top, right, bottom, [0, round, round, 0]), rounded(left + wide, top + high, right - wide, bottom - high, [0, inner, inner, 0]));
};

/** `w` and `h` are the letter's size, `s` is the width of its upright strokes and `t` the height of its level ones. */
type Draw = (w: number, h: number, s: number, t: number) => Part;

const six: Draw = (w, h, s, t) => any(ring(0, h * 0.4, w, h, s, t), without(ring(0, 0, w, h, s, t), box(w - s, h * 0.27, w, h), box(w * 0.5, h * 0.27, w, h * 0.45)));
const zero: Draw = (w, h, s, t) => ring(0, 0, w, h, s, t);
const cup: Draw = (w, h, s, t) => without(ring(0, 0, w, h, s, t), box(w * 0.5, h * 0.32, w, h * 0.68));
const pillar: Draw = (w, h, s, t) => any(bowl(0, 0, w, h * 0.58, s, t), box(0, 0, s, h));

const drawings: Readonly<Record<string, Draw>> = {
  A: (w, h, s, t) => any(slanted(w / 2, 0, s * 0.5, h, s), slanted(w / 2, 0, w - s * 0.5, h, s), box(w * 0.2, h * 0.64, w * 0.8, h * 0.64 + t * 0.8)),
  B: (w, h, s, t) => any(bowl(0, 0, w * 0.95, h * 0.5 + t / 2, s, t), bowl(0, h * 0.5 - t / 2, w, h, s, t)),
  C: cup,
  D: (w, h, s, t) => bowl(0, 0, w, h, s, t),
  E: (w, h, s, t) => any(box(0, 0, s, h), box(0, 0, w, t), box(0, (h - t) / 2, w * 0.92, (h + t) / 2), box(0, h - t, w, h)),
  F: (w, h, s, t) => any(box(0, 0, s, h), box(0, 0, w, t), box(0, h * 0.42, w * 0.92, h * 0.42 + t)),
  G: (w, h, s, t) => any(cup(w, h, s, t), box(w * 0.5, h * 0.5, w, h * 0.5 + t * 0.9), box(w - s, h * 0.5, w, h * 0.75)),
  H: (w, h, s, t) => any(box(0, 0, s, h), box(w - s, 0, w, h), box(0, (h - t) / 2, w, (h + t) / 2)),
  I: (w, h) => box(0, 0, w, h),
  J: (w, h, s, t) => any(box(w - s, 0, w, h * 0.7), without(ring(0, h * 0.3, w, h, s, t), box(0, 0, w, h * 0.64))),
  K: (w, h, s) => any(box(0, 0, s, h), slanted(w - s * 0.62, 0, s * 0.8, h * 0.6, s * 1.2), slanted(s * 1.1, h * 0.36, w - s * 0.6, h, s * 1.2)),
  L: (w, h, s, t) => any(box(0, 0, s, h), box(0, h - t, w, h)),
  M: (w, h, s) => any(box(0, 0, s, h), box(w - s, 0, w, h), slanted(s * 0.55, 0, w / 2, h * 0.72, s * 1.12), slanted(w - s * 0.55, 0, w / 2, h * 0.72, s * 1.12)),
  N: (w, h, s) => any(box(0, 0, s, h), box(w - s, 0, w, h), slanted(s * 0.6, 0, w - s * 0.6, h, s * 1.2)),
  O: zero,
  P: pillar,
  Q: (w, h, s, t) => any(zero(w, h, s, t), slanted(w * 0.52, h * 0.66, w - s * 0.55, h, s * 1.1)),
  R: (w, h, s, t) => any(pillar(w, h, s, t), slanted(w * 0.45, h * 0.5, w - s * 0.58, h, s * 1.15)),
  S: (w, h, s, t) => any(
    without(ring(0, 0, w, (h + t) / 2, s, t), box(w * 0.5, h * 0.3, w, (h - t) / 2)),
    without(ring(0, (h - t) / 2, w, h, s, t), box(0, (h + t) / 2, w * 0.5, h * 0.7)),
  ),
  T: (w, h, s, t) => any(box(0, 0, w, t), box((w - s) / 2, 0, (w + s) / 2, h)),
  U: (w, h, s, t) => any(box(0, 0, s, h * 0.6), box(w - s, 0, w, h * 0.6), without(ring(0, h * 0.2, w, h, s, t), box(0, 0, w, h * 0.55))),
  V: (w, h, s) => any(slanted(s * 0.56, 0, w / 2, h, s * 1.12), slanted(w - s * 0.56, 0, w / 2, h, s * 1.12)),
  W: (w, h, s) => any(
    slanted(s * 0.52, 0, w * 0.29, h, s * 1.04), slanted(w / 2, h * 0.12, w * 0.29, h, s * 1.04),
    slanted(w / 2, h * 0.12, w * 0.71, h, s * 1.04), slanted(w - s * 0.52, 0, w * 0.71, h, s * 1.04),
  ),
  X: (w, h, s) => any(slanted(s * 0.52, 0, w - s * 0.52, h, s * 1.04), slanted(w - s * 0.52, 0, s * 0.52, h, s * 1.04)),
  Y: (w, h, s) => any(slanted(s * 0.6, 0, w / 2, h * 0.55, s * 1.2), slanted(w - s * 0.6, 0, w / 2, h * 0.55, s * 1.2), box((w - s) / 2, h * 0.45, (w + s) / 2, h)),
  Z: (w, h, s, t) => any(box(0, 0, w, t), box(0, h - t, w, h), slanted(w - s * 0.62, 0, s * 0.62, h, s * 1.24)),
  0: zero,
  1: (w, h, s) => any(box(w - s, 0, w, h), without(slanted(w - s * 0.3, 0, 0, h * 0.34, s * 1.2), box(w, 0, w * 2, h))),
  2: (w, h, s, t) => any(
    without(ring(0, 0, w, h * 0.62, s, t), box(0, h * 0.27, w * 0.6, h), box(0, h * 0.44, w, h)),
    slanted(w - s * 0.56, h * 0.42, s * 0.6, h - t / 2, s * 1.15), box(0, h - t, w, h),
  ),
  3: (w, h, s, t) => any(
    without(ring(0, 0, w * 0.97, (h + t) / 2, s, t), box(0, h * 0.27, w * 0.42, h)),
    without(ring(0, (h - t) / 2, w, h, s, t), box(0, 0, w * 0.42, h * 0.73)),
  ),
  4: (w, h, s, t) => any(box(w * 0.92 - s, 0, w * 0.92, h), slanted(w * 0.92 - s * 0.7, 0, s * 0.42, h * 0.65, s * 0.84), box(0, h * 0.62, w, h * 0.62 + t * 0.9)),
  5: (w, h, s, t) => any(
    box(0, 0, w * 0.94, t), box(0, 0, s, h * 0.5),
    without(ring(0, h * 0.36, w, h, s, t), box(0, h * 0.36, w * 0.5, h * 0.73)), box(0, h * 0.36, w * 0.55, h * 0.36 + t),
  ),
  6: six,
  7: (w, h, s, t) => any(box(0, 0, w, t), slanted(w - s * 0.6, 0, w * 0.36, h, s * 1.2)),
  8: (w, h, s, t) => any(ring(w * 0.03, 0, w * 0.97, (h + t) / 2, s, t), ring(0, (h - t) / 2, w, h, s, t)),
  9: (w, h, s, t) => { const turned = six(w, h, s, t); return (x, y) => turned(w - x, h - y); },
  "&": (w, h, s, t) => any(
    ring(w * 0.1, 0, w * 0.76, (h + t) / 2, s * 0.85, t), without(ring(0, (h - t) / 2, w * 0.88, h, s, t), box(w * 0.6, 0, w, h * 0.62)),
    slanted(w * 0.32, h * 0.38, w - s * 0.55, h, s * 1.1), slanted(w - s * 0.5, h * 0.56, w * 0.62, h * 0.94, s),
  ),
  "♥": (w, h) => (x, y) => isInHeart((x / w) * 2 - 1, ((y - h * 0.14) / (h * 0.72)) * 2 - 1),
};
/** Of a letter with one stroke at each side and nothing between. */
const widths: Readonly<Record<string, number>> = { I: 0.38, M: 1.35, W: 1.5, A: 1.3, V: 1.15, X: 1.2, 4: 1.2, K: 1.08, N: 1.1, Q: 1.05, 1: 0.62, "&": 1.2, "♥": 1.5, J: 0.9, E: 0.88, F: 0.88, L: 0.85 };

/** How many characters a person can write. */
export const MOST_LETTERS = 4;

/** What is drawn of what a person writes: capitals, digits, & and ♥. Marks on letters go, and so does all else. */
export function lettersIn(written: string): string {
  const plain = written.replace(/ß/g, "ss").normalize("NFD").replace(/[\u2764\u2665\u{1f493}-\u{1f49f}\u{1f5a4}\u{1f90d}\u{1f90e}\u{1f9e1}]/gu, "♥").toUpperCase();
  return [...plain].filter((letter) => Object.hasOwn(drawings, letter)).slice(0, MOST_LETTERS).join("");
}
