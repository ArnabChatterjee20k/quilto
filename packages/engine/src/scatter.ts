import type { Photo, Placements } from "./collage.ts";
import { clamp } from "./arrangement.ts";
import { masonryColumns } from "./masonry.ts";
import { cellRatio, cut, placeSlices } from "./slices.ts";
import type { Cut } from "./slices.ts";

/** Degrees. Below the least, a photo looks like a mistake instead of turned. */
const LEAST_TURN = 2;
const MOST_TURN = 6;
/** Turned photos hang over their neighbors by at most about this part of the flattest one, so they never hide it. */
const MOST_GROWTH = 0.2;
/** How far a photo may be from the middle of its cell to either side, as a part of the flattest neighbor. */
const LOOSENESS = 0.03;

/** How much the cells of one column differ in height, and the columns in width: at most this part more or less. */
const UNEVEN_HEIGHTS = 0.12;
const UNEVEN_WIDTHS = 0.08;
/** How much taller or shorter the first cell of a column is, so that the next column does not break at the same places. */
const BRICK_STEP = 0.16;

/**
 * Lays the photos on the area like prints on a table. Each one gets a cell of a masonry layout, and is as large as
 * it takes to cover that cell although it is turned. So there are no holes, and only edges are covered by others.
 * Later photos lie on top, and further down, so they cover the bottom of the one above and not its head.
 */
export function scatterPhotos(
  photos: readonly Photo[], shape: number, x: number, y: number, width: number, height: number,
): { placements: Float32Array; angles: Float32Array } {
  const { cells, flattest } = unevenCells(photos, shape, x, y, width, height);
  const placements = new Float32Array(cells.length);
  const angles = new Float32Array(photos.length);
  for (let i = 0; i < photos.length; i++) {
    const cellX = cells[i * 4]!, cellY = cells[i * 4 + 1]!, cellWidth = cells[i * 4 + 2]!, cellHeight = cells[i * 4 + 3]!;
    if (!(flattest[i]! > 0)) continue;
    const side = chance(i, 0) * 2 - 1;
    const mostHere = Math.atan((MOST_GROWTH * flattest[i]!) / Math.max(cellWidth, cellHeight));
    const turn = Math.min(((LEAST_TURN + (MOST_TURN - LEAST_TURN) * Math.abs(side)) * Math.PI) / 180, mostHere);

    const moveX = (chance(i, 1) * 2 - 1) * LOOSENESS * flattest[i]!;
    const moveY = (chance(i, 2) * 2 - 1) * LOOSENESS * flattest[i]!;
    const coveredWidth = Math.min(width, cellWidth + Math.abs(moveX) * 2);
    const coveredHeight = Math.min(height, cellHeight + Math.abs(moveY) * 2);
    // At the edge of the area it moves inwards only, so that nothing more than its corners hangs over.
    const centerX = clamp(cellX + cellWidth / 2 + moveX, x + coveredWidth / 2, x + width - coveredWidth / 2);
    const centerY = clamp(cellY + cellHeight / 2 + moveY, y + coveredHeight / 2, y + height - coveredHeight / 2);
    const turnedWidth = coveredWidth * Math.cos(turn) + coveredHeight * Math.sin(turn);
    const turnedHeight = coveredHeight * Math.cos(turn) + coveredWidth * Math.sin(turn);
    placements.set([centerX - turnedWidth / 2, centerY - turnedHeight / 2, turnedWidth, turnedHeight], i * 4);
    angles[i] = (Math.sign(side) * turn * 180) / Math.PI;
  }
  return { placements, angles };
}

/**
 * Columns of different widths with cells of different heights, so that photos of one shape do not line up like a grid.
 * `flattest` is the shortest side of a cell and all that touch it: a photo that hangs over more could hide its neighbor.
 */
function unevenCells(
  photos: readonly Photo[], shape: number, x: number, y: number, width: number, height: number,
): { cells: Placements; flattest: Float32Array } {
  const limited = photos.map((photo) => ({ ...photo, width: cellRatio(photo, 1 / 3, 3), height: 1 }));
  const { parts } = masonryColumns(limited, { kind: "masonry", columns: "auto" }, shape);
  const columns = parts.map((column) => (column as Cut).parts as number[]);
  const uneven = parts.map((part, column) => {
    const { shares } = part as Cut;
    const photosHere = columns[column]!;
    // A shorter first photo and a taller last one, or the other way round, shift all between them like bricks.
    // Short columns do without: they do not look like a grid, and there it would cut large heads.
    const step = BRICK_STEP * (column % 2 ? 1 : -1);
    return cut(false, photosHere, shares.map((share, at) =>
      share * about1(photosHere[at]!, 3, UNEVEN_HEIGHTS) * (1 + (shares.length < 4 ? 0 : at === 0 ? step : at === shares.length - 1 ? -step : 0))));
  });
  const cells = placeSlices(cut(true, uneven, parts.map((_, column) => about1(column, 4, UNEVEN_WIDTHS))), photos.length, x, y, width, height, 0);
  const flattest = new Float32Array(photos.length);
  columns.forEach((column, at) => {
    const around = [columns[at - 1] ?? [], column, columns[at + 1] ?? []].flat();
    for (const photo of column) {
      const top = cells[photo * 4 + 1]!, bottom = top + cells[photo * 4 + 3]!;
      const touching = around.filter((other) => cells[other * 4 + 1]! <= bottom * 1.0001 && (cells[other * 4 + 1]! + cells[other * 4 + 3]!) * 1.0001 >= top);
      flattest[photo] = touching.reduce((least, other) => Math.min(least, cells[other * 4 + 2]!, cells[other * 4 + 3]!), Infinity);
    }
  });
  return { cells, flattest };
}

/** At most `most` above or below 1. */
function about1(number: number, use: number, most: number): number {
  return 1 + (chance(number, use) * 2 - 1) * most;
}

/** From 0 to 1, always the same for the same photo number and use. */
function chance(photo: number, use: number): number {
  let mixed = Math.imul(photo + 1, 0x9e3779b1) ^ Math.imul(use + 1, 0x85ebca6b);
  mixed = Math.imul(mixed ^ (mixed >>> 15), 0x2c1b3c6d);
  mixed = Math.imul(mixed ^ (mixed >>> 12), 0x297a2d39);
  return ((mixed ^ (mixed >>> 15)) >>> 0) / 2 ** 32;
}
