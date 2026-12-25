import type { Photo } from "./collage.ts";
import { MOST_NUDGED } from "./nudge-apart.ts";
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
interface Kept {
  readonly fields: number;
  readonly rows: number;
  readonly wholes: number;
  /** How many arrangements are given back, and how many of them with the same number of fields in each row. */
  readonly arrangements: number;
  readonly alike: number;
}

/** Nearly always enough with four or more others for each large photo. */
const QUICK: Kept = { fields: 14, rows: 25, wholes: 30, arrangements: 16, alike: 3 };
const THOROUGH: Kept = { fields: 24, rows: 60, wholes: 80, arrangements: 40, alike: 9 };

export interface FewSearch {
  /** Otherwise nothing is given where large photos touch by more than what can be nudged away. */
  readonly mayTouch: boolean;
  readonly isThorough: boolean;
}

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
 * over its height. In the arrangements for some `times`, a large photo should have that many times the area of another one. The
 * best ones come first.
 */
export function spreadAmongFew(photos: readonly Photo[], count: number): (times: number, shape: number, search: FewSearch) => Slice[] {
  const ratios = photos.map((photo) => cellRatio(photo, 0.5, 2.5));
  let next = count;
  const waysAround = ratios.slice(0, count).map((_, large) => {
    const start = next;
    next += Math.floor((photos.length - count + large) / count);
    return fieldsOf(ratios, large, start, next);
  });
  return (times, shape, { mayTouch, isThorough }) => {
    const kept = isThorough ? THOROUGH : QUICK;
    const rowsFor = (inRows: boolean) => rowsOf(waysAround.map((all) => fittestFields(inRows ? all.inRows : all.inColumns, times, kept.fields)), inRows, mayTouch, kept);
    return bestOf(rowsFor(true), rowsFor(false), count, shape, mayTouch, kept);
  };
}

/** The ways to put this many fields into a row, from the first one on. */
type RowsOf = (first: number, size: number) => readonly Row[];

function rowsOf(fields: readonly (readonly Field[])[], inRows: boolean, mayTouch: boolean, kept: Kept): RowsOf {
  const found = new Map<string, readonly Row[]>();
  return (first, size) => {
    let rows = found.get(`${first} ${size}`);
    if (!rows) {
      rows = fields.slice(first, first + size).reduce<Row[]>((rows, ways) => fittest(pairsOf(rows, ways, touchingBeside, mayTouch), beside, kept.rows), [{ ...NOTHING, atRight: undefined, atTop: [] }])
        .map((row) => asWideAsAll(row, inRows));
      found.set(`${first} ${size}`, rows);
    }
    return rows;
  };
}

function bestOf(inRows: RowsOf, inColumns: RowsOf, count: number, shape: number, mayTouch: boolean, kept: Kept): Slice[] {
  const best: { readonly whole: Whole; readonly cost: number; readonly inRows: boolean }[] = [];
  for (const rowsFrom of [inRows, inColumns]) {
    const wanted = rowsFrom === inRows ? 1 / shape : shape;
    const groupings = evenGroups(count).map((sizes) => ({ sizes, unlikeSquares: Math.abs(Math.log(sizes.length ** 2 / wanted / count)) }));
    const nearest = Math.min(...groupings.map(({ unlikeSquares }) => unlikeSquares));
    for (const { sizes, unlikeSquares } of groupings) {
      if (unlikeSquares > Math.max(nearest, Math.log(2.6))) continue;
      let first = 0;
      let wholes: Whole[] = [NOTHING];
      for (const size of sizes) {
        const rows = rowsFrom(first, size);
        first += size;
        wholes = fittest(pairsOf(wholes, rows, touchingBelow, mayTouch), below, kept.wholes);
      }
      best.push(...wholes.map((whole) => ({ whole, cost: totalCost(whole) + Math.log(whole.length / wanted) ** 2 * CROPPING, inRows: rowsFrom === inRows }))
        .sort((one, other) => one.cost - other.cost).slice(0, kept.alike));
    }
  }
  return best.sort((one, other) => one.cost - other.cost).slice(0, kept.arrangements).map(({ whole, inRows }) => joined(whole.slices(), !inRows));
}

const totalCost = ({ cost, large, largest, small }: Together): number => costOf(cost, large, largest, small);

