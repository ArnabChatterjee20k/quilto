import type { Collage, Photo } from "./collage.ts";
import type { Area } from "./photomosaic.ts";
import { areaForPhotos } from "./place-photos.ts";
import { figuresIn, isInFigures, lettersOf, outsideFigures, pointsUp } from "./shape-outline.ts";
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
/** In letters from a font, a photo that would show less than this has the rows found again, as if the photos were that much wider. That moves the rows, and with them what falls into one photo. */
const LEAST_SEEN_DRAWN = 1 / 3, AS_IF_WIDER = [1.15, 0.87, 1.3, 0.77];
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
/** With fewer photos for each letter, all of them are needed to read the letters. Then a mark shows a part of the photo beside it, and has none of its own. */
const ENOUGH_FOR_MARKS = 5;
const ACCENTED = /[^A-Z0-9&♥]/;
/** In neat letters, the widest gap as a part of a thin stroke, and as a part of the whole area the narrowest one that can be seen. */
const GAP_IN_STROKE = 1 / 8, LEAST_GAP = 1 / 360;
/** How many of a letter's cells are in strokes thinner than the one that counts. */
const THIN = 0.15;
function* widestGap(coarse: readonly Raster[], area: Area): Generator<undefined, number> {
  return Math.max(Math.max(area.width, area.height) * LEAST_GAP, (yield* thinStroke(coarse)) * GAP_IN_STROKE);
}

/** A slider asks for it several times in one frame. */
let lastWidest: { readonly key: string; readonly map: DistanceMap | undefined; readonly gap: number } | undefined;

/** Where the gaps between photos stop getting wider in this shape, if they do. */
export const widestGapIn = (form: ShapeForm, area: Area): number | undefined => inOneGo(widestGapInSteps(form, area));

/** The same, with a stop after every small part of the work. Whoever asks for it after that has it at once. */
export function* widestGapInSteps(form: ShapeForm, area: Area): Generator<undefined, number | undefined> {
  if (form.form !== "letters" || !form.isNeat || !(area.width > 0 && area.height > 0)) return undefined;
  if (form.rowsFor) {
    // A slider moves on with every frame, so the strokes only get thinner or thicker with the space, and aren't measured each time.
    const { rowsFor, ...rest } = form, there = yield* widestGapInSteps(rest, rowsFor);
    return there && there * Math.min(area.width / rowsFor.width, area.height / rowsFor.height);
  }
  const key = JSON.stringify([lettersOf(form), form.isTall, area]), map = form.drawn && mapOf(form.drawn);
  if (lastWidest?.key !== key || lastWidest.map !== map) {
    const coarse: Raster[] = [];
    for (const figure of figuresIn(form, area, true)) coarse.push(yield* rasterOf(figure, FEWEST_LINES));
    lastWidest = { key, map, gap: yield* widestGap(coarse, area) };
  }
  return lastWidest.gap;
}

/** A row's edge this near to the edge of a stroke along it, in rows, leaves a strip of the stroke in the wrong row, or cuts what hangs on the stroke. */
const NEAR_STROKE = 0.4, STRIP_COSTS = 2.5, CUT_COSTS = 0.6;

