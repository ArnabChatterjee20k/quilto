import type { MasonryLayout, Photo } from "./collage.ts";
import { cellRatio, cut } from "./slices.ts";
import type { Cut } from "./slices.ts";

/** A photo's height in a column of width 1. */
export const heightInColumn = (photo: Photo): number => 1 / cellRatio(photo, 0.4, 3);

/** Equal columns, each stretched to end at the bottom edge. `shape` is the canvas width over its height. */
export function masonryColumns(photos: readonly Photo[], layout: MasonryLayout, shape: number): Cut {
  const heights = photos.map(heightInColumn);
  const columns =
    typeof layout.columns === "number" && layout.columns >= 1
      ? fillColumns(heights, Math.min(Math.floor(layout.columns), photos.length))
      : leastCroppedColumns(heights)(shape);
  return cut(true, columns.map((column) => cut(false, column, column.map((i) => heights[i]!))), columns.map(() => 1));
}

/** Which photos are in each column. The columns for each count are kept, for more spaces with the same photos. */
export function leastCroppedColumns(heights: readonly number[]): (shape: number) => number[][] {
  const total = heights.reduce((sum, height) => sum + height, 0);
  const known = new Map<number, { readonly columns: number[][]; readonly lengths: readonly number[] }>();
  const columnsOf = (count: number) => {
    let found = known.get(count);
    if (!found) {
      const columns = fillColumns(heights, count);
      known.set(count, found = { columns, lengths: columns.map((column) => column.reduce((sum, i) => sum + heights[i]!, 0)) });
    }
    return found;
  };
  return (shape) => {
    const ideal = Math.floor(Math.sqrt(total * shape));
    let best: number[][] = [];
    let bestCost = Infinity;
    for (let count = ideal - 1; count <= ideal + 2; count++) {
      const { columns, lengths } = columnsOf(Math.min(heights.length, Math.max(1, count)));
      let cost = 0;
      for (const [i, column] of columns.entries()) cost += Math.abs(Math.log((lengths[i]! * shape) / columns.length)) * column.length;
      if (cost < bestCost) {
        best = columns;
        bestCost = cost;
      }
    }
    return best;
  };
}

/**
 * Hands out photos one row at a time: the tallest photo of a row goes to the shortest column.
 * That keeps the columns even, and each photo close to its place in the order.
 */
function fillColumns(heights: readonly number[], count: number): number[][] {
  const columns = Array.from({ length: count }, () => ({ height: 0, photos: [] as number[] }));
  const shortestFirst = [...columns];
  for (let start = 0; start < heights.length; start += count) {
    const row = heights.slice(start, start + count).map((_, i) => start + i);
    if (start > 0) {
      row.sort((a, b) => heights[b]! - heights[a]!);
      shortestFirst.sort((a, b) => a.height - b.height);
    }
    row.forEach((photo, i) => {
      shortestFirst[i]!.photos.push(photo);
      shortestFirst[i]!.height += heights[photo]!;
    });
  }
  return columns.map((column) => column.photos);
}