/** With what it costs that a large photo doesn't stand out, or that the large ones are not alike. */
function costOf(cost: number, large: number, largest: number, small: number): number {
  return cost + Math.max(0, Math.log((STANDS_OUT * small) / large)) * 16 + Math.max(0, Math.log(largest / large / ALIKE)) ** 2;
}

const byCost = <Each>(all: readonly Each[], costOf: (each: Each) => number): { readonly each: Each; readonly cost: number }[] =>
  all.map((each) => ({ each, cost: costOf(each) })).sort((one, other) => one.cost - other.cost);

/** Two that can be put together. Most are not worth it, so that is done only for those that are kept. */
interface Pair<One, Other> {
  readonly one: One;
  readonly other: Other;
  readonly touching: number;
}

/** The pairs that cost least, and a few of every length and with every kind of edge. */
function fittest<One extends Row | Whole, Other extends Together>(pairs: readonly Pair<One, Other>[], together: (pair: Pair<One, Other>) => One, most: number): One[] {
  const sorted = byCost(pairs, ({ one, other, touching }) => costOf(one.cost + other.cost + touching * TOUCHING, Math.min(one.large, other.large), Math.max(one.largest, other.largest), Math.max(one.small, other.small)));
  const seen = new Map<number, number>();
  const chosen: One[] = [];
  for (const { each: pair } of sorted) {
    if (chosen.length === most) break;
    const each = together(pair);
    const kind = Math.round(Math.log(each.length) * 8) * 65536 + (each.edges % 65536);
    const alike = seen.get(kind) ?? 0;
    if (alike === 2) continue;
    seen.set(kind, alike + 1);
    chosen.push(each);
  }
  return chosen;
}

/** Each of these with each of the others, but not where large photos touch that may not. */
function pairsOf<One, Other>(ones: readonly One[], others: readonly Other[], touchingIn: (one: One, other: Other) => number, mayTouch: boolean): Pair<One, Other>[] {
  const pairs: Pair<One, Other>[] = [];
  for (const one of ones) for (const other of others) {
    const touching = touchingIn(one, other);
    if (touching === 0 || mayTouch) pairs.push({ one, other, touching });
  }
  return pairs;
}

/** Less than that is moved out of the way later. */
const touch = (one: Span | undefined, other: Span | undefined): boolean => one !== undefined && other !== undefined && Math.min(one[1], other[1]) - Math.max(one[0], other[0]) > MOST_NUDGED * Math.min(one[1] - one[0], other[1] - other[0]);

const moved = ([from, to]: Span, by: number): Span => [from + by, to + by];

const touchingBeside = (row: Row, field: Field): number => Number(touch(row.atRight, field.atLeft));

function beside({ one: row, other: field, touching }: Pair<Row, Field>): Row {
  const { length } = row;
  const { atTop, atBottom, atRight } = field;
  return {
    ...bothOf(row, field, touching), length: length + field.width, atRight,
    atTop: atTop ? [...row.atTop, moved(atTop, length)] : row.atTop,
    atBottom: atBottom ? [...row.atBottom, moved(atBottom, length)] : row.atBottom,
    edges: row.edges * 8 + Number(atTop !== undefined) + Number(atBottom !== undefined) * 2 + Number(atRight !== undefined) * 4,
  };
}

const bothOf = (one: Together, other: Together, touching: number): Together => ({
  large: Math.min(one.large, other.large), largest: Math.max(one.largest, other.largest), small: Math.max(one.small, other.small),
  cost: one.cost + other.cost + touching * TOUCHING, slices: () => [...one.slices(), ...other.slices()],
});

/** The same row 1 wide. Its length is then its height. */
function asWideAsAll(row: Row, inRows: boolean): Row {
  const scale = 1 / row.length;
  const scaled = ([from, to]: Span): Span => [from * scale, to * scale];
  return {
    ...row, large: row.large * scale ** 2, largest: row.largest * scale ** 2, small: row.small * scale ** 2, length: scale,
    atTop: row.atTop.map(scaled), atBottom: row.atBottom.map(scaled), slices: () => [{ slice: joined(row.slices(), inRows), length: scale }],
  };
}

function touchingBelow(whole: Whole, row: Row): number {
  let touching = 0;
  for (const above of whole.atBottom) for (const span of row.atTop) if (touch(above, span)) touching++;
  return touching;
}

