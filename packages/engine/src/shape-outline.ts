import type { Collage, ShapeLayout } from "./collage.ts";
import type { Area } from "./photomosaic.ts";
import { areaForPhotos } from "./place-photos.ts";
import { mapOf, scriptOf, splitLetters } from "./word-drawing.ts";
import type { DistanceMap } from "./word-drawing.ts";

/** What photos can form together. Letters are drawn here, because the engine has no fonts. */
export type ShapeForm = Pick<ShapeLayout, "form" | "words" | "drawn" | "example" | "isTall" | "isNeat" | "rowsFor">;

const EXAMPLE_LETTERS = "50";
/** What stands there until the person writes something. */
export const exampleOf = ({ example }: Pick<ShapeLayout, "example">): string => lettersIn(example ?? "") || EXAMPLE_LETTERS;
/** The letters that photos form, for the form "letters". Those that a font draws are only there with their drawing. */
export const lettersOf = (form: Pick<ShapeLayout, "words" | "drawn" | "example">): string => (form.drawn && form.words) || lettersIn(form.words ?? "") || exampleOf(form);

/**
 * A piece of an outline. A figure is all its groups together, and a group is where all its parts are: in every solid one
 * and in no hole. So the graphics card, the saved picture and the arranging can all go by the same numbers.
 */
export interface FigurePart {
  /** "round" has its middle, half its size, and the radii at the top left, top right, bottom right and bottom left. "quad" has four corners, clockwise. */
  readonly kind: "round" | "quad";
  readonly numbers: readonly number[];
  readonly isHole: boolean;
  readonly beginsGroup: boolean;
}

/** One heart, or one letter, and the box around it. */
export interface Figure {
  readonly box: Area;
  /** Of a word in a script that isn't drawn from parts. It covers the box. */
  readonly map?: DistanceMap;
  readonly parts: readonly FigurePart[];
  /** Between a letter and its mark, where a row of photos has to end. */
  readonly seam?: number;
}

/** More than any figure has. The graphics card needs to know. */
export const MOST_FIGURE_PARTS = 8;

/** Width over height of a letter with one stroke at each side, at its narrowest and widest. */
const NARROWEST = 0.42, WIDEST = 0.8;
const LETTER_GAP = 0.12;
/** The tallest heart, width over height. Any taller, it looks like a leaf. */
const TALL_HEART = 0.8;
const SHAPES = { heart: 1.08, star: 1.051, circle: 1 };

/** As parts of a letter's height: the room for its mark, and what of that stays free between the two. */
const ROOM_ABOVE = 0.32, ROOM_BELOW = 0.26, MARK_GAP = 0.05;

/** What cuts the photos of this collage, if anything does. */
export function figuresOf(collage: Collage): readonly Figure[] | undefined {
  return collage.layout.kind === "shape" && !collage.isFreeform ? figuresIn(collage.layout, areaForPhotos(collage)) : undefined;
}

/** `isForPlaces` is for where photos go, which never changes. */
export function figuresIn(form: ShapeForm, area: Area, isForPlaces = false): Figure[] {
  if (!(area.width > 0 && area.height > 0)) return [];
  if (form.form === "arrow") return [arrow(area)];
  if (form.form === "heart" && form.isTall) return [plainFigure("heart", area, Math.min(SHAPES.heart, Math.max(TALL_HEART, area.width / area.height)))];
  if (form.form !== "letters") return [plainFigure(form.form, area)];
  if (form.drawn) {
    const [word, inRows] = [form.drawn, form.isTall && area.height > area.width ? form.drawn.inRows : undefined].map((drawing) => {
      if (!drawing) return undefined;
      const map = mapOf(drawing), { columns, lines } = map, height = Math.min(area.height, (area.width * lines) / columns);
      return { box: centered(area, (height * columns) / lines, height), map, parts: [] };
    });
    const rows = form.drawn.inRows?.rows ?? 1;
    if (!inRows || inRows.box.height / rows <= word!.box.height) return [word!];
    if (!isForPlaces) return [inRows];
    // Photos are placed in each row by itself, so that none reaches into the next one.
    const { box, map: { columns, lines, distances } } = inRows, each = lines / rows;
    return Array.from({ length: rows }, (_, i) => ({
      box: { ...box, y: box.y + (box.height * i) / rows, height: box.height / rows }, parts: [],
      map: { columns, lines: each, distances: distances.subarray(i * each * columns, (i + 1) * each * columns) },
    }));
  }
  const written = [...lettersOf(form)], letters = written.map(glyphOf);
  const inRows = form.isTall && area.height > area.width ? rowsOf(written) : undefined;
  // All letters are equally high and stand on one line, also when only one has a mark.
  const [above, below] = [letters.some(({ mark }) => mark && !mark.isBelow) ? ROOM_ABOVE : 0, letters.some(({ mark }) => mark?.isBelow) ? ROOM_BELOW : 0];
  const { rows, each, height } = [[letters], ...(inRows ? [inRows.map((row) => row.map(glyphOf))] : [])]
    .map((rows) => ({ rows, ...sizeOf(rows, area, 1 + above + below) }))
    .reduce((best, way) => (way.each * way.height > best.each * best.height ? way : best));
  const stroke = Math.min(each * 0.38, height * 0.27);
  const between = each * LETTER_GAP, high = height * (1 + above + below);
  const top = centered(area, 0, high * rows.length + between * (rows.length - 1)).y;
  return rows.flatMap((row, i) => {
    let { x } = centered(area, each * widthOf(row), height);
    const y = top + (high + between) * i;
    return row.map(({ letter, wide, own, mark }) => {
      const width = each * own;
      // With a mark, the box is higher by the room for that.
      const over = mark && !mark.isBelow ? height * ROOM_ABOVE : 0, under = mark?.isBelow ? height * ROOM_BELOW : 0;
      const box = { x, y: y + height * above - over, width: each * wide, height: height + over + under };
      x += each * (wide + LETTER_GAP);
      if (letter === "♥") return plainFigure("heart", { ...box, y: box.y + height * 0.05, height: height * 0.9 });
      const draw = (isForPlaces && forPlaces[letter]) || drawings[letter]!;
      const plain = moved(draw(width, height, Math.min(stroke, width), Math.min(stroke * 0.92, height * 0.2)), (box.width - width) / 2, over);
      if (!mark) return figureOf(box, plain);
      const gap = height * (mark.touches ? -0.115 : MARK_GAP);
      const [from, to] = mark.isBelow ? [height + gap, box.height] : [0, over - gap];
      const figure = figureOf(box, any(plain, mark.draw(box.width / 2, from, to, Math.min(each, height * WIDEST), width / 2)));
      return mark.touches ? figure : { ...figure, seam: box.y + (mark.isBelow ? from - gap / 2 : to + gap / 2) };
    });
  });
}

