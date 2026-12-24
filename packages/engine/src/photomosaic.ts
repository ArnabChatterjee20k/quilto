import type { CanvasSize } from "./collage.ts";
import { usableCanvasSide } from "./canvas-side.ts";
import { seededRandom } from "./mosaic.ts";
import { oklabFromSrgb } from "./oklab.ts";
import type { Rgb } from "./oklab.ts";
import type { Thumbnail } from "./photo-colors.ts";

/** A photo is compared with a cell in this many parts across and down, so a bright sky goes where the top of the cell is bright. */
const PARTS = 3;
const VALUES = PARTS * PARTS * 3;
/** A photo is used at most this many times as often as if all were used equally. More would show the same few again and again. */
const MOST_OVERUSE = 2;
/** How many cells there are from a photo to its next copy, at least: from 1, which is side by side, to 4. */
const cellsApart = (photoCount: number) => (photoCount < 4 ? 1 : photoCount < 50 ? 2 : photoCount < 150 ? 3 : 4);
/** Tries for each cell. With 2,400 cells it ended 4 to 15% above the least difference possible, measured on two pictures with 300 and 1,000 photos. */
const TRIES = 1000;
/** Enough for a face or a building. On a poster of 60 x 40 cm each photo is then a square centimeter. */
const FEWEST_CELLS = 2400;
/** With a cell for each photo and no more, those that fit nowhere stand out. */
const CELLS_PER_PHOTO = 1.5;
/** How far a photo's average color can be from its cell before half the likeness takes away more than half of that. Black and white are 1.7 apart. */
const CLOSE = 0.3;

export interface PhotomosaicGrid {
  readonly columns: number;
  readonly rows: number;
}

export interface PhotomosaicMatch extends PhotomosaicGrid {
  /** From `cellColors`, of the photo that all the others form. */
  readonly cells: Float32Array;
  /** From `cellColors` with one column and one row, one photo after the other. */
  readonly photos: Float32Array;
  /** The cell of each locked photo, by the photo's place in `photos`. */
  readonly lockedCells?: ReadonlyMap<number, number>;
  /** A whole number. Another seed gives another mosaic, the same seed always the same. */
  readonly seed: number;
}

/** Nearly square cells that fill the canvas: the same whether photos are wide or upright. */
export function photomosaicGrid(photoCount: number, canvas: CanvasSize): PhotomosaicGrid {
  const shape = usableCanvasSide(canvas.width) / usableCanvasSide(canvas.height) || 1;
  const cells = Math.max(FEWEST_CELLS, Math.ceil(photoCount * CELLS_PER_PHOTO));
  const columns = Math.min(cells, Math.max(1, Math.round(Math.sqrt(cells * shape))));
  return { columns, rows: Math.ceil(cells / columns) };
}

/**
 * The average colors of the parts of every cell, one cell after the other, row by row, as sRGB from 0 to 1. `area` is x, y,
 * width and height in the thumbnail's pixels, as from `coverCrop`. What is transparent counts as white.
 */
export function cellColors({ width, height, pixels }: Thumbnail, area: readonly [number, number, number, number], { columns, rows }: PhotomosaicGrid): Float32Array {
  const colors = new Float32Array(columns * rows * VALUES);
  const [left, top, partWidth, partHeight] = [area[0], area[1], area[2] / (columns * PARTS), area[3] / (rows * PARTS)];
  for (let at = 0; at < colors.length; at += 3) {
    const [cell, part] = [Math.floor(at / VALUES), (at % VALUES) / 3];
    const [fromX, toX] = pixelSpan(left + ((cell % columns) * PARTS + (part % PARTS)) * partWidth, partWidth, width);
    const [fromY, toY] = pixelSpan(top + (Math.floor(cell / columns) * PARTS + Math.floor(part / PARTS)) * partHeight, partHeight, height);
    let [red, green, blue] = [0, 0, 0];
    for (let y = fromY; y < toY; y++) {
      for (let pixel = (y * width + fromX) * 4; pixel < (y * width + toX) * 4; pixel += 4) {
        const alpha = pixels[pixel + 3]! / 255;
        const white = 255 * (1 - alpha);
        red += pixels[pixel]! * alpha + white;
        green += pixels[pixel + 1]! * alpha + white;
        blue += pixels[pixel + 2]! * alpha + white;
      }
    }
    const most = (toX - fromX) * (toY - fromY) * 255;
    colors.set([red / most, green / most, blue / most], at);
  }
  return colors;
}