const below = ({ one: whole, other: row, touching }: Pair<Whole, Row>): Whole => ({
  ...bothOf(whole, row, touching), length: whole.length + row.length, atBottom: row.atBottom,
  edges: row.atBottom.reduce((sum, [from, to]) => sum * 9 + 1 + Math.floor((from + to) * 4), 0),
});

const joined = (parts: readonly { readonly slice: Slice; readonly length: number }[], across: boolean): Slice =>
  parts.length === 1 ? parts[0]!.slice : cut(across, parts.map(({ slice }) => slice), parts.map(({ length }) => length));

/** Before it is known how large the large photo should be. */
interface AnyField extends Field {
  /** How many times the area of the others it has, on average. */
  readonly times: number;
  /** The same for those of about the same width with the large photo at the same edges. */
  readonly kind: number;
}

/** The large photo with the others from `start` to `end`. They keep their order, and it can be anywhere among them. In columns, the fields lie on their side. */
function fieldsOf(ratios: readonly number[], large: number, start: number, end: number): { readonly inRows: AnyField[]; readonly inColumns: AnyField[] } {
  const others = Array.from({ length: end - start }, (_, i) => start + i);
  const inRows: AnyField[] = [], inColumns: AnyField[] = [];
  // Among more, every second place is enough to choose from.
  for (let at = 0; at <= others.length; at += others.length > 4 ? 2 : 1) {
    const ids = [...others.slice(0, at), large, ...others.slice(at)];
    for (const squeezed of others.length <= FEW_WAYS ? SQUEEZED : [1]) {
      const own = ids.map((id) => ratios[id]! * (id === large ? 1 : squeezed));
      const found = new Map<string, readonly Way[]>();
      for (const { slice: sliceOf, ratio, parts } of [...waysToCut(own, 0, own.length, true, found), ...waysToCut(own, 0, own.length, false, found)]) {
        const area = parts[at]!;
        let least = 1, most = 0;
        parts.forEach((part, i) => {
          if (i === at) return;
          least = Math.min(least, part);
          most = Math.max(most, part);
        });
        if (area < most) continue;
        const slice = sliceOf();
        const { x, y, width, height } = boxIn(slice, at, 0, 0, ratio, 1)!;
        const times = (area * others.length) / (1 - area), cost = Math.log(most / least) ** 2 * 0.08 + (squeezed === 1 ? 0 : SQUEEZING);
        /** All fields are 1 high, whichever way they lie. */
        const fieldWith = (width: number, across: Span, down: Span): AnyField => {
          const isAtLeft = across[0] < 1e-6, isAtRight = across[1] > width - 1e-6, isAtTop = down[0] < 1e-6, isAtBottom = down[1] > 1 - 1e-6;
          return {
            width, large: area * width, largest: area * width, small: most * width, times, cost,
            kind: Math.round(Math.log(width) * 5) * 16 + Number(isAtLeft) * 8 + Number(isAtRight) * 4 + Number(isAtTop) * 2 + Number(isAtBottom),
            atLeft: isAtLeft ? down : undefined, atRight: isAtRight ? down : undefined, atTop: isAtTop ? across : undefined, atBottom: isAtBottom ? across : undefined,
            slices: () => [{ slice: withIds(slice, ids), length: width }],
          };
        };
        inRows.push(fieldWith(ratio, [x, x + width], [y, y + height]));
        inColumns.push(fieldWith(1 / ratio, [y / ratio, (y + height) / ratio], [x / ratio, (x + width) / ratio]));
      }
    }
  }
  return { inRows, inColumns };
}

/** Those that cost least, and one of every width and with every kind of edge. */
function fittestFields(all: readonly AnyField[], times: number, most: number): Field[] {
  const costs = all.map((field) => ({ field, cost: Math.log(field.times / times) ** 2 * 0.5 + field.cost }));
  const seen = new Set<number>();
  const chosen: Field[] = [];
  for (const { each: { field, cost } } of byCost(costs, ({ field, cost }) => costOf(cost, field.large, field.largest, field.small))) {
    if (chosen.length === most) break;
    if (seen.has(field.kind)) continue;
    seen.add(field.kind);
    chosen.push({ ...field, cost });
  }
  return chosen;
}

/** With the photos' own numbers. */
function withIds(slice: Slice, ids: readonly number[]): Slice {
  return typeof slice === "number" ? ids[slice]! : { ...slice, parts: slice.parts.map((part) => withIds(part, ids)) };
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