type Glyph = ReturnType<typeof glyphOf>;
/** As parts of a usual letter's width. */
const widthOf = (row: readonly Glyph[]) => row.reduce((sum, { wide }) => sum + wide, 0) + LETTER_GAP * (row.length - 1);

/** How letters can share themselves out in rows: two and two, or one over & over the other. Each is a whole one, with its marks. */
export function rowsOf(letters: readonly string[]): readonly (readonly string[])[] | undefined {
  if (letters.length === 3 && "&♥".includes(letters[1]!)) return letters.map((each) => [each]);
  return letters.length === 4 ? [letters.slice(0, 2), letters.slice(2)] : undefined;
}

/** Whether these letters stand in rows where the space is tall. */
export const canStandInRows = (form: ShapeForm): boolean =>
  form.form === "letters" && form.isTall === true && (form.drawn ? form.drawn.inRows !== undefined : rowsOf([...lettersOf(form)]) !== undefined);

/** The width of a usual letter and the height of all, as large as fits. `high` is a letter with the room for marks. */
function sizeOf(rows: readonly (readonly Glyph[])[], area: Area, high: number): { readonly each: number; readonly height: number } {
  const between = LETTER_GAP * (rows.length - 1), fits = area.width / Math.max(...rows.map(widthOf));
  const highest = (area.height - between * fits) / (high * rows.length);
  if (fits <= highest * WIDEST) return { each: fits, height: Math.min(highest, fits / NARROWEST) };
  const height = area.height / (high * rows.length + between * WIDEST);
  return { each: height * WIDEST, height };
}

/** How far outside of all figures a point is. Negative inside. Never more than it really is, but near the outline exact. */
export function outsideFigures(figures: readonly Figure[], x: number, y: number): number {
  let least = Infinity;
  for (const { box, map, parts } of figures) {
    if (map) least = Math.min(least, outsideMap(map, box, x, y));
    let group = Infinity;
    for (const part of parts) {
      const outside = part.isHole ? -outsidePart(part, x, y) : outsidePart(part, x, y);
      if (part.beginsGroup) {
        least = Math.min(least, group);
        group = outside;
      } else group = Math.max(group, outside);
    }
    least = Math.min(least, group);
  }
  return least;
}

/** Whether a point is in one of the figures: the same as `outsideFigures` up to 0, but quicker, because it stops at the first part that leaves the point out. */
export function isInFigures(figures: readonly Figure[], x: number, y: number): boolean {
  for (const { box, map, parts } of figures) {
    if (map && outsideMap(map, box, x, y) <= 0) return true;
    let isIn = false;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i]!;
      if (part.beginsGroup) {
        if (isIn) return true;
        isIn = true;
      }
      if (!isIn) continue;
      const isOut = part.kind === "quad" ? isOutsideQuad(part.numbers, x, y, part.isHole) : part.isHole ? outsidePart(part, x, y) < 0 : outsidePart(part, x, y) > 0;
      if (isOut) isIn = false;
    }
    if (isIn) return true;
  }
  return false;
}

/** For a hole: whether the point is really inside of it. */
function isOutsideQuad(numbers: readonly number[], x: number, y: number, isHole: boolean): boolean {
  for (let i = 0; i < 8; i += 2) {
    const fromX = numbers[i]!, fromY = numbers[i + 1]!;
    const beside = (x - fromX) * (numbers[(i + 3) % 8]! - fromY) - (y - fromY) * (numbers[(i + 2) % 8]! - fromX);
    if (isHole ? beside >= 0 : beside > 0) return !isHole;
  }
  return isHole;
}

