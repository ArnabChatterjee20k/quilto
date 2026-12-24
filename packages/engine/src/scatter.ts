import type { Photo, Placements } from "./collage.ts";
import { clamp } from "./arrangement.ts";
import { masonryColumns } from "./masonry.ts";
import { arrangeInPlaces, cellRatio, cut, placeSlices } from "./slices.ts";
import type { Cut } from "./slices.ts";

/** Degrees. Below the least, a photo looks like a mistake instead of turned. */
const LEAST_TURN = 2;
const MOST_TURN = 6;
/** Up to this many photos, the first ones turn against their neighbors and none turns less than the least. Else it looks like one crooked print. */
const FEW = 4;
/** Turned photos hang over their neighbors by at most about this part of the smallest room around them, so they never hide one. */
const MOST_GROWTH = 0.2;
/** How far a photo may be from the middle of its cell to either side, as a part of the smallest room around it. */
const LOOSENESS = 0.03;

/** A single print has nothing around it that could cover holes. It stays this much smaller than the space, with its frame and corners in the picture. */
const ALONE = 0.92;
/** And comes this much closer to the shape of the space than its own, so that it isn't a strip on a tall canvas. */
const MOST_CROP_ALONE = 1.25;

/** How much the cells of one column differ in height, and the columns in width: at most this part more or less. */
const UNEVEN_HEIGHTS = 0.12;
const UNEVEN_WIDTHS = 0.08;
/** How much taller or shorter the first cell of a column is, so that the next column does not break at the same places. */
const BRICK_STEP = 0.16;
/** But no cell is made so short that its photo shows less than this part of its height, or even less than without. */
const LEAST_HEIGHT = 0.9;
/**
 * From SOME_LOST on, the more of its height a photo already loses, the less it and those around it turn and shift, down
 * to LEAST_ROOM of what they would at MUCH_LOST. Below that nothing changes, so that adding a photo turns few others.
 */
const SOME_LOST = 0.3;
const MUCH_LOST = 0.4;
const LEAST_ROOM = 0.3;

/**
 * Lays the photos on the area like prints on a table. Each one gets a cell of a masonry layout, and is as large as
 * it takes to cover that cell although it is turned. So there are no holes, and only edges are covered by others.
 * Later photos lie on top, and further down, so they cover the bottom of the one above and not its head.
 */
export function scatterPhotos(
  photos: readonly Photo[], shape: number, x: number, y: number, width: number, height: number,
): { placements: Float32Array; angles: Float32Array } {
  if (photos.length === 1) return singlePrint(photos[0]!, x, y, width, height);
  const { cells, roomAround } = unevenCells(photos, shape, x, y, width, height);
  const placements = new Float32Array(cells.length);
  const angles = new Float32Array(photos.length);
  for (let i = 0; i < photos.length; i++) {
    const cellX = cells[i * 4]!, cellY = cells[i * 4 + 1]!, cellWidth = cells[i * 4 + 2]!, cellHeight = cells[i * 4 + 3]!;
    if (!(roomAround[i]! > 0)) continue;
    const side = chance(i, 0) * 2 - 1;
    const mostWith = (room: number) => Math.atan((MOST_GROWTH * room) / Math.max(cellWidth, cellHeight));
    const least = (LEAST_TURN * Math.PI) / 180;
    const wanted = least + ((MOST_TURN - LEAST_TURN) * Math.abs(side) * Math.PI) / 180;
    const turn = Math.max(photos.length > FEW ? 0 : Math.min(least, mostWith(Math.min(cellWidth, cellHeight))), Math.min(wanted, mostWith(roomAround[i]!)));
    // Two and two above each other, as the first four often are, turn like a checkerboard. Also among more photos, so they stay when one is added.
    const isClockwise = i < FEW ? i === 1 || i === 2 : side > 0;

    const moveX = (chance(i, 1) * 2 - 1) * LOOSENESS * roomAround[i]!;
    const moveY = (chance(i, 2) * 2 - 1) * LOOSENESS * roomAround[i]!;
    const coveredWidth = Math.min(width, cellWidth + Math.abs(moveX) * 2);
    const coveredHeight = Math.min(height, cellHeight + Math.abs(moveY) * 2);
    // At the edge of the area it moves inwards only, so that nothing more than its corners hangs over.
    const centerX = clamp(cellX + cellWidth / 2 + moveX, x + coveredWidth / 2, x + width - coveredWidth / 2);
    const centerY = clamp(cellY + cellHeight / 2 + moveY, y + coveredHeight / 2, y + height - coveredHeight / 2);
    const turnedWidth = coveredWidth * Math.cos(turn) + coveredHeight * Math.sin(turn);
    const turnedHeight = coveredHeight * Math.cos(turn) + coveredWidth * Math.sin(turn);
    placements.set([centerX - turnedWidth / 2, centerY - turnedHeight / 2, turnedWidth, turnedHeight], i * 4);
    angles[i] = ((isClockwise ? turn : -turn) * 180) / Math.PI;
  }
  return { placements, angles };
}

