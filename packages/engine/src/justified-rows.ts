import type { JustifiedLayout, Photo } from "./collage.ts";
import { balancedGroups, cellRatio, cut } from "./slices.ts";
import type { Cut } from "./slices.ts";

/** How much about equally tall rows matter next to little cropping. */
const EVENNESS_WEIGHT = 0.3;

/** How many places before and after its balanced place a row may end. */
const NEARBY_ENDS = 6;

interface Rows {
  /** Where each row ends. */
  readonly ends: readonly number[];
  /** Each row's height, relative to the others. */
  readonly heights: readonly number[];
}

/**
 * Rows of about equally tall photos with their own shapes, cropped a little to fill the canvas.
 * `shape` is the canvas width over its height.
 */
export function justifiedRows(photos: readonly Photo[], layout: JustifiedLayout, shape: number): Cut {
  const ratios = photos.map((photo) => cellRatio(photo, 0.4, 5));
  const { ends, heights } =
    typeof layout.rows === "number" && layout.rows >= 1
      ? evenRows(ratios, Math.min(Math.floor(layout.rows), photos.length))
      : bestRows(ratios, shape);

  let start = 0;
  const rows = ends.map((end) => {
    const row = cut(true, ratios.slice(start, end).map((_, i) => start + i), ratios.slice(start, end));
    start = end;
    return row;
  });
  return cut(false, rows, heights);
}

/** Tries the row counts that nearly fill the height, and weighs cropping against uneven rows. */
function bestRows(ratios: readonly number[], shape: number): Rows {
  const total = ratios.reduce((sum, ratio) => sum + ratio, 0);
  const ideal = Math.floor(Math.sqrt(total / shape));
  const fewest = Math.min(ratios.length, Math.max(1, ideal - 1));
  const most = Math.min(ratios.length, Math.max(1, ideal + 2));

  let best = evenRows(ratios, fewest);
  let bestCost = rowsCost(best, ratios, shape);
  for (let count = fewest + 1; count <= most; count++) {
    const rows = evenRows(ratios, count);
    const cost = rowsCost(rows, ratios, shape);
    if (cost < bestCost) {
      best = rows;
      bestCost = cost;
    }
  }
  return best;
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

/** Splits the photos, in order, into the given number of rows with summed ratios as equal as possible. */
function evenRows(ratios: readonly number[], count: number): Rows {
  const before = new Float64Array(ratios.length + 1);
  ratios.forEach((ratio, i) => (before[i + 1] = before[i]! + ratio));
  const rowRatio = before[ratios.length]! / count;
  const balanced = balancedGroups(ratios, count);

  // The lowest cost of ending a row at each place, and where that row then starts.
  let costs = [0];
  let firstEnd = 0;
  const startsOf: number[][] = [];
  const firstEnds: number[] = [];
  balanced.forEach((balancedEnd, row) => {
    const lastRow = row === count - 1;
    const first = lastRow ? balancedEnd : Math.max(row + 1, balancedEnd - NEARBY_ENDS);
    const last = lastRow ? balancedEnd : Math.min(ratios.length - (count - row - 1), balancedEnd + NEARBY_ENDS);
    const rowCosts: number[] = [];
    const rowStarts: number[] = [];
    for (let end = first; end <= last; end++) {
      let lowest = Infinity;
      let bestStart = firstEnd;
      for (let i = 0; i < costs.length && firstEnd + i < end; i++) {
        const stretch = (before[end]! - before[firstEnd + i]!) / rowRatio;
        const cost = costs[i]! + stretch + 1 / stretch;
        if (cost < lowest) {
          lowest = cost;
          bestStart = firstEnd + i;
        }
      }
      rowCosts.push(lowest);
      rowStarts.push(bestStart);
    }
    costs = rowCosts;
    firstEnd = first;
    startsOf.push(rowStarts);
    firstEnds.push(first);
  });

  const ends: number[] = [];
  const heights: number[] = [];
  let end = ratios.length;
  for (let row = count - 1; row >= 0; row--) {
    const start = startsOf[row]![end - firstEnds[row]!]!;
    ends.push(end);
    // Halfway between equal heights and the heights that crop every photo alike.
    heights.push(1 / Math.sqrt(before[end]! - before[start]!));
    end = start;
  }
  return { ends: ends.reverse(), heights: heights.reverse() };
}
