import type { JustifiedLayout, Photo } from "./collage.ts";
import { balancedGroups, cellRatio, cut } from "./slices.ts";
import type { Cut } from "./slices.ts";

/** How much equally tall rows matter next to little cropping. */
const UNEVENNESS_WEIGHT = 0.3;
const MOST_PASSES = 8;

/**
 * Rows of photos with their own shapes. The rows are stretched together to fill the height,
 * so every photo is cropped by the same small amount. `shape` is the canvas width over its height.
 */
export function justifiedRows(photos: readonly Photo[], layout: JustifiedLayout, shape: number): Cut {
  const ratios = photos.map((photo) => cellRatio(photo, 0.4, 5));
  const ends =
    typeof layout.rows === "number" && layout.rows >= 1
      ? balancedGroups(ratios, Math.min(Math.floor(layout.rows), photos.length))
      : leastCroppedRows(ratios, shape);

  let start = 0;
  const heights: number[] = [];
  const rows = ends.map((end) => {
    const rowRatios = ratios.slice(start, end);
    heights.push(1 / rowRatios.reduce((sum, ratio) => sum + ratio, 0));
    const row = cut(true, rowRatios.map((_, i) => start + i), rowRatios);
    start = end;
    return row;
  });
  return cut(false, rows, heights);
}

/** Tries the row counts that nearly fill the height, and keeps the rows with the lowest cost. */
function leastCroppedRows(ratios: readonly number[], shape: number): number[] {
  const before = new Float64Array(ratios.length + 1);
  ratios.forEach((ratio, i) => (before[i + 1] = before[i]! + ratio));
  const ideal = Math.floor(Math.sqrt(before[ratios.length]! / shape));
  const fewest = Math.min(ratios.length, Math.max(1, ideal - 1));
  const most = Math.min(ratios.length, Math.max(1, ideal + 2));

  let best: number[] = [];
  let bestCost = Infinity;
  for (let count = fewest; count <= most; count++) {
    const ends = balancedGroups(ratios, count);
    const cost = moveRowEnds(ends, before, shape);
    if (cost < bestCost) {
      best = ends;
      bestCost = cost;
    }
  }
  return best;
}

/**
 * Moves photos between neighboring rows while that lowers the cost, and returns the cost.
 * The cost weighs cropping (how far the rows' natural heights are from filling the canvas)
 * against how unequal the rows are.
 */
function moveRowEnds(ends: number[], before: Float64Array, shape: number): number {
  const total = before[before.length - 1]!;
  const rowRatio = total / ends.length;
  const naturalHeight = (start: number, end: number) => shape / (before[end]! - before[start]!);
  const unevenness = (start: number, end: number) => {
    const stretch = (before[end]! - before[start]!) / rowRatio;
    return (stretch + 1 / stretch - 2) ** 2 / ends.length;
  };
  const costOf = (height: number, uneven: number) => Math.log(height) ** 2 + uneven * UNEVENNESS_WEIGHT;

  let height = 0;
  let uneven = 0;
  ends.forEach((end, row) => {
    height += naturalHeight(ends[row - 1] ?? 0, end);
    uneven += unevenness(ends[row - 1] ?? 0, end);
  });
  let cost = costOf(height, uneven);
  for (let pass = 0; pass < MOST_PASSES; pass++) {
    const costBefore = cost;
    for (let row = 0; row < ends.length - 1; row++) {
      const start = ends[row - 1] ?? 0;
      const nextEnd = ends[row + 1]!;
      for (const step of [-1, 1]) {
        const end = ends[row]!;
        const moved = end + step;
        if (moved <= start || moved >= nextEnd) continue;
        const movedHeight = height + naturalHeight(start, moved) + naturalHeight(moved, nextEnd)
          - naturalHeight(start, end) - naturalHeight(end, nextEnd);
        const movedUneven = uneven + unevenness(start, moved) + unevenness(moved, nextEnd)
          - unevenness(start, end) - unevenness(end, nextEnd);
        const movedCost = costOf(movedHeight, movedUneven);
        if (movedCost < cost) {
          ends[row] = moved;
          height = movedHeight;
          uneven = movedUneven;
          cost = movedCost;
        }
      }
    }
    if (cost === costBefore) break;
  }
  return cost;
}
