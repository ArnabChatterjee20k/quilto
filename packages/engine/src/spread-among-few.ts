import type { Photo } from "./collage.ts";
import { cellRatio, cut } from "./slices.ts";
import type { Slice } from "./slices.ts";
import { waysToCut } from "./uncropped-ways.ts";
import type { Way } from "./uncropped-ways.ts";

/** Up to this many others for each large photo. */
export const MOST_AMONG_FEW = 5;

/** A large photo should have about this many times the area of the largest other one. */
const STANDS_OUT = 1.6;
/** How many times as large as the smallest one another large photo can be before it costs something. */
const ALIKE = 1.6;
/** Up to this many others in a field, there are too few ways. Then some more crop the others a bit. */
const FEW_WAYS = 3;
const SQUEEZED = [1, 0.7, 0.85, 1.18, 1.4];
/** What it costs that two large photos touch, that the others are cropped a bit, and that all are cropped to fill the canvas. */
const TOUCHING = 4;
const SQUEEZING = 0.05;
const CROPPING = 12;
/** How many ways are kept to go on with. */
const MOST_FIELDS = 24;
const MOST_ROWS = 50;
const MOST_WHOLES = 60;

/** From where to where a large photo is at an edge. */
type Span = readonly [from: number, to: number];

/** Some photos put together without cropping them to fit. All lengths have the same scale. */
interface Together {
  /** Of the smallest and the largest large photo, and of the largest other one. */
  readonly large: number;
  readonly largest: number;
  readonly small: number;
  readonly cost: number;
  readonly slices: () => { readonly slice: Slice; readonly length: number }[];
}

/** One large photo and some others, 1 high. */
interface Field extends Together {
  readonly width: number;
  readonly atLeft: Span | undefined;
  readonly atRight: Span | undefined;
  readonly atTop: Span | undefined;
  readonly atBottom: Span | undefined;
}

/** Fields side by side. At first 1 high, and then 1 wide. */
interface Row extends Together {
  readonly length: number;
  readonly atRight: Span | undefined;
  readonly atTop: readonly Span[];
  readonly atBottom: readonly Span[];
  /** Differs where another one would fit better next to it. */
  readonly edges: number;
}

/** Rows below each other, 1 wide. */
interface Whole extends Together {
  readonly length: number;
  readonly atBottom: readonly Span[];
  readonly edges: number;
}

const NOTHING = { large: Infinity, largest: 0, small: 0, cost: 0, length: 0, atBottom: [], edges: 0, slices: () => [] };

/**
 * Among few others, large photos apart from each other. Each gets some others around it in every way that crops none of
 * them, or little, and these fields are put side by side in rows, or below each other in columns. `shape` is the canvas width
 * over its height. In the arrangement for some `times`, a large photo should have that many times the area of another one.
 */
export function spreadAmongFew(photos: readonly Photo[], count: number, shape: number): (times: number) => Slice | undefined {
  const waysAround = [true, false].map((inRows) => {
    const ratios = photos.map((photo) => cellRatio(photo, 0.5, 2.5) ** (inRows ? 1 : -1));
    let next = count;
    return ratios.slice(0, count).map((_, large) => {
      const start = next;
      next += Math.floor((photos.length - count + large) / count);
      return fieldsOf(ratios, large, start, next, inRows);
    });
  });
  return (times) => bestOf(waysAround.map((fields) => fields.map((all) => fittestFields(all, times))) as [Field[][], Field[][]], count, shape);
}

function bestOf([inRows, inColumns]: readonly [Field[][], Field[][]], count: number, shape: number): Slice | undefined {
  let best: { readonly whole: Whole; readonly cost: number; readonly inRows: boolean } | undefined;
  for (const fields of [inRows, inColumns]) {
    const wanted = fields === inRows ? 1 / shape : shape;
    const groupings = evenGroups(count).map((sizes) => ({ sizes, unlikeSquares: Math.abs(Math.log(sizes.length ** 2 / wanted / count)) }));
    const nearest = Math.min(...groupings.map(({ unlikeSquares }) => unlikeSquares));
    for (const { sizes, unlikeSquares } of groupings) {
      if (unlikeSquares > Math.max(nearest, Math.log(2.6))) continue;
      let first = 0;
      let wholes: Whole[] = [NOTHING];
      for (const size of sizes) {
        const rows = fields.slice(first, first += size).reduce<Row[]>((rows, ways) => fittest(rows, ways, besideEachOther, MOST_ROWS), [{ ...NOTHING, atRight: undefined, atTop: [] }])
          .map((row) => asWideAsAll(row, fields === inRows));
        wholes = fittest(wholes, rows, belowEachOther, MOST_WHOLES);
      }
      for (const whole of wholes) {
        const cost = costOf(whole) + Math.log(whole.length / wanted) ** 2 * CROPPING;
        if (cost < (best?.cost ?? Infinity)) best = { whole, cost, inRows: fields === inRows };
      }
    }
  }
  return best && joined(best.whole.slices(), !best.inRows);
}