/** Between the four nearest cells. Outside of the map, the way to it comes on top. */
function outsideMap({ columns, lines, distances }: DistanceMap, box: Area, x: number, y: number): number {
  const size = box.height / lines;
  const column = (x - box.x) / size - 0.5, line = (y - box.y) / size - 0.5;
  const nearColumn = Math.min(columns - 1, Math.max(0, column)), nearLine = Math.min(lines - 1, Math.max(0, line));
  const left = Math.min(columns - 2, Math.floor(nearColumn)), top = Math.min(lines - 2, Math.floor(nearLine));
  const right = nearColumn - left, down = nearLine - top, at = top * columns + left;
  const upper = distances[at]! * (1 - right) + distances[at + 1]! * right, lower = distances[at + columns]! * (1 - right) + distances[at + columns + 1]! * right;
  return (upper * (1 - down) + lower * down + Math.hypot(column - nearColumn, line - nearLine)) * size;
}

function outsidePart({ kind, numbers }: FigurePart, x: number, y: number): number {
  if (kind === "quad") {
    let most = -Infinity;
    for (let i = 0; i < 8; i += 2) {
      const fromX = numbers[i]!, fromY = numbers[i + 1]!;
      const alongX = numbers[(i + 2) % 8]! - fromX, alongY = numbers[(i + 3) % 8]! - fromY;
      most = Math.max(most, ((x - fromX) * alongY - (y - fromY) * alongX) / Math.max(Math.sqrt(alongX * alongX + alongY * alongY), 1e-6));
    }
    return most;
  }
  const fromX = x - numbers[0]!, fromY = y - numbers[1]!;
  const radius = numbers[4 + (fromY > 0 ? (fromX > 0 ? 2 : 3) : fromX > 0 ? 1 : 0)]!;
  const pastX = Math.abs(fromX) - numbers[2]! + radius, pastY = Math.abs(fromY) - numbers[3]! + radius;
  return (pastX > 0 && pastY > 0 ? Math.sqrt(pastX * pastX + pastY * pastY) : Math.max(pastX, pastY)) - radius;
}

/** A little above the middle, where it looks as if it were in the middle, and a title has more room below. */
const ABOVE = 0.42;
const centered = (area: Area, width: number, height: number): Area => ({ x: area.x + (area.width - width) / 2, y: area.y + (area.height - height) * ABOVE, width, height });

function plainFigure(kind: keyof typeof SHAPES, area: Area, shape = SHAPES[kind]): Figure {
  const width = Math.min(area.width, area.height * shape), height = width / shape;
  const draw = { heart: (width: number) => heart(width, height), star, circle: (width: number) => circle(width / 2, width / 2, width / 2) }[kind];
  return figureOf(centered(area, width, height), draw(width));
}

type Part = Omit<FigurePart, "beginsGroup">;
/** Each is the part where all of its pieces are. */
type Groups = readonly (readonly Part[])[];

/** From places in the figure's own box to places on the canvas. */
function figureOf(box: Area, groups: Groups): Figure {
  const parts = groups.flatMap((group) => group.map(({ kind, numbers, isHole }, i) => ({
    kind, isHole, beginsGroup: i === 0, numbers: numbers.map((number, at) => (kind === "round" && at > 1 ? number : number + (at % 2 === 0 ? box.x : box.y))),
  })));
  return { box, parts };
}

const moved = (groups: Groups, right: number, down: number): Groups =>
  groups.map((group) => group.map((part) => ({ ...part, numbers: part.numbers.map((number, at) => (part.kind === "round" && at > 1 ? number : number + (at % 2 === 0 ? right : down))) })));

/** A box with round corners: top left, top right, bottom right, bottom left. */
function rounded(left: number, top: number, right: number, bottom: number, radii: readonly [number, number, number, number]): Groups {
  const [halfWidth, halfHeight] = [(right - left) / 2, (bottom - top) / 2];
  return [[{ kind: "round", isHole: false, numbers: [left + halfWidth, top + halfHeight, halfWidth, halfHeight, ...radii.map((radius) => Math.min(radius, halfWidth, halfHeight))] }]];
}

const box = (left: number, top: number, right: number, bottom: number) => rounded(left, top, right, bottom, [0, 0, 0, 0]);
const circle = (x: number, y: number, radius: number) => rounded(x - radius, y - radius, x + radius, y + radius, [radius, radius, radius, radius]);
const quad = (...numbers: number[]): Groups => [[{ kind: "quad", isHole: false, numbers }]];

/** From a place at the top to one at the bottom, cut off level at both. `wide` is measured along the line. */
const slanted = (from: number, top: number, to: number, bottom: number, wide: number) =>
  quad(from - wide / 2, top, from + wide / 2, top, to + wide / 2, bottom, to - wide / 2, bottom);

const any = (...all: Groups[]): Groups => all.flat();
const both = (...all: Groups[]): Groups => [all.flat(2)];
const without = (from: Groups, ...holes: Groups[]): Groups => {
  const parts = holes.flat(2).map((part) => ({ ...part, isHole: true }));
  return from.map((group) => [...group, ...parts]);
};