/** A figure as a raster. */
interface Raster {
  readonly columns: number;
  readonly lines: number;
  readonly figure: Figure;
  /** For each line, and in it for each column, how many cells above are in the figure. */
  readonly above: Uint16Array;
  readonly area: number;
  /** The line between a letter and its mark. */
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

/** One change asks for the same places several times, often only for photos in another order, and the previews ask for theirs in between. With many photos, finding them takes as long as a frame or two. */
const remembered: { readonly key: string; readonly map: DistanceMap | undefined; readonly places: readonly ShapePlace[] }[] = [];
const MOST_REMEMBERED = 4;

/** Rows of photos in the form, whose outline cuts the ones at the edge. In reading order, one figure after the other. The order of the photos doesn't count. */
export function placesInShape(photos: readonly Photo[], form: ShapeForm, area: Area, gap: number): readonly ShapePlace[] {
  return inOneGo(stepsInShape(photos, form, area, gap));
}

/** The same, with a stop after every small part of the work, for somebody who has to let the page go on in between. */
export function* stepsInShape(photos: readonly Photo[], form: ShapeForm, area: Area, gap: number): Generator<undefined, readonly ShapePlace[]> {
  if (photos.length === 0 || !(area.width > 0 && area.height > 0)) return [];
  // Sorted, so that the same photos in another order give exactly the same number.
  const usual = Math.exp(photos.map((photo) => Math.log(cellRatio(photo, 0.6, 1.8))).sort((one, other) => one - other).reduce((sum, each) => sum + each, 0) / photos.length);
  const key = JSON.stringify([photos.length, usual, form.form, form.form === "letters" && lettersOf(form), area.x, area.y, area.width, area.height, gap, form.isTall, form.isNeat, form.rowsFor]);
  const map = form.drawn && mapOf(form.drawn);
  const known = remembered.find((one) => one.key === key && one.map === map);
  if (known) {
    remembered.unshift(...remembered.splice(remembered.indexOf(known), 1));
    return known.places;
  }
  let places = yield* findPlaces(photos.length, usual, form, area, gap);
  for (let i = 0; form.drawn && leastSeen(places) < LEAST_SEEN_DRAWN && i < AS_IF_WIDER.length; i++) {
    const others = yield* findPlaces(photos.length, usual * AS_IF_WIDER[i]!, form, area, gap);
    if (leastSeen(others) > leastSeen(places)) places = others;
  }
  remembered.unshift({ key, map, places });
  remembered.length = Math.min(remembered.length, MOST_REMEMBERED);
  return places;
}

const leastSeen = (places: readonly ShapePlace[]) => places.reduce((least, { seen }) => Math.min(least, seen), 1);

/** The figures with the piece of each photo, and the widest gap that a neat form may have. */
interface Cut {
  readonly figures: readonly { readonly raster: Raster; readonly pieces: readonly Piece[] }[];
  readonly widest: number;
}

/** The gap has no say in how the figures are cut, so a slider for it needs only what was found before. Nor has the space, once the rows are kept. Otherwise only for many photos, which take long: the previews have few, and would push the others out. */
const cuts: { readonly key: string; readonly map: DistanceMap | undefined; readonly cut: Cut }[] = [];
/** They are larger than the places. */
const MOST_CUTS = 2;

/** `usual` is the average shape of the photos, width over height. */
function* findPlaces(count: number, usual: number, form: ShapeForm, area: Area, gap: number): Generator<undefined, ShapePlace[]> {
  const isNeat = form.form === "letters" && form.isNeat === true;
  const cut = yield* cutOnce(count, usual, form, form.rowsFor ?? area, isNeat);
  if (!form.rowsFor) return inArrowOrder(yield* placesIn(cut, gap, isNeat), form, area);
  const figures = figuresIn(form, area, true);
  if (figures.length !== cut.figures.length || !figures.every(({ box }, i) => isNearlyAsWide(box, cut.figures[i]!.raster.figure.box))) return yield* findPlaces(count, usual, { ...form, rowsFor: undefined }, area, gap);
  const stretched = cut.figures.map(({ raster, pieces }, i) => ({ raster: { ...raster, figure: figures[i]! }, pieces }));
  return inArrowOrder(yield* placesIn({ figures: stretched, widest: (yield* widestGapInSteps(form, area)) ?? cut.widest }, gap, isNeat), form, area);
}

/** In a figure that is stretched by more than this to one side, photos would look too long for its rows. */
const MOST_STRETCHED = 1.5;
const isNearlyAsWide = (one: Area, other: Area) => Math.abs(Math.log((one.width / one.height) * (other.height / other.width))) <= Math.log(MOST_STRETCHED);

function* cutOnce(count: number, usual: number, form: ShapeForm, area: Area, isNeat: boolean): Generator<undefined, Cut> {
  const key = JSON.stringify([count, usual, form.form, form.form === "letters" && lettersOf(form), form.isTall ?? false, isNeat, area.x, area.y, area.width, area.height]);
  const map = form.drawn && mapOf(form.drawn);
  const known = cuts.find((one) => one.key === key && one.map === map);
  if (known) cuts.unshift(...cuts.splice(cuts.indexOf(known), 1));
  let cut = known?.cut;
  if (!cut) {
    cut = yield* cutFor(count, usual, form, area, isNeat);
    if (count > MANY || form.rowsFor) cuts.unshift({ key, map, cut });
    cuts.length = Math.min(cuts.length, MOST_CUTS);
  }
  return cut;
}


function inArrowOrder(places: ShapePlace[], form: ShapeForm, area: Area): ShapePlace[] {
  if (form.form !== "arrow") return places;
  // The first photo is where the arrow begins, and the last one at its tip.
  const along = pointsUp(area) ? ({ y, height }: ShapePlace) => -y - height / 2 : ({ x, width }: ShapePlace) => x + width / 2;
  return places.sort((one, other) => along(one) - along(other));
}

function* placesIn({ figures, widest }: Cut, gap: number, isNeat: boolean): Generator<undefined, ShapePlace[]> {
  const places: ShapePlace[] = [];
  for (const { raster, pieces } of figures) {
    yield;
    const edgeOf = isNeat ? strokeEdgeNear(raster) : undefined;
    for (const piece of pieces) places.push(placeOf(raster, piece, Math.min(gap, widest), edgeOf));
  }
  return places;
}

function inOneGo<Found>(steps: Generator<undefined, Found>): Found {
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

function* cutFor(count: number, usual: number, form: ShapeForm, area: Area, isNeat: boolean): Generator<undefined, Cut> {
  const figures = figuresIn(form, area, true);
  const coarse: Raster[] = [];
  for (const figure of figures) coarse.push(yield* rasterOf(figure, FEWEST_LINES));
  const widest = isNeat ? yield* widestGap(coarse, area) : Infinity;
  const sizes = coarse.map(({ figure, area, lines, columns }) => (area * figure.box.width * figure.box.height) / (lines * columns));
  const rowHeight = Math.sqrt(sizes.reduce((sum, size) => sum + size, 0) / count / usual);
  const searches: Search[] = [], sharesPhotos = form.form === "letters" && ACCENTED.test(lettersOf(form)) && count < figures.length * ENOUGH_FOR_MARKS;
  for (const raster of coarse) {
    const lines = Math.min(MOST_LINES, Math.round((raster.figure.box.height / rowHeight) * LINES_PER_ROW));
    searches.push(createSearch(lines > FEWEST_LINES ? yield* rasterOf(raster.figure, lines) : raster, usual, sharesPhotos, isNeat));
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
  const pieces: Piece[][] = [];
  for (const [i, search] of searches.entries()) {
    yield;
    pieces.push(piecesOf(search, runs[i]!));
  }
  return { figures: searches.map(({ raster }, i) => ({ raster, pieces: pieces[i]! })), widest };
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
      const isIn = isInFigures(figures, box.x + ((column + 0.5) * box.width) / columns, y) ? 1 : 0;
      area += isIn;
      above[(line + 1) * columns + column] = above[line * columns + column]! + isIn;
    }
    yield;
  }
  return { columns, lines, figure, above, area, ...(figure.seam !== undefined && { seam: Math.round(((figure.seam - box.y) * lines) / box.height) }) };
}

/** How thick the thin strokes are, on the canvas: each cell is in a stroke as thick as the shorter way through the figure there. */
function* thinStroke(rasters: readonly Raster[]): Generator<undefined, number> {
  const thick: number[] = [];
  for (const { columns, lines, above, figure: { box } } of rasters) {
    yield;
    const [across, down] = [box.width / columns, box.height / lines];
    const isIn = (line: number, column: number) => above[(line + 1) * columns + column]! > above[line * columns + column]!;
    const ways = new Float32Array(columns * lines);
    for (let line = 0; line < lines; line++) for (let column = 0, from = 0; column <= columns; column++) {
      if (column < columns && isIn(line, column)) continue;
      ways.fill((column - from) * across, line * columns + from, line * columns + column);
      from = column + 1;
    }
    for (let column = 0; column < columns; column++) for (let line = 0, from = 0; line <= lines; line++) {
      if (line < lines && isIn(line, column)) continue;
      for (let at = from; at < line; at++) thick.push(Math.min(ways[at * columns + column]!, (line - from) * down));
      from = line + 1;
    }
  }
  yield;
  return thick.sort((one, other) => one - other)[Math.floor(thick.length * THIN)] ?? 0;
}

/** The raster is coarse, so a stroke that lies along a line of it can reach up to half a line over it. A row then ends where the stroke does. */
function strokeEdgeNear({ columns, lines, above, figure }: Raster): (line: number) => number {
  const { box } = figure, figures = [figure], found = new Map<number, number>();
  const isIn = (line: number, column: number) => line >= 0 && line < lines && above[(line + 1) * columns + column]! > above[line * columns + column]!;
  return (line) => {
    let edge = found.get(line);
    if (edge !== undefined) return edge;
    edge = line;
    const [starts, ends]: [number[], number[]] = [[], []];
    if (line > 0 && line < lines) for (let column = 0; column < columns; column++) {
      const isAbove = isIn(line - 1, column);
      if (isAbove === isIn(line, column)) continue;
      const x = box.x + ((column + 0.5) * box.width) / columns, outside = (at: number) => outsideFigures(figures, x, box.y + (at * box.height) / lines);
      let [upper, lower] = [line - 0.5, line + 0.5];
      for (let i = 0; i < 6; i++) {
        const middle = (upper + lower) / 2;
        if (outside(middle) <= 0 === isAbove) upper = middle;
        else lower = middle;
      }
      (isAbove ? ends : starts).push((upper + lower) / 2);
    }
    if (starts.length + ends.length > 1) edge = starts.length > ends.length ? Math.min(...starts) : Math.max(...ends);
    found.set(line, edge);
    return edge;
  };
}

interface Search {
  readonly raster: Raster;
  /** Where a row has to end, because the mark there has photos of its own. */
  readonly seam: number | undefined;
  /** The rows that cost least for photos that show this many cells. `perRun` counts against many of them. */
  rowsFor(size: number, perRun?: number): Generator<undefined, { readonly runs: readonly Run[]; readonly cost: number }>;
  /** What a run costs with this many photos. Fills `ends` when given. */
  costOf(run: Omit<Run, "count">, count: number, size: number, shift?: number, ends?: number[]): number;
}

/** `sharesPhotos` is for a word with accents and few photos: a mark is in the same row as the part of the letter beside it. */
function createSearch(raster: Raster, usual: number, sharesPhotos: boolean, isNeat: boolean): Search {
  const { columns, lines, above } = raster;
  const seam = sharesPhotos ? undefined : raster.seam;
  /** How many lines the mark then takes at the top or at the bottom. */
  const [markAbove, markBelow] = !sharesPhotos || raster.seam === undefined ? [0, 0] : raster.seam < lines / 2 ? [raster.seam, 0] : [0, lines - raster.seam];
  /** Cells of a run up to each column. */
  const sums = new Float64Array(columns + 1);

  /** `rows`, `runs` and `most`: when it costs more than `most` together with the rows and the runs before it, nobody needs to know how much. */
  function costOf({ top, bottom, from, to }: Omit<Run, "count">, count: number, size: number, shift = 0, ends?: number[], isSummed = false, rows = 0, runs = 0, most = Infinity): number {
    const upper = top * columns, lower = bottom * columns;
    if (!isSummed) {
      sums[from] = 0;
      for (let column = from; column < to; column++) sums[column + 1] = sums[column]! + above[lower + column]! - above[upper + column]!;
    }
    const total = sums[to]!, shown = total / count, others = 0.6 * Math.log(shown / size) ** 2;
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
      const seen = Math.min(1, shown / (width * height));
      if (rows + (runs + (cost + (others + (1 - seen) ** 2))) > most) return Infinity;
      const off = Math.log(width / height / usual), shape = width / height;
      cost += off * off * (off < 0 ? 1.4 : 1) + others + (1 - seen) ** 2;
      if (seen < LEAST_SEEN) cost += 6;
      // Only near the limit the exact one is needed: a logarithm for each photo of each try takes most of the time.
      if (shape > NEARLY_LONGEST || shape < 1 / NEARLY_LONGEST) {
        const long = Math.abs(Math.log(shape)) - LONG;
        if (long > 0) cost += 1.5 + long * 6;
      }
      if (hollow > thickest * 0.6) cost += 3;
      if (rows + (runs + cost) > most) return Infinity;
      start = end;
      ends?.push(end);
    }
    return cost;
  }