/** With what it costs that a large photo doesn't stand out, or that the large ones are not alike. */
const costOf = ({ cost, large, largest, small }: Together): number => costWith(cost, large, largest, small);

function costWith(cost: number, large: number, largest: number, small: number): number {
  return cost + Math.max(0, Math.log((STANDS_OUT * small) / large)) * 16 + Math.max(0, Math.log(largest / large / ALIKE)) ** 2;
}

/** The numbers of the costs, from low to high. Usually the first tenth is enough, so the others are only put in order when they are needed. */
function* byCost(costs: Float64Array): Generator<number, void> {
  const sorted = costs.slice().sort();
  let from = -Infinity;
  for (let count = 150; from < Infinity; count *= 3) {
    const to = count < sorted.length ? sorted[count]! : Infinity;
    const next: number[] = [];
    for (let i = 0; i < costs.length; i++) if (costs[i]! >= from && costs[i]! < to) next.push(i);
    yield* next.sort((one, other) => costs[one]! - costs[other]!);
    from = to;
  }
}

/** How to put two together, and what is known of that before. */
interface Joining<One, Other, Both> {
  cost(one: One, other: Other): number;
  length(one: One, other: Other): number;
  edges(one: One, other: Other): number;
  join(one: One, other: Other): Both;
}

/** Of all pairs those that cost least, and a few of every length and with every kind of edge. Only these are put together. */
function fittest<One extends Together, Other extends Together, Both>(ones: readonly One[], others: readonly Other[], { cost, length, edges, join }: Joining<One, Other, Both>, most: number): Both[] {
  const costs = new Float64Array(ones.length * others.length);
  ones.forEach((one, i) => others.forEach((other, j) => {
    costs[i * others.length + j] = costWith(cost(one, other), Math.min(one.large, other.large), Math.max(one.largest, other.largest), Math.max(one.small, other.small));
  }));
  const seen = new Map<number, number>();
  const chosen: Both[] = [];
  for (const pair of byCost(costs)) {
    if (chosen.length === most) break;
    const [one, other] = [ones[Math.floor(pair / others.length)]!, others[pair % others.length]!];
    const kind = Math.round(Math.log(length(one, other)) * 8) * 65536 + (edges(one, other) % 65536);
    const alike = seen.get(kind) ?? 0;
    if (alike === 2) continue;
    seen.set(kind, alike + 1);
    chosen.push(join(one, other));
  }
  return chosen;
}

const overlaps = (one: Span | undefined, other: Span | undefined): boolean => one !== undefined && other !== undefined && Math.min(one[1], other[1]) - Math.max(one[0], other[0]) > 1e-6;

const moved = ([from, to]: Span, by: number): Span => [from + by, to + by];

const besideEachOther: Joining<Row, Field, Row> = {
  cost: (row, field) => row.cost + field.cost + (overlaps(row.atRight, field.atLeft) ? TOUCHING : 0),
  length: (row, field) => row.length + field.width,
  edges: (row, { atTop, atBottom, atRight }) => row.edges * 8 + Number(atTop !== undefined) + Number(atBottom !== undefined) * 2 + Number(atRight !== undefined) * 4,
  join: (row, field) => {
    const { length } = row;
    const { atTop, atBottom, atRight } = field;
    return {
      large: Math.min(row.large, field.large), largest: Math.max(row.largest, field.largest), small: Math.max(row.small, field.small),
      cost: besideEachOther.cost(row, field), length: besideEachOther.length(row, field), edges: besideEachOther.edges(row, field), atRight,
      atTop: atTop ? [...row.atTop, moved(atTop, length)] : row.atTop,
      atBottom: atBottom ? [...row.atBottom, moved(atBottom, length)] : row.atBottom,
      slices: () => [...row.slices(), ...field.slices()],
    };
  },
};

/** The same row 1 wide. Its length is then its height. */
function asWideAsAll(row: Row, inRows: boolean): Row {
  const scale = 1 / row.length;
  const scaled = ([from, to]: Span): Span => [from * scale, to * scale];
  return {
    ...row, large: row.large * scale ** 2, largest: row.largest * scale ** 2, small: row.small * scale ** 2, length: scale,
    atTop: row.atTop.map(scaled), atBottom: row.atBottom.map(scaled), slices: () => [{ slice: joined(row.slices(), inRows), length: scale }],
  };
}

const belowEachOther: Joining<Whole, Row, Whole> = {
  cost: (whole, row) => {
    let touching = 0;
    for (const above of whole.atBottom) for (const span of row.atTop) if (overlaps(above, span)) touching++;
    return whole.cost + row.cost + touching * TOUCHING;
  },
  length: (whole, row) => whole.length + row.length,
  edges: (_, row) => row.atBottom.reduce((sum, [from, to]) => sum * 9 + 1 + Math.floor((from + to) * 4), 0),
  join: (whole, row) => ({
    large: Math.min(whole.large, row.large), largest: Math.max(whole.largest, row.largest), small: Math.max(whole.small, row.small),
    cost: belowEachOther.cost(whole, row), length: belowEachOther.length(whole, row), edges: belowEachOther.edges(whole, row), atBottom: row.atBottom,
    slices: () => [...whole.slices(), ...row.slices()],
  }),
};