/** Whole pixels, at least one. */
function pixelSpan(start: number, length: number, whole: number): [number, number] {
  const from = Math.min(whole - 1, Math.max(0, Math.round(start)));
  return [from, Math.min(whole, Math.max(from + 1, Math.round(start + length)))];
}

/**
 * Which photo goes in each cell, row by row, as its place in `photos`: the ones whose colors come close to the picture there.
 * Every photo is used at least once. With 4 photos or more none touches itself, not even at a corner, and with more photos copies are further
 * apart. Needs at least as many cells as photos.
 *
 * It starts from a mosaic that keeps to all this, and then swaps photos, or uses one more often and another less, wherever that comes
 * closer to the picture. The time depends on the cells only, not on how many photos there are.
 */
export function matchPhotomosaic({ columns, rows, cells: cellParts, photos, lockedCells = new Map(), seed }: PhotomosaicMatch): Int32Array {
  const cellCount = columns * rows;
  const photoCount = photos.length / VALUES;
  if (photoCount === 0) return new Int32Array(0);
  const cells = labOf(cellParts);
  const looks = labOf(photos);
  const random = seededRandom(seed);
  const chosen = firstMosaic(cells, looks, columns, rows, random);
  const uses = new Int32Array(photoCount);
  for (const photo of chosen) uses[photo]!++;
  const mostUses = Math.ceil((cellCount / photoCount) * MOST_OVERUSE);
  const isLocked = new Uint8Array(cellCount);

  const apart = cellsApart(photoCount);
  /** Whether the photo is too close to this cell. `except` is a cell that is about to get another photo. */
  const isNear = (photo: number, cell: number, except: number) => {
    const [column, row] = [cell % columns, Math.floor(cell / columns)];
    const [left, right] = [Math.max(0, column - apart + 1), Math.min(columns - 1, column + apart - 1)];
    for (let y = Math.max(0, row - apart + 1); y <= Math.min(rows - 1, row + apart - 1); y++) {
      for (let at = y * columns + left; at <= y * columns + right; at++) if (chosen[at] === photo && at !== cell && at !== except) return true;
    }
    return false;
  };
  const canSwap = (one: number, other: number) => !isNear(chosen[other]!, one, other) && !isNear(chosen[one]!, other, one);
  const swap = (one: number, other: number) => ([chosen[one], chosen[other]] = [chosen[other]!, chosen[one]!]);

  for (const [photo, cell] of lockedCells) {
    if (chosen[cell] === undefined || uses[photo] === undefined || isLocked[cell]) continue;
    if (chosen[cell] !== photo) swap(cell, chosen.findIndex((other, at) => other === photo && !isLocked[at]));
    isLocked[cell] = 1;
  }
  if (lockedCells.size > 0) {
    for (let cell = 0; cell < cellCount; cell++) {
      const photo = chosen[cell]!;
      if (isLocked[cell] || !isNear(photo, cell, cell)) continue;
      const other = chosen.findIndex((_, at) => !isLocked[at] && chosen[at] !== photo && canSwap(cell, at));
      if (other >= 0) {
        swap(cell, other);
        continue;
      }
      // Its other copy is near, so it is still used.
      const instead = uses.findIndex((_, at) => !isNear(at, cell, cell));
      if (instead < 0) continue;
      uses[photo]!--;
      uses[instead]!++;
      chosen[cell] = instead;
    }
  }

  const costs = Float64Array.from(chosen, (photo, cell) => distance(cells, cell, looks, photo));
  for (let round = 0; round < TRIES; round++) {
    for (let cell = 0; cell < cellCount; cell++) {
      if (isLocked[cell]) continue;
      const photo = chosen[cell]!;
      if (round % 2 === 0 && uses[photo]! > 1) {
        const other = Math.floor(random() * photoCount);
        if (uses[other]! >= mostUses || other === photo) continue;
        const cost = distance(cells, cell, looks, other);
        if (cost >= costs[cell]! || isNear(other, cell, cell)) continue;
        uses[photo]!--;
        uses[other]!++;
        chosen[cell] = other;
        costs[cell] = cost;
        continue;
      }
      const other = Math.floor(random() * cellCount);
      if (isLocked[other] || chosen[other] === photo) continue;
      const cost = distance(cells, cell, looks, chosen[other]!);
      const before = costs[cell]! + costs[other]!;
      if (cost >= before) continue;
      const otherCost = distance(cells, other, looks, photo);
      if (cost + otherCost >= before || !canSwap(cell, other)) continue;
      swap(cell, other);
      costs[cell] = cost;
      costs[other] = otherCost;
    }
  }
  return chosen;
}

