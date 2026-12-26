import type { Collage, Photo } from "./collage.ts";
import type { Area } from "./photomosaic.ts";
import { areaForPhotos } from "./place-photos.ts";
import { figuresIn, lettersOf, outsideFigures, pointsUp } from "./shape-outline.ts";
import type { Figure, ShapeForm } from "./shape-outline.ts";
import { cellRatio } from "./slices.ts";
import { mapOf } from "./word-drawing.ts";
import type { DistanceMap } from "./word-drawing.ts";

export interface ShapePlace extends Area {
  /** What part of it the outline leaves. */
  readonly seen: number;
}

/** Less than this of a photo, and nobody can tell what it is. A little more than a third, because the raster is coarse. */
const LEAST_SEEN = 0.38;
/** In letters from a font, a photo that would show less than this gives a part of its place to the one above or below, or the rows are found again with a finer raster. */
const LEAST_SEEN_DRAWN = 1 / 3, FINER = [1.15, 1.3, 1.5, 1.75];
/** Width over height, or height over width. A longer strip hardly shows anything. */
const LONGEST = 2.9;
/** Lines of the raster for each row of photos. More of them only take longer. */
const LINES_PER_ROW = 6;
const FEWEST_LINES = 84, MOST_LINES = 240;
/** How far off the number of photos may be, as a part of it, before rows get one more or less. */
const NEAR_ENOUGH = 0.012;
const MOST_TRIES = 12;
/** With so many photos fewer tries are enough, because one more or less in a row hardly shows. */
const MANY = 200, MOST_TRIES_FOR_MANY = 4;
/** Two rows whose photos end nearer to each other than this, in photos, look like a grid beside all the others. */
const LEAST_STAGGER = 0.12;
const STAGGER = 0.25;

/** A figure as a raster. */
interface Raster {
  readonly columns: number;
  readonly lines: number;
  readonly figure: Figure;
  /** For each line, and in it for each column, how many cells above are in the figure. */
  readonly above: Uint16Array;
  readonly area: number;
  /** The line where a row has to end, between a letter and its mark. */
  readonly seam?: number;
}

/** Photos side by side in one row, without a hole between them. Lines and columns of the raster. */
interface Run {
  readonly top: number;
  readonly bottom: number;
  readonly from: number;
  readonly to: number;
  readonly count: number;
}

interface Piece {
  top: number;
  bottom: number;
  from: number;
  to: number;
}

/** One change asks for the same places several times, often only for photos in another order. With many photos, finding them takes as long as a frame or two. */
let last: { readonly key: string; readonly map: DistanceMap | undefined; readonly places: readonly ShapePlace[] } | undefined;