const joined = (parts: readonly { readonly slice: Slice; readonly length: number }[], across: boolean): Slice =>
  parts.length === 1 ? parts[0]!.slice : cut(across, parts.map(({ slice }) => slice), parts.map(({ length }) => length));

/** Before it is known how large the large photo should be. */
interface AnyField extends Field {
  /** How many times the area of the others it has, on average. */
  readonly times: number;
}

/** The large photo with the others from `start` to `end`. They keep their order, and it can be anywhere among them. */
function fieldsOf(ratios: readonly number[], large: number, start: number, end: number, inRows: boolean): AnyField[] {
  const others = Array.from({ length: end - start }, (_, i) => start + i);
  const all: AnyField[] = [];
  // Among more, every second place is enough to choose from.
  for (let at = 0; at <= others.length; at += others.length > 4 ? 2 : 1) {
    const ids = [...others.slice(0, at), large, ...others.slice(at)];
    for (const squeezed of others.length <= FEW_WAYS ? SQUEEZED : [1]) {
      const own = ids.map((id) => ratios[id]! * (id === large ? 1 : squeezed));
      const found = new Map<string, readonly Way[]>();
      for (const { slice, ratio, parts } of [...waysToCut(own, 0, own.length, true, found), ...waysToCut(own, 0, own.length, false, found)]) {
        const area = parts[at]!;
        let least = 1, most = 0;
        parts.forEach((part, i) => {
          if (i === at) return;
          least = Math.min(least, part);
          most = Math.max(most, part);
        });
        if (area < most) continue;
        const { x, y, width, height } = boxIn(slice, at, 0, 0, ratio, 1)!;
        const [upright, level]: [Span, Span] = [[y, y + height], [x, x + width]];
        all.push({
          width: ratio, large: area * ratio, largest: area * ratio, small: most * ratio,
          times: (area * others.length) / (1 - area), cost: Math.log(most / least) ** 2 * 0.08 + (squeezed === 1 ? 0 : SQUEEZING),
          atLeft: x < 1e-6 ? upright : undefined, atRight: x + width > ratio - 1e-6 ? upright : undefined,
          atTop: y < 1e-6 ? level : undefined, atBottom: y + height > 1 - 1e-6 ? level : undefined,
          slices: () => [{ slice: withIds(slice, ids, inRows), length: ratio }],
        });
      }
    }
  }
  return all;
}

/** Those that cost least, and one of every width and with every kind of edge. */
function fittestFields(all: readonly AnyField[], times: number): Field[] {
  const seen = new Set<string>();
  return all.map((field): Field => ({ ...field, cost: Math.log(field.times / times) ** 2 * 0.5 + field.cost })).sort((one, other) => costOf(one) - costOf(other)).filter(({ width, atLeft, atRight, atTop, atBottom }) => {
    const kind = [Math.round(Math.log(width) * 5), !atLeft, !atRight, !atTop, !atBottom].join();
    return !seen.has(kind) && seen.add(kind);
  }).slice(0, MOST_FIELDS);
}

/** With the photos' own numbers. Columns are rows on their side. */
function withIds(slice: Slice, ids: readonly number[], inRows: boolean): Slice {
  return typeof slice === "number" ? ids[slice]! : { ...slice, across: slice.across === inRows, parts: slice.parts.map((part) => withIds(part, ids, inRows)) };
}

/** Where a photo is when the slices fill this rectangle. */
function boxIn(slice: Slice, photo: number, x: number, y: number, width: number, height: number): { x: number; y: number; width: number; height: number } | undefined {
  if (typeof slice === "number") return slice === photo ? { x, y, width, height } : undefined;
  const { across, parts, shares } = slice;
  for (let i = 0; i < parts.length; i++) {
    const [ownWidth, ownHeight] = across ? [width * shares[i]!, height] : [width, height * shares[i]!];
    const found = boxIn(parts[i]!, photo, x, y, ownWidth, ownHeight);
    if (found) return found;
    if (across) x += ownWidth;
    else y += ownHeight;
  }
  return undefined;
}

/** Every way to put this many into rows whose lengths differ by at most one. */
export function evenGroups(count: number): number[][] {
  const all: number[][] = [];
  for (let rows = 1; rows <= count; rows++) {
    const short = Math.floor(count / rows), long = count - short * rows;
    const go = (sizes: readonly number[], longLeft: number): void => {
      if (sizes.length === rows) return void all.push([...sizes]);
      if (longLeft > 0) go([...sizes, short + 1], longLeft - 1);
      if (rows - sizes.length > longLeft) go([...sizes, short], longLeft);
    };
    go([], long);
  }
  return all;
}