/** Two circles, and between them and the point below two wide arcs that go on from the circles without a corner. */
function heart(width: number, height: number): Groups {
  const taller = Math.max(0, height / width - 1 / SHAPES.heart); // Then the arcs begin higher up, or its sides would be straight.
  const half = width / 2, radius = half * 0.51, across = half - radius, turn = ((28 - 75 * taller) * Math.PI) / 180;
  const down = height - radius;
  const wider = (across ** 2 + down ** 2 - radius ** 2) / (2 * (radius + across * Math.cos(turn) - down * Math.sin(turn)));
  const [arcX, arcY] = [across - wider * Math.cos(turn), radius - wider * Math.sin(turn)];
  const [meetX, meetY] = [across + radius * Math.cos(turn), radius + radius * Math.sin(turn)];
  return any(
    circle(half - across, radius, radius), circle(half + across, radius, radius),
    both(circle(half + arcX, arcY, wider + radius), circle(half - arcX, arcY, wider + radius), box(half - meetX, meetY, half + meetX, radius + down)),
    quad(half - across, radius, half + across, radius, half + across / 2, radius * 2.2, half - across / 2, radius * 2.2), // What is left open between the three.
  );
}

/** Five points around a circle. */
function star(width: number): Groups {
  const outer = width / 2 / Math.sin((Math.PI * 2) / 5), inner = outer * 0.52;
  const at = (tenth: number, radius: number) => [width / 2 + Math.sin((tenth * Math.PI) / 5) * radius, outer - Math.cos((tenth * Math.PI) / 5) * radius];
  return any(circle(width / 2, outer, inner), ...[0, 2, 4, 6, 8].map((tip) => quad(...at(tip, outer), ...at(tip + 1, inner), ...at(tip + 5, inner), ...at(tip - 1, inner))));
}

/** Its length over how wide it is. */
const ARROW = 1.5;
/** Whether an arrow in this space points up, because it would be small if it pointed to the right. */
export const pointsUp = ({ width, height }: Pick<Area, "width" | "height">): boolean => height > width;
/** To the right, or up in a tall space. Its three points are blunt, so that no photo is a sliver in one of them. */
function arrow(area: Area): Figure {
  const isUp = pointsUp(area);
  const [along, across] = isUp ? [area.height, area.width] : [area.width, area.height];
  const wide = Math.min(across, along / ARROW), length = wide * ARROW;
  const at = (...places: number[]) => quad(...Array.from({ length: 4 }, (_, i) => [places[i * 2]! * length, places[i * 2 + 1]! * wide]).flatMap(([x, y]) => (isUp ? [y!, length - x!] : [x!, y!])));
  return figureOf(isUp ? centered(area, wide, length) : centered(area, length, wide), any(at(0, 0.27, 0.6, 0.27, 0.6, 0.73, 0, 0.73), both(at(0.46, -0.06, 1, 0.48, 1, 0.52, 0.46, 1.06), at(0.4, 0, 1, 0, 1, 1, 0.4, 1))));
}

/** A frame with round corners: strokes at the sides are `wide`, those at the top and bottom `high`. */
function ring(left: number, top: number, right: number, bottom: number, wide: number, high: number): Groups {
  const round = Math.min(right - left, bottom - top) / 2;
  const inner = Math.max(Math.min(wide, high) * 0.25, round - (wide + high) / 2);
  return without(rounded(left, top, right, bottom, [round, round, round, round]), rounded(left + wide, top + high, right - wide, bottom - high, [inner, inner, inner, inner]));
}

/** Like a frame, but with a straight left side, as in B, D and P. */
const bowl = (left: number, top: number, right: number, bottom: number, wide: number, high: number): Groups => {
  const round = Math.min(right - left, (bottom - top) / 2);
  const inner = Math.max(Math.min(wide, high) * 0.25, round - (wide + high) / 2);
  return without(rounded(left, top, right, bottom, [0, round, round, 0]), rounded(left + wide, top + high, right - wide, bottom - high, [0, inner, inner, 0]));
};

/**
 * `w` and `h` are the letter's size, `s` is the width of its upright strokes and `t` the height of its level ones. A hole that opens a letter
 * goes on far past it: where both end on one line, a thin line of photo would stay. Two pieces that meet have to share as much as a frame is
 * wide, or the frame would run along the hidden end of one of them, through a photo.
 */
type Draw = (w: number, h: number, s: number, t: number) => Groups;

const six: Draw = (w, h, s, t) => any(ring(0, h * 0.4, w, h, s, t), without(ring(0, 0, w, h, s, t), box(w * 0.5, h * 0.27, w * 2, h * 2)));
const zero: Draw = (w, h, s, t) => ring(0, 0, w, h, s, t);
const cup: Draw = (w, h, s, t) => without(ring(0, 0, w, h, s, t), box(w * 0.5, h * 0.32, w * 2, h * 0.68));
/** A ring from `top` down, whose sides go on straight up to `start`. */
const hook = (w: number, h: number, s: number, t: number, top: number, start = 0): Groups => {
  const [[, inner]] = ring(0, top, w, h, s, t) as [[FigurePart, FigurePart]], round = Math.min(w, h - top) / 2;
  return without(rounded(0, start, w, h, [0, start > 0 ? round : 0, round, round]), [[inner]]);
};
/** A slanted stroke that begins higher or ends lower than its two places. */
const longer = (from: number, top: number, to: number, bottom: number, wide: number, start: number, end = bottom): Groups => {
  const at = (y: number) => from + ((to - from) * (y - top)) / (bottom - top);
  return slanted(at(start), start, at(end), end, wide);
};
const pillar: Draw = (w, h, s, t) => any(bowl(0, 0, w, h * 0.58, s, t), box(0, 0, s, h));