/** Multiply every channel of a photo, then add the other as with the blend mode "screen": 1 - (1 - photo * multiply) * (1 - screen). */
export interface CellTint {
  readonly multiply: Rgb;
  readonly screen: Rgb;
}

/**
 * Brings a photo's average color closer to that of its cell: not at all with a likeness of 0, and all the way with 1.
 * The further off it is, the more it moves, so photos that suit their cell stay as they are. Nothing is cut off at black or white.
 */
export function cellTint(photo: Rgb, cell: Rgb, likeness: number): CellTint {
  const away = Math.hypot(...cell.map((channel, i) => channel - photo[i]!));
  const part = away > 0 && likeness > 0 ? away / (away + (CLOSE * (1 - Math.min(likeness, 1))) / likeness) : 0;
  const goal = photo.map((channel, i) => channel + (cell[i]! - channel) * part);
  return {
    multiply: photo.map((channel, i) => (goal[i]! < channel ? goal[i]! / channel : 1)) as unknown as Rgb,
    screen: photo.map((channel, i) => (goal[i]! > channel ? (goal[i]! - channel) / (1 - channel) : 0)) as unknown as Rgb,
  };
}

/** The average color of one photo or cell in what `cellColors` gives. */
export function averageColor(colors: Float32Array, at: number): Rgb {
  const sum: [number, number, number] = [0, 0, 0];
  for (let i = 0; i < VALUES; i++) sum[i % 3]! += colors[at * VALUES + i]! / (PARTS * PARTS);
  return sum;
}

/**
 * Every photo about equally often, dark ones in dark cells. Cells of one group are as far apart as copies of a photo have to be,
 * and each photo is in one group only.
 */
function firstMosaic(cells: Float32Array, looks: Float32Array, columns: number, rows: number, random: () => number): Int32Array {
  const photoCount = looks.length / VALUES;
  const groups: { readonly cells: number[]; readonly photos: number[] }[] = [];
  const apart = cellsApart(photoCount);
  for (let group = 0; group < apart * apart; group++) groups.push({ cells: [], photos: [] });
  for (let cell = 0; cell < columns * rows; cell++) groups[(Math.floor(cell / columns) % apart) * apart + ((cell % columns) % apart)]!.cells.push(cell);
  const order = Array.from({ length: photoCount }, (_, photo) => photo);
  for (let i = order.length - 1; i > 0; i--) {
    const other = Math.floor(random() * (i + 1));
    [order[i], order[other]] = [order[other]!, order[i]!];
  }
  // To the group with the most cells for each photo. So none gets more photos than it has cells.
  const room = ({ cells, photos }: (typeof groups)[number]) => cells.length / photos.length || 0;
  for (const photo of order) groups.reduce((most, group) => (room(group) > room(most) ? group : most)).photos.push(photo);
  const chosen = new Int32Array(columns * rows);
  for (const group of groups) {
    const photos = byLightness(group.photos, looks);
    byLightness(group.cells, cells).forEach((cell, i) => (chosen[cell] = photos[Math.floor((i * photos.length) / group.cells.length)]!));
  }
  return chosen;
}

function byLightness(of: readonly number[], colors: Float32Array): number[] {
  const lightness = new Map(of.map((at) => {
    let sum = 0;
    for (let i = 0; i < VALUES; i += 3) sum += colors[at * VALUES + i]!;
    return [at, sum] as const;
  }));
  return [...of].sort((one, other) => lightness.get(one)! - lightness.get(other)! || one - other);
}

function labOf(colors: Float32Array): Float32Array {
  const lab = new Float32Array(colors.length);
  for (let i = 0; i < colors.length; i += 3) lab.set(oklabFromSrgb(colors[i]!, colors[i + 1]!, colors[i + 2]!), i);
  return lab;
}

/** How far a photo is from a cell: squared, summed over the parts. */
function distance(cells: Float32Array, cell: number, looks: Float32Array, photo: number): number {
  let sum = 0;
  for (let i = 0, a = cell * VALUES, b = photo * VALUES; i < VALUES; i++) {
    const difference = cells[a + i]! - looks[b + i]!;
    sum += difference * difference;
  }
  return sum;
}
