import type { JustifiedLayout, Photo } from "./collage.ts";
import { balancedGroups, cellRatio, cut } from "./slices.ts";
import type { Cut } from "./slices.ts";

/** How much about equally tall rows matter next to little cropping. */
const EVENNESS_WEIGHT = 0.3;

/**
 * What rows cost at least, per squared logarithm of how far their count is from the ideal one. Equal rows are then cropped by
 * twice that logarithm d. Rows whose heights differ by a factor e^u can be cropped less, by 2d - 2u, but cost
 * EVENNESS_WEIGHT * u^2: together never less than this.
 */
const LEAST_COST = (4 * EVENNESS_WEIGHT) / (4 + EVENNESS_WEIGHT);

/** How many places before and after its balanced place a row may end. */
const NEARBY_ENDS = 6;
const MOST_ENDS = NEARBY_ENDS * 2 + 1;

export interface Rows {
  /** Where each row ends. */
  readonly ends: readonly number[];
  /** Each row's height, relative to the others. */
  readonly heights: readonly number[];
}

export const ratioInRow = (photo: Photo): number => cellRatio(photo, 0.4, 5);

/**
 * Rows of about equally tall photos with their own shapes, cropped a little to fill the canvas.
 * `shape` is the canvas width over its height.
 */
export function justifiedRows(photos: readonly Photo[], layout: JustifiedLayout, shape: number): Cut {
  const ratios = photos.map(ratioInRow);
  const { ends, heights } =
    typeof layout.rows === "number" && layout.rows >= 1
      ? evenRows(ratios, Math.min(Math.floor(layout.rows), photos.length))
      : bestRows(ratios)(shape);

  let start = 0;
  const rows = ends.map((end) => {
    const row = cut(true, ratios.slice(start, end).map((_, i) => start + i), ratios.slice(start, end));
    start = end;
    return row;
  });
  return cut(false, rows, heights);
}

/**
 * Tries the row counts that nearly fill the height, and weighs cropping against uneven rows. The rows for each count are
 * kept, for more spaces with the same photos.
 */
export function bestRows(ratios: readonly number[]): (shape: number) => Rows {
  const before = sumsBefore(ratios);
  const total = before[ratios.length]!;
  const known = new Map<number, Rows>();
  const rowsOf = (count: number): Rows => {
    let rows = known.get(count);
    if (!rows) known.set(count, rows = evenRows(ratios, count, before));
    return rows;
  };
  return (shape) => {
    const ideal = Math.sqrt(total / shape);
    const fewest = Math.min(ratios.length, Math.max(1, Math.floor(ideal) - 1));
    const most = Math.min(ratios.length, Math.max(1, Math.floor(ideal) + 2));

    // The nearest count first, because it nearly always leaves out others.
    let bestCount = Math.min(most, Math.max(fewest, Math.round(ideal)));
    let best = rowsOf(bestCount);
    let bestCost = rowsCost(best, ratios, shape);
    for (let count = fewest; count <= most; count++) {
      if (count === bestCount || Math.log(ideal / count) ** 2 * LEAST_COST > bestCost) continue;
      const rows = rowsOf(count);
      const cost = rowsCost(rows, ratios, shape);
      if (cost < bestCost || (cost === bestCost && count < bestCount)) {
        best = rows;
        bestCost = cost;
        bestCount = count;
      }
    }
    return best;
  };
}

function rowsCost({ ends, heights }: Rows, ratios: readonly number[], shape: number): number {
  const totalHeight = heights.reduce((sum, height) => sum + height, 0);
  let crop = 0;
  let tallest = 0;
  let shortest = Infinity;
  let photo = 0;
  ends.forEach((end, row) => {
    const start = photo;
    let rowRatio = 0;
    while (photo < end) rowRatio += ratios[photo++]!;
    // The row's shape where nothing is cropped, against its shape on the canvas.
    crop += Math.log((rowRatio * heights[row]!) / totalHeight / shape) ** 2 * (end - start);
    tallest = Math.max(tallest, heights[row]!);
    shortest = Math.min(shortest, heights[row]!);
  });
  return crop / ratios.length + Math.log(tallest / shortest) ** 2 * EVENNESS_WEIGHT;
}

/** For each photo, and after the last one, the sum of all ratios before it. */
function sumsBefore(ratios: readonly number[]): Float64Array {
  const before = new Float64Array(ratios.length + 1);
  for (let i = 0; i < ratios.length; i++) before[i + 1] = before[i]! + ratios[i]!;
  return before;
}

/** Splits the photos, in order, into the given number of rows with summed ratios as equal as possible. */
function evenRows(ratios: readonly number[], count: number, before = sumsBefore(ratios)): Rows {
  const rowRatio = before[ratios.length]! / count;
  const balanced = balancedGroups(ratios, count);

  // The lowest cost of ending a row at each place, and where that row then starts. Every row has `MOST_ENDS` places here.
  let [costs, nextCosts] = [new Float64Array(MOST_ENDS), new Float64Array(MOST_ENDS)];
  let firstEnd = 0;
  let endCount = 1;
  const startsOf = new Int32Array(count * MOST_ENDS);
  const firstEnds = new Int32Array(count);
  for (let row = 0; row < count; row++) {
    const balancedEnd = balanced[row]!;
    const lastRow = row === count - 1;
    const first = lastRow ? balancedEnd : Math.max(row + 1, balancedEnd - NEARBY_ENDS);
    const last = lastRow ? balancedEnd : Math.min(ratios.length - (count - row - 1), balancedEnd + NEARBY_ENDS);
    for (let end = first; end <= last; end++) {
      let lowest = Infinity;
      let bestStart = firstEnd;
      const sum = before[end]!;
      for (let i = 0; i < endCount && firstEnd + i < end; i++) {
        const stretch = (sum - before[firstEnd + i]!) / rowRatio;
        const cost = costs[i]! + stretch + 1 / stretch;
        if (cost < lowest) {
          lowest = cost;
          bestStart = firstEnd + i;
        }
      }
      nextCosts[end - first] = lowest;
      startsOf[row * MOST_ENDS + end - first] = bestStart;
    }
    [costs, nextCosts] = [nextCosts, costs];
    firstEnd = first;
    endCount = last - first + 1;
    firstEnds[row] = first;
  }

  const ends: number[] = [];
  const heights: number[] = [];
  let end = ratios.length;
  for (let row = count - 1; row >= 0; row--) {
    const start = startsOf[row * MOST_ENDS + end - firstEnds[row]!]!;
    ends.push(end);
    // Halfway between equal heights and the heights that crop every photo alike.
    heights.push(1 / Math.sqrt(before[end]! - before[start]!));
    end = start;
  }
  return { ends: ends.reverse(), heights: heights.reverse() };
}