/** How these were drawn before, in more pieces and with a corner in the bend of the 2. Photos stay where they were with that. */
const forPlaces: Readonly<Record<string, Draw>> = {
  2: (w, h, s, t) => any(
    without(ring(0, 0, w, h * 0.62, s, t), box(-w, h * 0.27, w * 0.6, h), box(-w, h * 0.44, w * 2, h)),
    slanted(w - s * 0.56, h * 0.42, s * 0.6, h - t / 2, s * 1.15), box(0, h - t, w, h),
    quad(w - s * 0.9, h * 0.34, w - s * 0.1, h * 0.34, w - s * 0.3, h * 0.46, w - s * 1.1, h * 0.46), // The two meet here without a line between them.
  ),
  5: (w, h, s, t) => any(
    box(0, 0, w * 0.94, t), box(0, 0, s, h * 0.5),
    without(ring(0, h * 0.36, w, h, s, t), box(-w, 0, w * 0.5, h * 0.73)), box(0, h * 0.36, w * 0.55, h * 0.36 + t),
  ),
  J: (w, h, s, t) => any(box(w - s, 0, w, h * 0.7), without(ring(0, h * 0.3, w, h, s, t), box(-w, -h, w * 2, h * 0.64))),
};
/** Its slanted stroke stands on the foot where that of `forPlaces` does, and never reaches further left, where no photos are. Its sides touch the curve. */
const two: Draw = (w, h, s, t) => {
  const curve = Math.min(w, h * 0.62) / 2, inner = Math.max(Math.min(s, t) * 0.25, curve - (s + t) / 2);
  const [fromX, toX, fromY, toY] = [w - s * 0.56, s * 0.6, h * 0.42, h - t / 2], foot = h - t;
  const onFoot = fromX + ((toX - fromX) * (foot - fromY)) / (toY - fromY);
  /** The line from a place on the foot that leaves a circle to its left, and the nearest place on it. */
  const beside = (x: number, middleX: number, middleY: number, radius: number) => {
    const [overX, overY] = [middleX - x, middleY - foot], far = Math.hypot(overX, overY), turn = Math.asin(Math.min(1, radius / far));
    const [upX, upY] = [(overX * Math.cos(turn) - overY * Math.sin(turn)) / far, (overX * Math.sin(turn) + overY * Math.cos(turn)) / far];
    return { upX, upY, near: far * Math.cos(turn), at: (along: number) => [x + upX * along, foot + upY * along] as const };
  };
  const [middleX, middleY, steep] = [w - s - inner, h * 0.62 - t - inner, Math.hypot(toX - fromX, toY - fromY)], startX = onFoot - s * 0.575;
  const earlier = ((middleX - startX) * (toY - fromY) - (middleY - foot) * (toX - fromX)) / -steep;
  const left = beside(startX, middleX, middleY, Math.max(inner, earlier)), right = beside(onFoot + s * 0.575, w - curve, h * 0.62 - curve, curve);
  // Where the inner side of the curve goes over into that of the stroke.
  const meets = earlier > inner ? (w - s - startX) / left.upX : left.near, [meetX, meetY] = left.at(meets), [endX, endY] = left.at(-foot);
  return any(
    without(ring(0, 0, w, h * 0.62, s, t), box(-w, h * 0.27, middleX, h), quad(meetX, Math.min(middleY, meetY - h * 0.05), meetX, meetY, endX, endY, endX - w * 3, endY)),
    both(quad(...left.at(meets), ...right.at(right.near + h * 0.01), ...right.at((-t * 0.9) / -right.upY), ...left.at((-t * 0.9) / -left.upY)), box(0, 0, w, h)), box(0, foot, w, h),
  );
};

