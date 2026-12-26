import type { Photo } from "./collage.ts";
import type { Area } from "./photomosaic.ts";
import { figuresIn } from "./shape-outline.ts";
import type { Figure, ShapeForm } from "./shape-outline.ts";
import { cellRatio } from "./slices.ts";

/** "cut": the outline cuts the photos at the edge. "whole": every photo is whole, and the edge has steps. */
export type ShapeWay = "cut" | "whole";

export interface ShapePlace extends Area {
  /** What part of it the outline leaves. */
  readonly seen: number;
}

/** Less than this of a photo, and nobody can tell what it is. */
const LEAST_SEEN = 0.36;
/** Lines of the raster for each row of photos. More of them only take longer. */
const LINES_PER_ROW = 7;
const FEWEST_LINES = 84, MOST_LINES = 280;

/** A figure as a raster. */
interface Raster {
  readonly columns: number;
  readonly lines: number;
  readonly cell: number;
  readonly figure: Figure;
  /** For each column, how many cells above a line are in the figure. */
  readonly above: Uint16Array;
  /** How many of them in all. */
  readonly area: number;
}

/** Photos side by side in one row, without a hole between them. */
interface Run {
  readonly top: number;
  readonly bottom: number;
  readonly from: number;
  /** Cells of the figure up to each column of it. */
  readonly sums: readonly number[];
  readonly count: number;
}

interface Band {
  readonly runs: readonly Run[];
  readonly cost: number;
}

export function placesInShape(photos: readonly Photo[], form: ShapeForm, area: Area, gap: number, way: ShapeWay): ShapePlace[] {
  const usual = Math.exp(photos.reduce((sum, photo) => sum + Math.log(cellRatio(photo, 0.6, 1.8)), 0) / photos.length);
  const figures = figuresIn(form, area);
  const rough = figures.map((figure) => rasterOf(figure, FEWEST_LINES));
  const sizes = rough.map(({ area, cell }) => area * cell * cell);
  const total = sizes.reduce((sum, size) => sum + size, 0);
  const counts = shared(photos.length, sizes);
  return figures.flatMap((figure, i) => {
    const rowHeight = Math.sqrt(total / photos.length / usual);
    const raster = rasterOf(figure, Math.min(MOST_LINES, Math.max(FEWEST_LINES, Math.round((figure.box.height / rowHeight) * LINES_PER_ROW))));
    return runsFor(raster, counts[i]!, usual, way).flatMap((run) => placesOf(raster, run, gap, way));
  });
}

/** Whole numbers with this sum, as near as they can be to the sizes. */
function shared(count: number, sizes: readonly number[]): number[] {
  const total = sizes.reduce((sum, size) => sum + size, 0);
  const counts = sizes.map((size) => Math.max(1, Math.floor((count * size) / total)));
  for (let left = count - counts.reduce((sum, each) => sum + each, 0); left > 0; left--) {
    const neediest = sizes.reduce((best, size, i) => (size / counts[i]! > sizes[best]! / counts[best]! ? i : best), 0);
    counts[neediest]!++;
  }
  return counts;
}

function rasterOf(figure: Figure, lines: number): Raster {
  const cell = figure.box.height / lines;
  const columns = Math.max(1, Math.round(figure.box.width / cell));
  const above = new Uint16Array(columns * (lines + 1));
  let area = 0;
  for (let column = 0; column < columns; column++) {
    const x = figure.box.x + ((column + 0.5) * figure.box.width) / columns;
    for (let line = 0; line < lines; line++) {
      const isIn = figure.isIn(x, figure.box.y + (line + 0.5) * cell) ? 1 : 0;
      area += isIn;
      above[column * (lines + 1) + line + 1] = above[column * (lines + 1) + line]! + isIn;
    }
  }
  return { columns, lines, cell, figure, above, area };
}

/** The rows for this many photos: the best ones for some size of photo, and then one more or less where it costs least. */
function runsFor(raster: Raster, count: number, usual: number, way: ShapeWay): Run[] {
  let best: { readonly runs: readonly Run[]; readonly off: number; readonly cost: number } | undefined;
  let [small, large] = [0.55, 1.8];
  for (let i = 0; i < 9; i++) {
    const times = i === 0 ? 1 : Math.sqrt(small * large);
    const { runs, cost } = rowsFor(raster, (raster.area / count) * times, usual, way);
    const found = runs.reduce((sum, run) => sum + run.count, 0);
    const off = Math.abs(found - count);
    if (!best || off < best.off || (off === best.off && cost < best.cost)) best = { runs, off, cost };
    if (off === 0) break;
    if (found > count) small = times;
    else large = times;
  }
  const runs = [...best!.runs];
  const size = raster.area / count;
  for (let left = count - runs.reduce((sum, run) => sum + run.count, 0); left !== 0; left -= Math.sign(left)) {
    const step = Math.sign(left);
    let [at, least] = [-1, Infinity];
    for (const [i, run] of runs.entries()) {
      if (run.count + step < 1) continue;
      const more = costOf({ ...run, count: run.count + step }, size, usual, way) - costOf(run, size, usual, way);
      if (more < least) [at, least] = [i, more];
    }
    if (at < 0) break; // Fewer photos than the figure needs.
    runs[at] = { ...runs[at]!, count: runs[at]!.count + step };
  }
  return runs;
}

