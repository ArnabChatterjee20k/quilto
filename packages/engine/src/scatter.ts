import type { Photo } from "./collage.ts";
import { clamp } from "./arrangement.ts";
import { masonryColumns } from "./masonry.ts";
import { placeSlices } from "./slices.ts";

/** Degrees. Below the least, a photo looks like a mistake instead of turned. */
const LEAST_TURN = 2;
const MOST_TURN = 6;
/** Turning a photo makes it at most about this much longer and wider, so long ones turn less. */
const MOST_GROWTH = 0.2;
/** How far a photo may be from the middle of its cell to either side, as a part of the cell's short side. */
const LOOSENESS = 0.03;

/**
 * Lays the photos on the area like prints on a table. Each one gets a cell of a masonry layout, and is as large as
 * it takes to cover that cell although it is turned. So there are no holes, and only edges are covered by others.
 * Later photos lie on top, and further down, so they cover the bottom of the one above and not its head.
 */
export function scatterPhotos(
  photos: readonly Photo[], shape: number, x: number, y: number, width: number, height: number,
): { placements: Float32Array; angles: Float32Array } {
  const cells = placeSlices(masonryColumns(photos, { kind: "masonry", columns: "auto" }, shape), photos.length, x, y, width, height, 0);
  const placements = new Float32Array(cells.length);
  const angles = new Float32Array(photos.length);
  for (let i = 0; i < photos.length; i++) {
    const cellX = cells[i * 4]!, cellY = cells[i * 4 + 1]!, cellWidth = cells[i * 4 + 2]!, cellHeight = cells[i * 4 + 3]!;
    const short = Math.min(cellWidth, cellHeight);
    if (!(short > 0)) continue;
    const side = chance(i, 0) * 2 - 1;
    const mostHere = Math.atan((MOST_GROWTH * short) / Math.max(cellWidth, cellHeight));
    const turn = Math.min(((LEAST_TURN + (MOST_TURN - LEAST_TURN) * Math.abs(side)) * Math.PI) / 180, mostHere);

    const moveX = (chance(i, 1) * 2 - 1) * LOOSENESS * short;
    const moveY = (chance(i, 2) * 2 - 1) * LOOSENESS * short;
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

/** From 0 to 1, always the same for the same photo number and use. */
function chance(photo: number, use: number): number {
  let mixed = Math.imul(photo + 1, 0x9e3779b1) ^ Math.imul(use + 1, 0x85ebca6b);
  mixed = Math.imul(mixed ^ (mixed >>> 15), 0x2c1b3c6d);
  mixed = Math.imul(mixed ^ (mixed >>> 12), 0x297a2d39);
  return ((mixed ^ (mixed >>> 15)) >>> 0) / 2 ** 32;
}