const plainLetters: Readonly<Record<string, Draw>> = {
  A: (w, h, s, t) => any(slanted(w / 2, 0, s * 0.5, h, s), slanted(w / 2, 0, w - s * 0.5, h, s), box(w * 0.2, h * 0.64, w * 0.8, h * 0.64 + t * 0.8)),
  B: (w, h, s, t) => any(bowl(0, 0, w * 0.95, h * 0.5 + t / 2, s, t), bowl(0, h * 0.5 - t / 2, w, h, s, t)),
  C: cup,
  D: (w, h, s, t) => bowl(0, 0, w, h, s, t),
  E: (w, h, s, t) => any(box(0, 0, s, h), box(0, 0, w, t), box(0, (h - t) / 2, w * 0.92, (h + t) / 2), box(0, h - t, w, h)),
  F: (w, h, s, t) => any(box(0, 0, s, h), box(0, 0, w, t), box(0, h * 0.42, w * 0.92, h * 0.42 + t)),
  G: (w, h, s, t) => any(without(zero(w, h, s, t), box(w * 0.5, h * 0.32, w * 2, h * 0.5), box(w * 0.5, h * 0.32, w - s, h * 0.68)), box(w * 0.5, h * 0.5, w, h * 0.5 + t * 0.9), box(w - s, h * 0.5, w, h * 0.75)),
  H: (w, h, s, t) => any(box(0, 0, s, h), box(w - s, 0, w, h), box(0, (h - t) / 2, w, (h + t) / 2)),
  I: (w, h) => box(0, 0, w, h),
  J: (w, h, s, t) => without(hook(w, h, s, t, h * 0.3), box(-w, -h, w - s, h * 0.64)),
  K: (w, h, s) => any(box(0, 0, s, h), slanted(w - s * 0.62, 0, s * 0.8, h * 0.6, s * 1.2), slanted(s * 1.1, h * 0.36, w - s * 0.6, h, s * 1.2)),
  L: (w, h, s, t) => any(box(0, 0, s, h), box(0, h - t, w, h)),
  M: (w, h, s) => any(box(0, 0, s, h), box(w - s, 0, w, h), slanted(s * 0.55, 0, w / 2, h * 0.72, s * 1.12), slanted(w - s * 0.55, 0, w / 2, h * 0.72, s * 1.12)),
  N: (w, h, s) => any(box(0, 0, s, h), box(w - s, 0, w, h), slanted(s * 0.6, 0, w - s * 0.6, h, s * 1.2)),
  O: zero,
  P: pillar,
  Q: (w, h, s, t) => any(zero(w, h, s, t), slanted(w * 0.52, h * 0.66, w - s * 0.55, h, s * 1.1)),
  R: (w, h, s, t) => any(pillar(w, h, s, t), longer(w * 0.45, h * 0.5, w - s * 0.58, h, s * 1.15, h * 0.58 - t * 0.95)),
  S: (w, h, s, t) => any(
    without(ring(0, 0, w, (h + t) / 2, s, t), box(w * 0.5, h * 0.3, w * 2, (h - t) / 2)),
    without(ring(0, (h - t) / 2, w, h, s, t), box(-w, (h + t) / 2, w * 0.5, h * 0.7)),
  ),
  T: (w, h, s, t) => any(box(0, 0, w, t), box((w - s) / 2, 0, (w + s) / 2, h)),
  U: (w, h, s, t) => without(hook(w, h, s, t, h * 0.2), box(s, -h, w - s, h * 0.55)),
  V: (w, h, s) => any(slanted(s * 0.56, 0, w / 2, h, s * 1.12), slanted(w - s * 0.56, 0, w / 2, h, s * 1.12)),
  W: (w, h, s) => any(
    slanted(s * 0.52, 0, w * 0.29, h, s * 1.04), slanted(w / 2, h * 0.12, w * 0.29, h, s * 1.04),
    slanted(w / 2, h * 0.12, w * 0.71, h, s * 1.04), slanted(w - s * 0.52, 0, w * 0.71, h, s * 1.04),
  ),
  X: (w, h, s) => any(slanted(s * 0.52, 0, w - s * 0.52, h, s * 1.04), slanted(w - s * 0.52, 0, s * 0.52, h, s * 1.04)),
  Y: (w, h, s) => any(slanted(s * 0.6, 0, w / 2, h * 0.55, s * 1.2), slanted(w - s * 0.6, 0, w / 2, h * 0.55, s * 1.2), box((w - s) / 2, h * 0.45, (w + s) / 2, h)),
  Z: (w, h, s, t) => any(box(0, 0, w, t), box(0, h - t, w, h), slanted(w - s * 0.62, 0, s * 0.62, h, s * 1.24)),
  0: zero,
  1: (w, h, s) => any(box(w - s, 0, w, h), without(slanted(w - s * 0.3, 0, 0, h * 0.34, s * 1.2), box(w, -h, w * 2, h * 2))),
  2: two,
  3: (w, h, s, t) => any(
    without(ring(0, 0, w * 0.97, (h + t) / 2, s, t), box(-w, h * 0.27, w * 0.42, h)),
    without(ring(0, (h - t) / 2, w, h, s, t), box(-w, 0, w * 0.42, h * 0.73)),
  ),
  4: (w, h, s, t) => any(box(w * 0.92 - s, 0, w * 0.92, h), both(longer(w * 0.92 - s * 0.7, 0, s * 0.42, h * 0.65, s * 0.84, 0, h * 0.62 + t * 0.85), box(0, 0, w, h)), box(0, h * 0.62, w, h * 0.62 + t * 0.9)),
  5: (w, h, s, t) => any(
    box(0, 0, w * 0.94, t), box(0, 0, s, h * 0.5),
    without(hook(w, h, s, t, h * 0.36, h * 0.36), box(-w, h * 0.36 + t, w * 0.5, h * 0.73)),
  ),
  6: six,
  7: (w, h, s, t) => any(box(0, 0, w, t), slanted(w - s * 0.6, 0, w * 0.36, h, s * 1.2)),
  8: (w, h, s, t) => any(ring(w * 0.03, 0, w * 0.97, (h + t) / 2, s, t), ring(0, (h - t) / 2, w, h, s, t)),
  9: (w, h, s, t) => any(ring(0, 0, w, h * 0.6, s, t), without(ring(0, 0, w, h, s, t), box(-w, -h, w * 0.5, h * 0.73))),
  "&": (w, h, s, t) => any(
    ring(w * 0.1, 0, w * 0.76, (h + t) / 2, s * 0.85, t), without(ring(0, (h - t) / 2, w * 0.88, h, s, t), box(w * 0.6, 0, w * 2, h * 0.62)),
    slanted(w * 0.32, h * 0.38, w - s * 0.55, h, s * 1.1), slanted(w - s * 0.5, h * 0.56, w * 0.62, h * 0.94, s),
  ),
};
/** Letters of their own, and those whose mark is no other piece. */
const further: Readonly<Record<string, Draw>> = {
  Æ: (w, h, s, t) => any(slanted(w * 0.45, 0, s * 0.5, h, s), box(w * 0.18, h * 0.62, w * 0.5, h * 0.62 + t * 0.8), box(w * 0.45 - s / 2, 0, w, t), box(w * 0.45, 0, w * 0.45 + s, h), box(w * 0.45, (h - t) / 2, w * 0.95, (h + t) / 2), box(w * 0.45, h - t, w, h)),
  Œ: (w, h, s, t) => any(ring(0, 0, w * 0.62, h, s, t), box(w * 0.62 - s, 0, w * 0.62, h), box(w * 0.4, 0, w, t), box(w * 0.5, (h - t) / 2, w * 0.95, (h + t) / 2), box(w * 0.4, h - t, w, h)),
  Ø: (w, h, s, t) => any(zero(w, h, s, t), slanted(w - s * 0.35, 0, s * 0.35, h, s * 0.62)),
  Ð: (w, h, s, t) => any(moved(bowl(0, 0, w * 0.9, h, s, t), w * 0.1, 0), box(0, (h - t) / 2, w * 0.58, (h + t) / 2)),
  Þ: (w, h, s, t) => any(box(0, 0, s, h), bowl(0, h * 0.18, w, h * 0.8, s, t)),
  Ł: (w, h, s, t) => any(box(w * 0.15, 0, w * 0.15 + s, h), box(w * 0.15, h - t, w, h), quad(0, h * 0.5, w * 0.75, h * 0.28, w * 0.75, h * 0.28 + t, 0, h * 0.5 + t)),
  Ħ: (w, h, s, t) => any(box(w * 0.1, 0, w * 0.1 + s, h), box(w * 0.9 - s, 0, w * 0.9, h), box(0, h * 0.14, w, h * 0.14 + t * 0.8), box(w * 0.1, h * 0.52, w * 0.9, h * 0.52 + t)),
  Ŧ: (w, h, s, t) => any(box(0, 0, w, t), box((w - s) / 2, 0, (w + s) / 2, h), box(w * 0.14, h * 0.45, w * 0.86, h * 0.45 + t)),
  Ŋ: (w, h, s, t) => any(box(0, 0, s, h * 0.8), box(w - s, 0, w, h), slanted(s * 0.55, 0, w - s * 0.55, h * 0.72, s * 1.1), box(w * 0.42, h - t * 0.8, w, h)),
  Ľ: (w, h, s, t) => any(box(0, 0, s, h), box(0, h - t, w, h), slanted(w - s * 0.42, 0, w - s * 0.62, h * 0.3, s * 0.8)),
};
const drawings: Readonly<Record<string, Draw>> = { ...plainLetters, ...further, Đ: further.Ð! };

