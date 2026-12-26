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
const LETTER_GAP = 0.1;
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
  const letters = [...form.words].map((letter) => ({ draw: drawings[letter] ?? drawings.O!, wide: widths[letter] ?? 1 }));
  const total = letters.reduce((sum, { wide }) => sum + wide, 0) + LETTER_GAP * (letters.length - 1);
  const each = Math.min(area.height * WIDEST, area.width / total);
  const height = Math.min(area.height, each / NARROWEST);
  const stroke = Math.min(each * 0.38, height * 0.27);
  let { x } = centered(area, each * total, height);
  const { y } = centered(area, each * total, height);
  return letters.map(({ draw, wide }) => {
    const box = { x, y, width: each * wide, height };
    x += each * (wide + LETTER_GAP);
    const parts = draw(box.width, height, stroke);
    return { box, isIn: (px, py) => parts(px - box.x, py - box.y) };
  });
}

const centered = (area: Area, width: number, height: number): Area => ({ x: area.x + (area.width - width) / 2, y: area.y + (area.height - height) / 2, width, height });

/** From -1 to 1 in both directions. Two round halves that lean on each other and end in a point. */
function isInHeart(x: number, y: number): boolean {
  const across = Math.abs(x);
  if (across > 1 || y < -1 || y > 1) return false;
  const [middle, radius, top] = [0.51, 0.49, -0.42];
  if (y <= top) return ((across - middle) / radius) ** 2 + ((y - top) / 0.58) ** 2 <= 1 || (across < middle && y > -0.62 - 0.36 * Math.sqrt(across / middle));
  const down = (y - top) / (1 - top);
  return across <= (1 - down ** 1.75) ** 0.86;
}

function isInStar(x: number, y: number): boolean {
  // Its points don't reach the bottom of the circle around it, so it is moved down to fill its box.
  const [px, py] = [x * 0.951, (y * (1 + 0.809)) / 2 - (1 - 0.809) / 2];
  const part = Math.PI / 5;
  const turn = Math.abs(((Math.atan2(px, -py) + part * 21) % (part * 2)) - part);
  const radius = Math.hypot(px, py);
  const inner = 0.52;
  // On the line from a point to the next hollow.
  const [ax, ay, bx, by] = [1, 0, inner * Math.cos(part), inner * Math.sin(part)];
  const [qx, qy] = [radius * Math.cos(turn), radius * Math.sin(turn)];
  return (bx - ax) * (qy - ay) - (by - ay) * (qx - ax) >= 0;
}

const isInCircle = (x: number, y: number): boolean => x * x + y * y <= 1;

type Part = (x: number, y: number) => boolean;
type Draw = (width: number, height: number, stroke: number) => Part;

const box = (left: number, top: number, right: number, bottom: number): Part => (x, y) => x >= left && x <= right && y >= top && y <= bottom;

/** A box with round corners: top left, top right, bottom right, bottom left. */
function rounded(left: number, top: number, right: number, bottom: number, radii: readonly [number, number, number, number]): Part {
  return (x, y) => {
    if (!(x >= left && x <= right && y >= top && y <= bottom)) return false;
    const [isRight, isBelow] = [x > (left + right) / 2, y > (top + bottom) / 2];
    const radius = Math.min(radii[isBelow ? (isRight ? 2 : 3) : isRight ? 1 : 0], (right - left) / 2, (bottom - top) / 2);
    const [dx, dy] = [radius - (isRight ? right - x : x - left), radius - (isBelow ? bottom - y : y - top)];
    return dx <= 0 || dy <= 0 || Math.hypot(dx, dy) <= radius;
  };
}

/** From a place at the top to one at the bottom, cut off level at both. `wide` is measured along the line. */
const slanted = (from: number, top: number, to: number, bottom: number, wide: number): Part => (x, y) =>
  y >= top && y <= bottom && Math.abs(x - from - ((to - from) * (y - top)) / (bottom - top)) <= wide / 2;

const any = (...parts: Part[]): Part => (x, y) => parts.some((part) => part(x, y));
const without = (part: Part, ...holes: Part[]): Part => (x, y) => part(x, y) && !holes.some((hole) => hole(x, y));
const ring = (left: number, top: number, right: number, bottom: number, stroke: number, round: number): Part =>
  without(rounded(left, top, right, bottom, [round, round, round, round]), rounded(left + stroke, top + stroke, right - stroke, bottom - stroke, [round - stroke, round - stroke, round - stroke, round - stroke].map((radius) => Math.max(stroke * 0.25, radius)) as [number, number, number, number]));

const drawings: Readonly<Record<string, Draw>> = {
  O: (w, h, s) => ring(0, 0, w, h, s, w / 2),
  0: (w, h, s) => ring(0, 0, w, h, s, w / 2),
  5: (w, h, s) => {
    const [middle, thin] = [h * 0.38, s * 0.92];
    return any(
      box(0, 0, w * 0.94, thin), box(0, 0, s, h * 0.56),
      without(rounded(0, middle, w, h, [0, w / 2, w / 2, w * 0.4]), rounded(-w, middle + thin, w - s, h - thin, [0, w / 2 - s * 0.6, w / 2 - s * 0.6, 0].map((radius) => Math.max(s * 0.25, radius)) as [number, number, number, number])),
    );
  },
  I: (w, h) => box(0, 0, w, h),
  M: (w, h, s) => any(box(0, 0, s, h), box(w - s, 0, w, h), slanted(s * 0.55, 0, w / 2, h * 0.72, s * 1.12), slanted(w - s * 0.55, 0, w / 2, h * 0.72, s * 1.12)),
  A: (w, h, s) => any(slanted(w / 2, 0, s * 0.56, h, s * 1.12), slanted(w / 2, 0, w - s * 0.56, h, s * 1.12), box(w * 0.25, h * 0.58, w * 0.75, h * 0.58 + s * 0.8)),
};
const widths: Readonly<Record<string, number>> = { I: 0.38, M: 1.35, A: 1.12 };