/** The rows that cost least, from the top. Each height is tried at each line. */
function rowsFor(raster: Raster, size: number, usual: number, way: ShapeWay): Band {
  const { lines } = raster;
  const height = Math.sqrt(size / usual);
  const [lowest, highest] = [Math.max(2, Math.floor(height * 0.6)), Math.max(3, Math.ceil(height * 1.7))];
  const costs = new Float64Array(lines + 1).fill(Infinity);
  const starts = new Int32Array(lines + 1);
  const bands: (Band | undefined)[] = [];
  costs[0] = 0;
  for (let bottom = Math.min(lowest, lines); bottom <= lines; bottom++)
    for (let top = Math.max(0, bottom - highest); top <= Math.max(0, bottom - lowest); top++) {
      if (costs[top] === Infinity) continue;
      const band = bandOf(raster, top, bottom, size, usual, way);
      if (costs[top]! + band.cost < costs[bottom]!) [costs[bottom], starts[bottom], bands[bottom]] = [costs[top]! + band.cost, top, band];
    }
  const runs: Run[] = [];
  for (let bottom = lines; bottom > 0; bottom = starts[bottom]!) runs.unshift(...bands[bottom]!.runs);
  return { runs, cost: costs[lines]! };
}

function bandOf({ columns, lines, above }: Raster, top: number, bottom: number, size: number, usual: number, way: ShapeWay): Band {
  const runs: Run[] = [];
  let cost = 0;
  const least = way === "cut" ? 1 : Math.ceil((bottom - top) * 0.5);
  let sums: number[] | undefined;
  let [from, missed] = [0, 0];
  for (let column = 0; column <= columns; column++) {
    const start = column * (lines + 1);
    const here = column < columns ? above[start + bottom]! - above[start + top]! : 0;
    if (here >= least) {
      if (!sums) [sums, from] = [[0], column];
      sums.push(sums.at(-1)! + here);
      missed += way === "whole" ? bottom - top - here : 0;
      continue;
    }
    missed += here;
    if (!sums) continue;
    const likely = sums.at(-1)! / size;
    let run: Run | undefined;
    let runCost = Infinity;
    for (const count of new Set([Math.max(1, Math.floor(likely)), Math.max(1, Math.ceil(likely))])) {
      const each = { top, bottom, from, sums, count };
      const itsCost = costOf(each, size, usual, way);
      if (itsCost < runCost) [run, runCost] = [each, itsCost];
    }
    runs.push(run!);
    cost += runCost;
    sums = undefined;
  }
  return { runs, cost: cost + (missed / size) * 1.2 };
}

/** Where each photo of a run ends, in columns. In "cut" they show about the same area, so the ones at the edge are wider. */
function endsOf({ sums, count }: Run, way: ShapeWay): number[] {
  const last = sums.length - 1;
  if (way === "whole") return Array.from({ length: count }, (_, i) => ((i + 1) * last) / count);
  const ends: number[] = [];
  let column = 0;
  for (let i = 1; i < count; i++) {
    const wanted = (sums[last]! * i) / count;
    while (column < last && sums[column + 1]! < wanted) column++;
    const here = sums[column + 1]! - sums[column]!;
    ends.push(column + (here > 0 ? (wanted - sums[column]!) / here : 0));
  }
  return [...ends, last];
}

function costOf(run: Run, size: number, usual: number, way: ShapeWay): number {
  const height = run.bottom - run.top;
  let [cost, before] = [0, 0];
  for (const end of endsOf(run, way)) {
    const width = Math.max(0.01, end - before);
    const shown = way === "whole" ? width * height : run.sums.at(-1)! / run.count;
    const seen = Math.min(1, shown / (width * height));
    const off = Math.log(width / height / usual);
    cost += off * off * (off < 0 ? 1.4 : 1) + 0.6 * Math.log(shown / size) ** 2 + (1 - seen) ** 2 + (seen < LEAST_SEEN ? 6 : 0);
    before = end;
  }
  return cost;
}

/** The gap is taken from the sides where another photo is. What is left goes around the part that can be seen. */
function placesOf(raster: Raster, run: Run, gap: number, way: ShapeWay): ShapePlace[] {
  const { figure: { box }, columns, lines, cell, above } = raster;
  const across = box.width / columns;
  const half = Math.min(gap / 2, ((run.bottom - run.top) * cell) / 4);
  let before = 0;
  const ends = endsOf(run, way);
  return ends.map((end, i) => {
    const [first, last] = [Math.floor(run.from + before), Math.min(columns, Math.ceil(run.from + end))];
    let [top, bottom, cells] = [run.bottom, run.top, 0];
    for (let column = first; column < last; column++) for (let line = run.top; line < run.bottom; line++) {
      const at = column * (lines + 1) + line;
      if (above[at + 1]! === above[at]!) continue;
      cells++;
      top = Math.min(top, line);
      bottom = Math.max(bottom, line + 1);
    }
    if (way === "whole") [top, bottom] = [run.top, run.bottom];
    const left = box.x + (run.from + before) * across + (i > 0 ? half : 0);
    const right = box.x + (run.from + end) * across - (i < ends.length - 1 ? half : 0);
    before = end;
    const [y, below] = [box.y + top * cell + (top > 0 ? half : 0), box.y + bottom * cell - (bottom < lines ? half : 0)];
    const width = Math.max(1, right - left), height = Math.max(1, below - y);
    return { x: left, y, width, height, seen: way === "whole" ? 1 : Math.min(1, (cells * cell * across) / ((right - left) * (below - y))) };
  });
}