/**
 * From `from` to `to` above or below a letter whose middle is at `x` and whose side is `side` away from it. `u` is the width of a usual letter.
 */
interface Mark {
  readonly isBelow?: boolean;
  /** It goes on from the letter without a gap. */
  readonly touches?: boolean;
  /** The least width of the letter with it, for an I. */
  readonly wide: number;
  readonly draw: (x: number, from: number, to: number, u: number, side: number) => Groups;
}

const dot = (x: number, from: number, to: number, u: number) => {
  const half = u * 0.19, round = Math.min(half, (to - from) / 2);
  return rounded(x - half, from, x + half, to, [round, round, round, round]);
};
/** A piece around `x` with straight sides, from one height with half its width there to another. */
const fromTo = (x: number, top: number, half: number, bottom: number, otherHalf: number) => quad(x - half, top, x + half, top, x + otherHalf, bottom, x - otherHalf, bottom);
/** Two slanted strokes that meet at the tip, as one piece with a hole. */
const hat = (x: number, from: number, to: number, u: number) => without(fromTo(x, from, u * 0.17, to, u * 0.47), fromTo(x, from + (to - from) * 0.57, u * 0.001, to * 2 - from, u * 0.43));
const caron = (x: number, from: number, to: number, u: number) => without(fromTo(x, from, u * 0.47, to, u * 0.17), fromTo(x, from * 2 - to, u * 0.43, to - (to - from) * 0.57, u * 0.001));
const comma: Mark = { isBelow: true, wide: 0.5, draw: (x, from, to, u) => slanted(x + u * 0.06, from, x - u * 0.08, to, u * 0.36) };
/** By the mark's own character. For another one, a line here is enough. */
const marks: Readonly<Record<string, Mark>> = {
  "\u0300": { wide: 0.62, draw: (x, from, to, u) => slanted(x - u * 0.12, from, x + u * 0.12, to, u * 0.42) }, // À
  "\u0301": { wide: 0.62, draw: (x, from, to, u) => slanted(x + u * 0.12, from, x - u * 0.12, to, u * 0.42) }, // Á
  "\u0302": { wide: 0.95, draw: hat }, // Â
  "\u030c": { wide: 0.95, draw: caron }, // Č
  "\u0303": { wide: 0.98, draw: (x, from, to, u) => { // Ñ, with a hollow above on the right and one below on the left.
    const high = to - from;
    return without(quad(x - u * 0.27, from, x + u * 0.48, from, x + u * 0.27, to, x - u * 0.48, to), fromTo(x + u * 0.2, from - high, u * 0.8, from + high * 0.36, u * 0.04), fromTo(x - u * 0.2, to - high * 0.36, u * 0.04, to + high, u * 0.8));
  } },
  "\u0308": { wide: 0.95, draw: (x, from, to, u) => any(dot(x - u * 0.27, from, to, u), dot(x + u * 0.27, from, to, u)) }, // Ä
  "\u0307": { wide: 0.4, draw: dot }, // Ż
  "\u030a": { wide: 0.7, touches: true, draw: (x, from, to, u) => ring(x - u * 0.33, from, x + u * 0.33, to, u * 0.2, (to - from) * 0.3) }, // Å
  "\u030b": { wide: 1, draw: (x, from, to, u) => any(slanted(x - u * 0.15, from, x - u * 0.33, to, u * 0.32), slanted(x + u * 0.33, from, x + u * 0.15, to, u * 0.32)) }, // Ő
  "\u0304": { wide: 0.85, draw: (x, from, to, u) => box(x - u * 0.42, from + (to - from) * 0.25, x + u * 0.42, to) }, // Ā
  "\u0306": { wide: 0.9, draw: (x, from, to, u) => { // Ă
    const high = to - from, inner = Math.min(u * 0.17, high * 0.3);
    return without(rounded(x - u * 0.44, from, x + u * 0.44, to, [0, 0, high, high]), rounded(x - u * 0.17, from - high * 2, x + u * 0.17, to - high * 0.56, [0, 0, inner, inner]));
  } },
  "\u0326": comma, // Ș
  "\u0327": { isBelow: true, touches: true, wide: 0.6, draw: (x, from, to, u) => any(box(x - u * 0.12, from, x + u * 0.16, to), box(x - u * 0.3, from + (to - from) * 0.45, x + u * 0.16, to)) }, // Ç
  "\u0328": { isBelow: true, touches: true, wide: 0.6, draw: (x, from, to, u, side) => any(slanted(x + side - u * 0.18, from, x + side - u * 0.36, to, u * 0.3), box(x + side - u * 0.5, from + (to - from) * 0.5, x + side, to)) }, // Ą
};
/** What Unicode calls a cedilla looks like a comma below these. */
const WITH_COMMA = "GKLNR";