/** Rows of photos in the form, whose outline cuts the ones at the edge. In reading order, one figure after the other. The order of the photos doesn't count. */
export function placesInShape(photos: readonly Photo[], form: ShapeForm, area: Area, gap: number): readonly ShapePlace[] {
  const steps = stepsInShape(photos, form, area, gap);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

/** The same, with a stop after every small part of the work, for somebody who has to let the page go on in between. */
export function* stepsInShape(photos: readonly Photo[], form: ShapeForm, area: Area, gap: number): Generator<undefined, readonly ShapePlace[]> {
  if (photos.length === 0 || !(area.width > 0 && area.height > 0)) return [];
  // Sorted, so that the same photos in another order give exactly the same number.
  const usual = Math.exp(photos.map((photo) => Math.log(cellRatio(photo, 0.6, 1.8))).sort((one, other) => one - other).reduce((sum, each) => sum + each, 0) / photos.length);
  const key = JSON.stringify([photos.length, usual, form.form, form.form === "letters" && (lettersOf(form)), area.x, area.y, area.width, area.height, gap]);
  const map = form.drawn && mapOf(form.drawn);
  if (last?.key === key && last.map === map) return last.places;
  let places = yield* findPlaces(photos.length, usual, form, area, gap);
  for (let i = 0; form.drawn && leastSeen(places) < LEAST_SEEN_DRAWN && i < FINER.length; i++) {
    const others = yield* findPlaces(photos.length, usual, form, area, gap, FINER[i]);
    if (leastSeen(others) > leastSeen(places)) places = others;
  }
  last = { key, map, places };
  return places;
}

const leastSeen = (places: readonly ShapePlace[]) => places.reduce((least, { seen }) => Math.min(least, seen), 1);

/** `usual` is the average shape of the photos, width over height. */
function* findPlaces(count: number, usual: number, form: ShapeForm, area: Area, gap: number, finer = 1): Generator<undefined, ShapePlace[]> {
  const figures = figuresIn(form, area, true);
  const coarse: Raster[] = [];
  for (const figure of figures) coarse.push(yield* rasterOf(figure, FEWEST_LINES));
  const sizes = coarse.map(({ figure, area, lines, columns }) => (area * figure.box.width * figure.box.height) / (lines * columns));
  const rowHeight = Math.sqrt(sizes.reduce((sum, size) => sum + size, 0) / count / usual);
  const searches: Search[] = [];
  for (const raster of coarse) {
    const lines = Math.min(MOST_LINES, Math.round(finer * Math.max(finer > 1 ? FEWEST_LINES : 0, (raster.figure.box.height / rowHeight) * LINES_PER_ROW)));
    searches.push(createSearch(lines > FEWEST_LINES ? yield* rasterOf(raster.figure, lines) : raster, usual));
  }
  // A letter can need more photos than its size gives it: one for each part of each row.
  const fewest = figures.map(() => 1);
  let runs = figures.map((): Run[] => []);
  for (let round = 0; round <= figures.length; round++) {
    const counts = shared(count, sizes, fewest);
    runs = [];
    for (const [i, search] of searches.entries()) runs.push(yield* runsFor(search, counts[i]!));
    const short = runs.findIndex(({ length }, i) => length > counts[i]!);
    if (short < 0) break;
    fewest[short] = runs[short]!.length;
  }
  const places = searches.flatMap((search, i) => (form.drawn ? withoutScraps(search.raster, piecesOf(search, runs[i]!)) : piecesOf(search, runs[i]!)).map((piece) => placeOf(search.raster, piece, gap)));
  if (form.form !== "arrow") return places;
  // The first photo is where the arrow begins, and the last one at its tip.
  const along = pointsUp(area) ? ({ y, height }: ShapePlace) => -y - height / 2 : ({ x, width }: ShapePlace) => x + width / 2;
  return places.sort((one, other) => along(one) - along(other));
}

/** Whole numbers with this sum, as near as they can be to the sizes, but none under its fewest. */
function shared(count: number, sizes: readonly number[], fewest: readonly number[]): number[] {
  const total = sizes.reduce((sum, size) => sum + size, 0);
  const counts = sizes.map((size, i) => Math.max(fewest[i]!, Math.floor((count * size) / total)));
  for (let left = count - counts.reduce((sum, each) => sum + each, 0); left > 0; left--) {
    const neediest = sizes.reduce((best, size, i) => (size / counts[i]! > sizes[best]! / counts[best]! ? i : best), 0);
    counts[neediest]!++;
  }
  for (let over = counts.reduce((sum, each) => sum + each, 0) - count; over > 0; over--) {
    const spare = sizes.reduce((best, size, i) => (counts[i]! > fewest[i]! && (best < 0 || size / counts[i]! < sizes[best]! / counts[best]!) ? i : best), -1);
    if (spare < 0) break;
    counts[spare]!--;
  }
  return counts;
}

function* rasterOf(figure: Figure, lines: number): Generator<undefined, Raster> {
  const { box } = figure, figures = [figure];
  const columns = Math.max(1, Math.round((box.width / box.height) * lines));
  const above = new Uint16Array(columns * (lines + 1));
  let area = 0;
  for (let line = 0; line < lines; line++) {
    const y = box.y + ((line + 0.5) * box.height) / lines;
    for (let column = 0; column < columns; column++) {
      const isIn = outsideFigures(figures, box.x + ((column + 0.5) * box.width) / columns, y) <= 0 ? 1 : 0;
      area += isIn;
      above[(line + 1) * columns + column] = above[line * columns + column]! + isIn;
    }
    yield;
  }
  return { columns, lines, figure, above, area, ...(figure.seam !== undefined && { seam: Math.round(((figure.seam - box.y) * lines) / box.height) }) };
}

interface Search {
  readonly raster: Raster;
  /** The rows that cost least for photos that show this many cells. `perRun` counts against many of them. */
  rowsFor(size: number, perRun?: number): Generator<undefined, { readonly runs: readonly Run[]; readonly cost: number }>;
  /** What a run costs with this many photos. Fills `ends` when given. */
  costOf(run: Omit<Run, "count">, count: number, size: number, shift?: number, ends?: number[]): number;
}

function createSearch(raster: Raster, usual: number): Search {
  const { columns, lines, above, seam } = raster;
  /** Cells of a run up to each column. */
  const sums = new Float64Array(columns + 1);

  function costOf({ top, bottom, from, to }: Omit<Run, "count">, count: number, size: number, shift = 0, ends?: number[], isSummed = false): number {
    const upper = top * columns, lower = bottom * columns;
    if (!isSummed) {
      sums[from] = 0;
      for (let column = from; column < to; column++) sums[column + 1] = sums[column]! + above[lower + column]! - above[upper + column]!;
    }
    const total = sums[to]!;
    let cost = 0, start = from, column = from;
    for (let i = 1; i <= count; i++) {
      const wanted = i === count ? total : (total * (i + shift)) / count;
      let thickest = 0, thinnest = Infinity, hollow = 0;
      const first = column;
      while (column < to - 1 && sums[column + 1]! < wanted) column++;
      // Every photo is looked at on a few columns only.
      const step = Math.max(1, (column - first) >> 3);
      for (let at = first; at <= column; at += step) {
        const here = above[lower + at]! - above[upper + at]!;
        if (here > thickest) {
          if (thinnest < Infinity) hollow = Math.max(hollow, thickest - thinnest);
          thickest = here;
          thinnest = here;
        } else if (here < thinnest) thinnest = here;
        else hollow = Math.max(hollow, here - thinnest);
      }
      const here = sums[column + 1]! - sums[column]!;
      const end = i === count ? to : column + (here > 0 ? Math.min(1, (wanted - sums[column]!) / here) : 0);
      const width = Math.max(0.01, end - start), height = Math.max(1, thickest);
      const shown = total / count;
      const seen = Math.min(1, shown / (width * height));
      const off = Math.log(width / height / usual), long = Math.abs(Math.log(width / height)) - LONG;
      cost += off * off * (off < 0 ? 1.4 : 1) + 0.6 * Math.log(shown / size) ** 2 + (1 - seen) ** 2;
      if (seen < LEAST_SEEN) cost += 6;
      if (long > 0) cost += 1.5 + long * 6;
      if (hollow > thickest * 0.6) cost += 3;
      start = end;
      ends?.push(end);
    }
    return cost;
  }

  /** The runs between two lines, with the better of two counts each. Adds them to `found` when given. */
  function bandCost(top: number, bottom: number, size: number, perRun: number, found?: Run[]): number {
    const upper = top * columns, lower = bottom * columns;
    let cost = 0, from = -1;
    for (let column = 0; column <= columns; column++) {
      const here = column < columns ? above[lower + column]! - above[upper + column]! : 0;
      if (here >= 1) {
        if (from < 0) {
          from = column;
          sums[column] = 0;
        }
        sums[column + 1] = sums[column]! + here;
        continue;
      }
      if (from < 0) continue;
      const span = { top, bottom, from, to: column };
      const likely = sums[column]! / size;
      let count = Math.max(1, Math.floor(likely));
      let least = costOf(span, count, size, 0, undefined, true);
      if (likely > count) {
        const more = costOf(span, count + 1, size, 0, undefined, true);
        if (more < least) {
          least = more;
          count++;
        }
      }
      cost += least + perRun;
      found?.push({ ...span, count });
      from = -1;
    }
    return cost;
  }

  return {
    raster,
    costOf: (run, count, size, shift, ends) => costOf(run, count, size, shift, ends),
    *rowsFor(size, perRun = 0) {
      const height = Math.sqrt(size / usual);
      const [lowest, highest] = [Math.max(2, Math.floor(height * 0.62)), Math.max(3, Math.ceil(height * 1.6))];
      const costs = new Float64Array(lines + 1).fill(Infinity);
      const starts = new Int32Array(lines + 1);
      costs[0] = 0;
      for (let bottom = seam === undefined ? Math.min(lowest, lines) : 1; bottom <= lines; bottom++) {
        yield;
        // A mark can be lower than a row is elsewhere.
        const last = seam !== undefined && (bottom === seam || bottom === lines) ? bottom - 1 : Math.max(0, bottom - lowest);
        for (let top = Math.max(0, bottom - highest); top <= last; top++) {
          if (seam !== undefined && ((top < seam && bottom > seam) || (bottom - top < lowest && !(top === 0 && bottom === seam) && !(top === seam && bottom === lines)))) continue;
          if (costs[top]! >= costs[bottom]!) continue;
          const cost = costs[top]! + bandCost(top, bottom, size, perRun);
          if (cost < costs[bottom]!) {
            costs[bottom] = cost;
            starts[bottom] = top;
          }
        }
      }
      const bands: Run[][] = [];
      for (let bottom = lines; bottom > 0; bottom = starts[bottom]!) {
        const band: Run[] = [];
        bandCost(starts[bottom]!, bottom, size, perRun, band);
        bands.unshift(band);
      }
      return { runs: bands.flat(), cost: costs[lines]! };
    },
  };
}

const LONG = Math.log(LONGEST);

/** The rows for this many photos: the best ones for some size of photo, and then one more or less where it costs least. */
function* runsFor({ raster, rowsFor, costOf }: Search, count: number): Generator<undefined, Run[]> {
  const share = raster.area / count;
  let best: { readonly runs: readonly Run[]; readonly off: number; readonly cost: number } | undefined;
  let [small, large] = [0.4, 4];
  let times = 1;
  for (let i = 0; i < (count > MANY ? MOST_TRIES_FOR_MANY : MOST_TRIES); i++) {
    const { runs, cost } = yield* rowsFor(share * times);
    const found = runs.reduce((sum, run) => sum + run.count, 0);
    // Too many runs can't be mended by fewer photos in them.
    const off = runs.length > count ? Infinity : Math.abs(found - count);
    if (!best || off < best.off || (off === best.off && cost < best.cost)) best = { runs, off, cost };
    if (off <= count * NEAR_ENOUGH) break;
    if (found > count) small = times;
    else large = times;
    // First as if the number followed the size, then by halves.
    const next = i < 3 ? (times * found) / count : 0;
    times = next > small && next < large ? next : Math.sqrt(small * large);
    if (large / small < 1.004) break;
  }
  // Each run needs a photo. With few photos, rows that are too high or cut a lot are better than none for somebody.
  for (let perRun = 0.5; best!.runs.length > count && perRun < 100; perRun *= 2) best = { ...(yield* rowsFor(share, perRun)), off: Infinity };
  const runs = [...best!.runs];
  const more = (run: Run, step: number) => (run.count + step < 1 ? Infinity : costOf(run, run.count + step, share) - costOf(run, run.count, share));
  const left = count - runs.reduce((sum, run) => sum + run.count, 0);
  const step = Math.sign(left);
  const costs = left === 0 ? [] : runs.map((run) => more(run, step));
  for (let i = 0; i < Math.abs(left); i++) {
    const at = costs.reduce((least, cost, i) => (cost < costs[least]! ? i : least), 0);
    if (costs[at] === Infinity) break;
    runs[at] = { ...runs[at]!, count: runs[at]!.count + step };
    costs[at] = more(runs[at], step);
  }
  return runs;
}

/** A photo can have the end of one stroke and the first bit of the next one below it. That bit goes to the photo that has the rest. */
function withoutScraps(raster: Raster, pieces: Piece[]): Piece[] {
  const { columns, above } = raster;
  const cells = (from: number, to: number, top: number, bottom: number) => {
    let sum = 0;
    for (let column = Math.max(0, Math.floor(from + 0.01)); column < Math.min(columns, Math.ceil(to - 0.01)); column++) sum += above[bottom * columns + column]! - above[top * columns + column]!;
    return sum;
  };
  const seen = (piece: Piece) => seenOf(raster, piece).seen;
  const tightened = (piece: Piece): Piece => {
    let { from, to } = piece;
    while (to - from > 2 && cells(from, from + 1, piece.top, piece.bottom) === 0) from++;
    while (to - from > 2 && cells(to - 1, to, piece.top, piece.bottom) === 0) to--;
    return { ...piece, from, to };
  };
  for (const piece of pieces) {
    let best = seen(piece);
    if (best >= LEAST_SEEN_DRAWN) continue;
    let change: (() => void) | undefined;
    for (const other of pieces) for (const side of ["top", "bottom"] as const) {
      if (other[side === "top" ? "bottom" : "top"] !== piece[side] || other.from >= piece.to || other.to <= piece.from) continue;
      for (let lines = 1; lines < piece.bottom - piece.top; lines++) {
        const edge = side === "top" ? piece.top + lines : piece.bottom - lines;
        const [top, bottom] = side === "top" ? [piece.top, edge] : [edge, piece.bottom];
        const scrap = cells(piece.from, piece.to, top, bottom);
        // All of it is beside the other photo, and nothing of a third one.
        if (scrap !== cells(Math.max(piece.from, other.from), Math.min(piece.to, other.to), top, bottom) || scrap !== cells(other.from, other.to, top, bottom)) break;
        const [smaller, larger] = [tightened({ ...piece, [side]: edge }), { ...other, [side === "top" ? "bottom" : "top"]: edge }];
        const least = Math.min(seen(smaller), seen(larger));
        if (least <= best) continue;
        best = least;
        change = () => void [Object.assign(piece, smaller), Object.assign(other, larger)];
      }
    }
    change?.();
  }
  return pieces;
}

/** Each photo's piece of the raster. */
function piecesOf({ raster, costOf }: Search, runs: readonly Run[]): Piece[] {
  const rows = runs.map((run) => ({ run, pieces: [] as Piece[] }));
  const nextTo = ({ run }: (typeof rows)[number], side: "top" | "bottom") =>
    rows.filter(({ run: other }) => run[side] !== raster.seam && (side === "top" ? other.bottom === run.top : other.top === run.bottom) && other.from < run.to && other.to > run.from);
  for (const row of rows) {
    const { run } = row;
    const above = nextTo(row, "top").flatMap(({ pieces }) => pieces.slice(0, -1).map(({ to }) => to));
    const width = (run.to - run.from) / run.count;
    let widest = -1;
    for (const shift of run.count > 1 ? [0, STAGGER, -STAGGER] : [0]) {
      const ends: number[] = [];
      costOf(run, run.count, 1, shift, ends);
      const apart = ends.slice(0, -1).reduce((least, end) => above.reduce((least, other) => Math.min(least, Math.abs(end - other) / width), least), 1);
      if (apart <= widest) continue;
      widest = apart;
      row.pieces = ends.map((to, i) => ({ top: run.top, bottom: run.bottom, from: i > 0 ? ends[i - 1]! : run.from, to }));
      if (apart >= LEAST_STAGGER) break;
    }
  }
  for (const row of rows) for (const end of ["from", "to"] as const) shorten(raster, row, end, nextTo(row, "bottom").concat(nextTo(row, "top")));
  return rows.flatMap(({ pieces }) => pieces);
}

/**
 * Where the outline is nearly level, the last photo of a row would be a long thin wedge. The thin part of it goes to the
 * photos in the next row, up to where one of them ends.
 */
function shorten(raster: Raster, { run, pieces }: { readonly run: Run; readonly pieces: Piece[] }, end: "from" | "to", neighbours: readonly { readonly run: Run; readonly pieces: readonly Piece[] }[]): void {
  const last = pieces[end === "from" ? 0 : pieces.length - 1]!;
  const inner = end === "from" ? last.to : last.from;
  const isFine = (piece: Piece) => {
    const { width, height, seen } = seenOf(raster, piece);
    return Math.max(width / height, height / width) <= LONGEST && seen >= LEAST_SEEN;
  };
  if (isFine(last)) return;
  const outer = last[end];
  for (const { run: other, pieces: others } of neighbours) {
    if (end === "from" ? other.from > outer + 1 : other.to < outer - 1) continue;
    const inOrder = end === "from" ? others : [...others].reverse();
    for (const [i, { [end === "from" ? "to" : "from"]: edge }] of inOrder.entries()) {
      if (end === "from" ? edge <= outer : edge >= outer) continue;
      if (Math.abs(inner - edge) < 1 || (end === "from" ? edge > inner : edge < inner)) break;
      const taking = inOrder.slice(0, i + 1).filter((piece) => (end === "from" ? piece.to > outer : piece.from < outer));
      if (taking.some(({ top, bottom }) => top !== other.top || bottom !== other.bottom)) break;
      const rest = { ...last, [end]: edge };
      if (!isFine(rest)) continue;
      const grown = taking.map((piece) => ({ ...piece, ...(other.top === run.bottom ? { top: run.top } : { bottom: run.bottom }) }));
      if (!grown.every(isFine)) break;
      last[end] = edge;
      taking.forEach((piece, i) => Object.assign(piece, grown[i]));
      return;
    }
  }
}

/** What the outline leaves of a piece: the box around it, in lines and columns, and how much of that box. */
function seenOf({ columns, lines, above, figure: { box } }: Raster, piece: Piece): { top: number; bottom: number; width: number; height: number; seen: number } {
  const [first, last] = [Math.max(0, Math.floor(piece.from + 0.01)), Math.min(columns, Math.ceil(piece.to - 0.01))];
  let [top, bottom, cells] = [piece.bottom, piece.top, 0];
  for (let line = piece.top; line < piece.bottom; line++) {
    let inLine = 0;
    for (let column = first; column < last; column++) if (above[(line + 1) * columns + column]! > above[line * columns + column]!) inLine++;
    if (inLine === 0) continue;
    cells += inLine;
    top = Math.min(top, line);
    bottom = line + 1;
  }
  const width = ((piece.to - piece.from) * box.width) / columns, height = (Math.max(1, bottom - top) * box.height) / lines;
  return { top, bottom, width, height, seen: Math.min(1, cells / Math.max(1, (last - first) * (bottom - top))) };
}

/** The gap is taken from the sides where another photo is, but never more than a quarter of the photo. */
function placeOf(raster: Raster, piece: Piece, gap: number): ShapePlace {
  const { figure: { box }, columns, lines, above } = raster;
  const { top, bottom, seen } = seenOf(raster, piece);
  const isIn = (line: number, column: number) => line >= 0 && line < lines && column >= 0 && column < columns && above[(line + 1) * columns + column]! > above[line * columns + column]!;
  const [first, last] = [Math.floor(piece.from + 0.01), Math.ceil(piece.to - 0.01)];
  const isBeside = (line: number) => Array.from({ length: last - first }, (_, i) => first + i).some((column) => isIn(line, column));
  const isNextTo = (column: number) => Array.from({ length: bottom - top }, (_, i) => top + i).some((line) => isIn(line, column));
  const [across, down] = [box.width / columns, box.height / lines];
  const [fullWidth, fullHeight] = [(piece.to - piece.from) * across, (bottom - top) * down];
  const most = Math.min(gap / 2, fullHeight / 8, fullWidth / 8);
  // A wide gap doesn't make a long photo a strip.
  const [halfX, halfY] = [Math.min(most, Math.max(0, fullWidth - fullHeight / 3) / 2), Math.min(most, Math.max(0, fullHeight - fullWidth / 3) / 2)];
  const x = box.x + piece.from * across + (isNextTo(first - 1) ? halfX : 0);
  const y = box.y + top * down + (isBeside(top - 1) ? halfY : 0);
  return {
    x, y, seen,
    width: box.x + piece.to * across - (isNextTo(last) ? halfX : 0) - x,
    height: box.y + bottom * down - (isBeside(bottom) ? halfY : 0) - y,
  };
}

/** Every photo once: those that are named, as far as there are such photos, and then the others. */
export function usableOrder(order: readonly number[] | undefined, count: number): number[] {
  const named = new Set((order ?? []).filter((photo) => Number.isInteger(photo) && photo >= 0 && photo < count));
  for (let photo = 0; photo < count; photo++) named.add(photo);
  return [...named];
}

/** The places of a shape, from left to right and from top to bottom. The same ones for these photos in any order. */
export function shapePlaces(photos: readonly Photo[], collage: Collage): readonly ShapePlace[] {
  return collage.layout.kind === "shape" ? placesInShape(photos, collage.layout, areaForPhotos(collage), collage.gap) : [];
}

/** The order for a layout in which people aren't cut, as far as that is possible. It begins with the layout's own, and photos in `staying` keep their place in that. */
export function orderInShape(photos: readonly Photo[], collage: Collage, staying?: ReadonlySet<number>, places = shapePlaces(photos, collage), farthest = Infinity): readonly number[] {
  if (collage.layout.kind !== "shape") return photos.map((_, i) => i);
  return placesForPeople(photos, places, collage.layout.order, staying, farthest);
}

/** People fit well in a place with at least this much of it in sight. Less counts for one that is narrower than `NARROW`. */
const WHOLE = 0.97, NARROW = 0.7;

/**
 * Which photo goes to which place, so that people aren't cut by the outline: photos with faces that would be, trade places
 * with the nearest one without, whose place is whole. When there is none left, with the one whose place shows most.
 * It begins with `start`, and photos in `staying` keep their place in it. Nobody moves by more than `farthest` places.
 */
export function placesForPeople(photos: readonly Photo[], places: readonly ShapePlace[], start?: readonly number[], staying?: ReadonlySet<number>, farthest = Infinity): number[] {
  const order = usableOrder(start, photos.length);
  const fits = places.map(({ seen, width, height }) => Math.min(WHOLE, seen * Math.min(1, width / height / NARROW)));
  const hasPeople = (at: number) => (photos[order[at]!]!.crop?.faces?.length ?? 0) > 0;
  const movable = photos.map((_, at) => at).filter((at) => at < places.length && !staying?.has(order[at]!));
  const free = new Set(movable.filter((at) => !hasPeople(at)));
  const cut = movable.filter((at) => fits[at]! < WHOLE && hasPeople(at)).sort((one, other) => fits[one]! - fits[other]!);
  for (const at of cut) {
    const [from, own] = [places[at]!, fits[at]!];
    let nearest = -1, least = Infinity, most = Math.min(WHOLE, own + 0.05);
    for (const other of free) {
      if (fits[other]! < most || Math.abs(other - at) > farthest) continue;
      const to = places[other]!;
      const distance = Math.hypot(to.x + to.width / 2 - from.x - from.width / 2, to.y + to.height / 2 - from.y - from.height / 2);
      if (fits[other]! === most && distance >= least) continue;
      nearest = other;
      least = distance;
      most = fits[other]!;
    }
    if (nearest < 0) continue;
    free.delete(nearest);
    free.add(at);
    [order[at], order[nearest]] = [order[nearest]!, order[at]!];
  }
  return order;
}