  /** What each line costs as the edge of a row, for rows about as high as this. */
  function edgeCosts(height: number): Float64Array {
    const costs = new Float64Array(lines + 1);
    if (!isNeat) return costs;
    const near = Math.max(1, height * NEAR_STROKE), wide = height * usual;
    for (let column = 0; column < columns; column++) for (let from = 0, line = 0; line <= lines; line++) {
      if (line < lines && above[(line + 1) * columns + column]! > above[line * columns + column]!) continue;
      // A strip of the stroke that begins at `from` and ends at `line`.
      for (let away = 1; away < near && from + away < line; away++) {
        costs[from + away]! += (STRIP_COSTS * (1 - away / near)) / wide;
        costs[line - away]! += (STRIP_COSTS * (1 - away / near)) / wide;
      }
      // Letters that hang on a line are hard to read when they are cut right below it. Broad letters look tidy that way.
      if (raster.figure.map && line > from) for (let away = 0; away < near; away++) {
        if (from - away > 0) costs[from - away]! += (CUT_COSTS * (1 - away / near)) / wide;
        if (line + away < lines) costs[line + away]! += (CUT_COSTS * (1 - away / near)) / wide;
      }
      from = line + 1;
    }
    return costs;
  }

  /** The runs between two lines, with the better of two counts each. Adds them to `found` when given. With a cost of more than `most` together with the rows `before`, it is only known to be too much. */
  function bandCost(top: number, bottom: number, size: number, perRun: number, found?: Run[], before = 0, most = Infinity): number {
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
      let least = costOf(span, count, size, 0, undefined, true, before, cost, most);
      if (likely > count) {
        const more = costOf(span, count + 1, size, 0, undefined, true, before, cost, most);
        if (more < least) {
          least = more;
          count++;
        }
      }
      cost += least + perRun;
      if (before + cost > most) return Infinity;
      found?.push({ ...span, count });
      from = -1;
    }
    return cost;
  }

  return {
    raster,
    seam,
    costOf: (run, count, size, shift, ends) => costOf(run, count, size, shift, ends),
    *rowsFor(size, perRun = 0) {
      const height = Math.sqrt(size / usual);
      const [lowest, highest] = [Math.max(2, Math.floor(height * 0.62)), Math.max(3, Math.ceil(height * 1.6))];
      const costs = new Float64Array(lines + 1).fill(Infinity);
      const starts = new Int32Array(lines + 1), edges = edgeCosts(height);
      costs[0] = 0;
      let usualRow = Math.round(height);
      for (let bottom = seam === undefined ? Math.min(lowest, lines) : 1; bottom <= lines; bottom++) {
        yield;
        // A mark can be lower than a row is elsewhere.
        const last = seam !== undefined && (bottom === seam || bottom === lines) ? bottom - 1 : Math.max(0, bottom - lowest);
        // With too few photos for these rows, one as high as the letter is better than a letter without any. Words without accents had none here before, and keep their places.
        const reach = perRun > 0 && sharesPhotos ? lines : highest + (bottom <= highest + markAbove ? markAbove : 0) + (bottom === lines ? markBelow : 0);
        const first = Math.max(0, bottom - reach), likely = Math.min(last, Math.max(first, bottom - usualRow));
        // The likely one first: most others are then given up early. Among equal ones the highest row counts, whatever comes first.
        for (let next = first - 1; next <= last; next++) {
          if (next === likely) continue;
          const top = next < first ? likely : next;
          if ((top < markAbove && bottom < markAbove + lowest) || (bottom > lines - markBelow && top > lines - markBelow - lowest)) continue;
          if (seam !== undefined && ((top < seam && bottom > seam) || (bottom - top < lowest && !(top === 0 && bottom === seam) && !(top === seam && bottom === lines)))) continue;
          if (costs[top]! > costs[bottom]! || costs[top] === Infinity) continue;
          const cost = costs[top]! + bandCost(top, bottom, size, perRun, undefined, costs[top], costs[bottom]) + (bottom < lines ? edges[bottom]! : 0);
          if (cost < costs[bottom]! || (cost === costs[bottom]! && cost < Infinity && top < starts[bottom]!)) {
            costs[bottom] = cost;
            starts[bottom] = top;
          }
        }
        if (costs[bottom]! < Infinity) usualRow = bottom - starts[bottom]!;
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

const LONG = Math.log(LONGEST), NEARLY_LONGEST = LONGEST * 0.999;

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

/** Each photo's piece of the raster. */
function piecesOf({ raster, seam, costOf }: Search, runs: readonly Run[]): Piece[] {
  const rows = runs.map((run) => ({ run, pieces: [] as Piece[] }));
  const nextTo = ({ run }: (typeof rows)[number], side: "top" | "bottom") =>
    rows.filter(({ run: other }) => (seam === undefined || run[side] !== seam) && (side === "top" ? other.bottom === run.top : other.top === run.bottom) && other.from < run.to && other.to > run.from);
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
function placeOf(raster: Raster, piece: Piece, gap: number, edgeOf: (line: number) => number = (line) => line): ShapePlace {
  const { figure: { box }, columns, lines, above } = raster;
  const { top, bottom, seen } = seenOf(raster, piece);
  const isIn = (line: number, column: number) => line >= 0 && line < lines && column >= 0 && column < columns && above[(line + 1) * columns + column]! > above[line * columns + column]!;
  const [first, last] = [Math.floor(piece.from + 0.01), Math.ceil(piece.to - 0.01)];
  const isBeside = (line: number) => Array.from({ length: last - first }, (_, i) => first + i).some((column) => isIn(line, column));
  const isNextTo = (column: number) => Array.from({ length: bottom - top }, (_, i) => top + i).some((line) => isIn(line, column));
  const [across, down] = [box.width / columns, box.height / lines];
  const [upper, lower] = [isBeside(top - 1) ? edgeOf(top) : top, isBeside(bottom) ? edgeOf(bottom) : bottom];
  const [fullWidth, fullHeight] = [(piece.to - piece.from) * across, (lower - upper) * down];
  const most = Math.min(gap / 2, fullHeight / 8, fullWidth / 8);
  // A wide gap doesn't make a long photo a strip.
  const [halfX, halfY] = [Math.min(most, Math.max(0, fullWidth - fullHeight / 3) / 2), Math.min(most, Math.max(0, fullHeight - fullWidth / 3) / 2)];
  const x = box.x + piece.from * across + (isNextTo(first - 1) ? halfX : 0);
  const y = box.y + upper * down + (isBeside(top - 1) ? halfY : 0);
  return {
    x, y, seen,
    width: box.x + piece.to * across - (isNextTo(last) ? halfX : 0) - x,
    height: box.y + lower * down - (isBeside(bottom) ? halfY : 0) - y,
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

/** The same, with a stop after every small part of the work. */
export function* shapePlacesInSteps(photos: readonly Photo[], collage: Collage): Generator<undefined, readonly ShapePlace[]> {
  return collage.layout.kind === "shape" ? yield* stepsInShape(photos, collage.layout, areaForPhotos(collage), collage.gap) : [];
}

/** The order for a layout in which people aren't cut, as far as that is possible. It begins with the layout's own, and photos in `staying` keep their place in that. */
export function orderInShape(photos: readonly Photo[], collage: Collage, staying?: ReadonlySet<number>, places = shapePlaces(photos, collage), farthest = Infinity): readonly number[] {
  return inOneGo(orderInShapeInSteps(photos, collage, staying, places, farthest));
}

/** The same, with a stop after every small part of the work. */
export function* orderInShapeInSteps(photos: readonly Photo[], collage: Collage, staying: ReadonlySet<number> | undefined, places: readonly ShapePlace[], farthest = Infinity): Generator<undefined, readonly number[]> {
  if (collage.layout.kind !== "shape") return photos.map((_, i) => i);
  return yield* peopleInSteps(photos, places, collage.layout.order, staying, farthest);
}

/** People fit well in a place with at least this much of it in sight. Less counts for one that is narrower than `NARROW`. */
const WHOLE = 0.97, NARROW = 0.7;

/**
 * Which photo goes to which place, so that people aren't cut by the outline: photos with faces that would be, trade places
 * with the nearest one without, whose place is whole. When there is none left, with the one whose place shows most.
 * It begins with `start`, and photos in `staying` keep their place in it. Nobody moves by more than `farthest` places.
 */
export function placesForPeople(photos: readonly Photo[], places: readonly ShapePlace[], start?: readonly number[], staying?: ReadonlySet<number>, farthest = Infinity): number[] {
  return inOneGo(peopleInSteps(photos, places, start, staying, farthest));
}

/** So many people are looked at before it stops for a moment. */
const PEOPLE_AT_ONCE = 32;

function* peopleInSteps(photos: readonly Photo[], places: readonly ShapePlace[], start: readonly number[] | undefined, staying: ReadonlySet<number> | undefined, farthest: number): Generator<undefined, number[]> {
  const order = usableOrder(start, photos.length);
  const fits = places.map(({ seen, width, height }) => Math.min(WHOLE, seen * Math.min(1, width / height / NARROW)));
  const hasPeople = (at: number) => (photos[order[at]!]!.crop?.faces?.length ?? 0) > 0;
  const movable = photos.map((_, at) => at).filter((at) => at < places.length && !staying?.has(order[at]!));
  const free = new Set(movable.filter((at) => !hasPeople(at)));
  const cut = movable.filter((at) => fits[at]! < WHOLE && hasPeople(at)).sort((one, other) => fits[one]! - fits[other]!);
  for (const [i, at] of cut.entries()) {
    if (i % PEOPLE_AT_ONCE === 0) yield;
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