/** Of a letter with one stroke at each side and nothing between. */
const widths: Readonly<Record<string, number>> = { I: 0.38, M: 1.35, W: 1.5, A: 1.3, V: 1.15, X: 1.2, 4: 1.2, K: 1.08, N: 1.1, Q: 1.05, 1: 0.62, "&": 1.2, "♥": 1.5, J: 0.9, E: 0.88, F: 0.88, L: 0.85, Æ: 1.6, Œ: 1.75, Ø: 1.05, Ð: 1.1, Đ: 1.1, Ł: 1, Ħ: 1.12, Ľ: 0.95, Ŋ: 1.25 };

/** How many characters a person can write. */
export const MOST_LETTERS = 4;

/** A letter with its mark: both have a drawing. */
function partsOf(character: string): { readonly letter: string; readonly mark?: Mark } | undefined {
  if (character === "♥" || Object.hasOwn(drawings, character)) return { letter: character };
  const [letter, sign, ...more] = character.normalize("NFD");
  if (more.length > 0 || !Object.hasOwn(drawings, letter!) || !Object.hasOwn(marks, sign!)) return undefined;
  return { letter: letter!, mark: sign === "\u0327" && WITH_COMMA.includes(letter!) ? comma : marks[sign!]! };
}

/** `own` is the width of the letter alone, and `wide` with its mark. As parts of a usual letter's width. */
function glyphOf(character: string): { readonly letter: string; readonly mark?: Mark; readonly own: number; readonly wide: number } {
  const parts = partsOf(character)!, own = widths[parts.letter] ?? 1;
  return { ...parts, own, wide: Math.max(own, parts.mark?.wide ?? 0) };
}

/** What is drawn of what a person writes: capitals with their marks, digits, & and ♥. A letter with marks that have no drawing loses them, and all else goes. */
export function lettersIn(written: string): string {
  return charactersIn(written, false).join("");
}

/** The same, one by one, and with letters that a font draws. */
export function charactersIn(written: string, isWithScripts = true): readonly string[] {
  const capitals = written.replace(/[ßẞ]/g, "ss").replace(/[\u2764\u2665\u{1f493}-\u{1f49f}\u{1f5a4}\u{1f90d}\u{1f90e}\u{1f9e1}]/gu, "♥").toUpperCase().normalize("NFC");
  return splitLetters(capitals).flatMap((character) => {
    if (scriptOf(character)) return isWithScripts ? [character] : [];
    const plain = character.normalize("NFD")[0]!;
    return partsOf(character) ? [character] : Object.hasOwn(drawings, plain) ? [plain] : [];
  }).slice(0, MOST_LETTERS);
}