function singlePrint(photo: Photo, x: number, y: number, width: number, height: number): { placements: Float32Array; angles: Float32Array } {
  if (!(width > 0 && height > 0)) return { placements: new Float32Array(4), angles: new Float32Array(1) };
  const own = cellRatio(photo, 1 / 3, 3);
  const ratio = clamp(width / height, own / MOST_CROP_ALONE, own * MOST_CROP_ALONE);
  const degrees = -(LEAST_TURN + MOST_TURN) / 2;
  const cos = Math.cos((degrees * Math.PI) / 180), sin = Math.abs(Math.sin((degrees * Math.PI) / 180));
  // For a height of 1, how much room it takes when it is turned.
  const tall = ALONE * Math.min(width / (ratio * cos + sin), height / (ratio * sin + cos));
  const wide = tall * ratio;
  return { placements: Float32Array.of(x + (width - wide) / 2, y + (height - tall) / 2, wide, tall), angles: Float32Array.of(degrees) };
}

/**
 * Columns of different widths with cells of different heights, so that photos of one shape do not line up like a grid.
 * `roomAround` is the least room in a cell and all that touch it: a photo that hangs over more could hide its neighbor.
 */
function unevenCells(
  photos: readonly Photo[], shape: number, x: number, y: number, width: number, height: number,
): { cells: Placements; roomAround: Float32Array } {
  const limited = photos.map((photo) => ({ ...photo, width: cellRatio(photo, 1 / 3, 3), height: 1 }));
  const { parts } = arrangeInPlaces(limited, (as) => masonryColumns(as, { kind: "masonry", columns: "auto" }, shape)) as Cut;
  const columns = parts.map((column) => (column as Cut).parts as number[]);
  const widths = parts.map((_, column) => about1(column, 4, UNEVEN_WIDTHS));
  const allWidths = widths.reduce((sum, each) => sum + each, 0);
  const uneven = parts.map((part, column) => {
    const { shares } = part as Cut;
    const photosHere = columns[column]!;
    // A shorter first photo and a taller last one, or the other way round, shift all between them like bricks.
    // Short columns do without: they do not look like a grid, and there it would cut large heads.
    const step = BRICK_STEP * (column % 2 ? 1 : -1);
    return cut(false, photosHere, shares.map((share, at) => {
      const photo = photosHere[at]!;
      const varied = share * about1(photo, 3, UNEVEN_HEIGHTS) * (1 + (shares.length < 4 ? 0 : at === 0 ? step : at === shares.length - 1 ? -step : 0));
      // The height that shows the whole photo.
      const whole = (widths[column]! / allWidths) * shape / limited[photo]!.width;
      return Math.max(varied, Math.min(share, whole * LEAST_HEIGHT));
    }));
  });
  const cells = placeSlices(cut(true, uneven, widths), photos.length, x, y, width, height, 0);
  const roomAround = new Float32Array(photos.length);
  /** The shortest side of a photo's cell, or less if the photo already loses height, so that less of it gets covered. */
  const room = (photo: number) => {
    const cellWidth = cells[photo * 4 + 2]!, cellHeight = cells[photo * 4 + 3]!;
    const lost = clamp(1 - (cellHeight / cellWidth) * limited[photo]!.width, SOME_LOST, MUCH_LOST) - SOME_LOST;
    return Math.min(cellWidth, cellHeight) * (1 - (1 - LEAST_ROOM) * (lost / (MUCH_LOST - SOME_LOST)));
  };
  columns.forEach((column, at) => {
    const around = [columns[at - 1] ?? [], column, columns[at + 1] ?? []].flat();
    for (const photo of column) {
      const top = cells[photo * 4 + 1]!, bottom = top + cells[photo * 4 + 3]!;
      const touching = around.filter((other) => cells[other * 4 + 1]! <= bottom * 1.0001 && (cells[other * 4 + 1]! + cells[other * 4 + 3]!) * 1.0001 >= top);
      roomAround[photo] = touching.reduce((least, other) => Math.min(least, room(other)), Infinity);
    }
  });
  return { cells, roomAround };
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
