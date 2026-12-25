import type { CanvasSize, TilePlacements } from "./collage.ts";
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
/**
 * How many cells there are from a photo to its next copy, at least: from 1, which is side by side, to 4. In a smooth picture, where
 * few of the photos have the right colors, this can cost over half of the likeness, but copies side by side are worse.
 */
const cellsApart = (photoCount: number) => (photoCount < 4 ? 1 : photoCount < 50 ? 2 : photoCount < 150 ? 3 : 4);
/** The same for photos that look alike: they don't touch, not even at a corner. Further apart, a long series would find no room. */
const ALIKE_APART = 2;
/** Cells that a photo beside one like it can go to. */
const PARTING_TRIES = 100;
/**
 * From about so many photos on, others that suit a cell are nearly as good, and those that look alike hardly ever touch. With fewer, the picture
 * would get much rougher: 60 photos, 35 of them in long series, were a tenth further from a portrait than without keeping any apart.
 */
const ENOUGH_TO_PART = 140;
/** What it counts that a photo touches one like it, as `distance`, where the picture has to be clear. Elsewhere it is 1. */
const TOUCHING_WHERE_CLEAR = 0.15;
/** Tries for each cell. With 2,400 cells it ended 4 to 15% above the least difference possible without a distance between copies, measured on two pictures with 300 and 1,000 photos. */
const TRIES = 1000;
/**
 * Pairs of a new photo and a cell that it suits better, at most, to mend a mosaic. With 5,000 photos there can be millions. Then
 * all is matched anew in less time, and closer to the picture.
 */
const MOST_PAIRS = 1_000_000;
/** One in so many new photos is enough to tell about how many pairs there are. */
const PAIRS_SAMPLE = 16;
/** Enough for a face or a building. On a poster of 60 x 40 cm each photo is then a square centimeter. */
const FEWEST_CELLS = 2400;
/** With a cell for each photo and no more, those that fit nowhere stand out. */
const CELLS_PER_PHOTO = 1.5;
/** The number of cells grows in steps of so much, so that one more photo hardly ever gives another grid. */
const CELLS_STEP = 1.1;
/** How far a photo's average color can be from its cell before half the likeness takes away more than half of that. Black and white are 1.7 apart. */
const CLOSE = 0.3;

export interface PhotomosaicGrid {
  readonly columns: number;
  readonly rows: number;
}

/** Part of a canvas, in its pixels. */
export interface Area extends CanvasSize {
  readonly x: number;
  readonly y: number;
}

export interface PhotomosaicMatch extends PhotomosaicGrid {
  /** From `cellColors`, of the photo that all the others form. */
  readonly cells: Float32Array;
  /** From `cellColors` with one column and one row, one photo after the other. */
  readonly photos: Float32Array;
  /** The cell of each locked photo, by the photo's place in `photos`. */
  readonly lockedCells?: ReadonlyMap<number, number>;
  /** For each photo, the places in `photos` of others that look like it. They are kept from touching too, unless with few photos the picture would suffer. */
  readonly alike?: readonly (ReadonlySet<number> | undefined)[];
  /** Cells where the picture matters most, such as a face. There, photos that look alike may rather touch. */
  readonly clearCells?: ReadonlySet<number>;
  /** A whole number. Another seed gives another mosaic, the same seed always the same. */
  readonly seed: number;
  /**
   * The photo that each cell had before some were added or removed, with -1 for those that are gone. Then only what has to change does:
   * new photos take the place of copies that they suit better, up to as often as any is used, or of photos that are gone. All is matched anew only
   * if copies would be too close otherwise, or where that is quicker because very many new photos suit the picture better. Without new or missing photos nothing changes.
   */
  readonly before?: Int32Array;
}

/** Nearly square cells that fill the area: the same whether photos are wide or upright. */
export function photomosaicGrid(photoCount: number, area: CanvasSize): PhotomosaicGrid {
  const shape = usableCanvasSide(area.width) / usableCanvasSide(area.height) || 1;
  const steps = Math.max(0, Math.ceil(Math.log((photoCount * CELLS_PER_PHOTO) / FEWEST_CELLS) / Math.log(CELLS_STEP)));
  const cells = Math.ceil(FEWEST_CELLS * CELLS_STEP ** steps);
  const columns = Math.min(cells, Math.max(1, Math.round(Math.sqrt(cells * shape))));
  return { columns, rows: Math.ceil(cells / columns) };
}

/** Fills the cells of an area, row by row. `cells` has the place in `photoIds` of the photo in each. A gap that is wider than the photos shrinks. */
export function placePhotomosaic(photoIds: readonly string[], cells: Int32Array, { columns, rows }: PhotomosaicGrid, area: Area, gap: number): TilePlacements {
  const usedGap = Math.min(gap, area.width / (columns * 2 - 1), area.height / (rows * 2 - 1));
  const [width, height] = [(area.width - usedGap * (columns - 1)) / columns, (area.height - usedGap * (rows - 1)) / rows];
  const placements = new Float32Array(cells.length * 4);
  cells.forEach((_, cell) => placements.set([area.x + (cell % columns) * (width + usedGap), area.y + Math.floor(cell / columns) * (height + usedGap), width, height], cell * 4));
  return { photoIds: Array.from(cells, (photo) => photoIds[photo]!), placements, angles: new Float32Array(cells.length) };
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
 * apart. Only locks can bring copies closer, with so few photos that no other fits: with 4 to 6 they can then touch. Needs at least as many
 * cells as photos.
 *
 * It starts from a mosaic that keeps to all this, and then swaps photos, or uses one more often and another less, wherever that comes
 * closer to the picture. The time depends on the cells only, not on how many photos there are.
 */
export function matchPhotomosaic({ columns, rows, cells: cellParts, photos, lockedCells = new Map(), seed, before, alike = [], clearCells }: PhotomosaicMatch): Int32Array {
  const cellCount = columns * rows;
  const photoCount = photos.length / VALUES;
  if (photoCount === 0) return new Int32Array(0);
  const cells = labOf(cellParts);
  const looks = labOf(photos);
  const random = seededRandom(seed);
  const apart = cellsApart(photoCount);
  /** What it costs, as `distance`, that a photo in this cell touches others like it. */
  const touchingCost = (chosen: Int32Array, photo: number, cell: number, except: number) => (alike[photo]
    ? copiesNear(chosen, columns, ALIKE_APART, alike[photo], cell, except) * (photoCount / ENOUGH_TO_PART) ** 3 * (clearCells?.has(cell) ? TOUCHING_WHERE_CLEAR : 1) : 0);
  const mended = before?.length === cellCount ? mendedMosaic(before, cells, looks, columns, apart, new Set(lockedCells.values()), touchingCost) : undefined;
  const chosen = mended ?? firstMosaic(cells, looks, columns, rows, random);
  const uses = new Int32Array(photoCount);
  for (const photo of chosen) uses[photo]!++;
  const mostUses = Math.ceil((cellCount / photoCount) * MOST_OVERUSE);
  const isLocked = new Uint8Array(cellCount);

  const isNear = (photo: number, cell: number, except: number) => copiesNear(chosen, columns, apart, photo, cell, except, 1) > 0;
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

  if (mended) return chosen;

  const costs = Float64Array.from(chosen, (photo, cell) => distance(cells, cell, looks, photo));
  /** How much more the cell's photo would cost by touching others like it, if this one came there. */
  const moreTouching = (photo: number, cell: number, except: number) => touchingCost(chosen, photo, cell, except) - touchingCost(chosen, chosen[cell]!, cell, except);

  /** Photos that look alike and touch are parted first, because the swaps below all bring colors closer. */
  for (let cell = 0; cell < cellCount; cell++) {
    if (isLocked[cell]) continue;
    const touching = touchingCost(chosen, chosen[cell]!, cell, cell);
    if (touching === 0) continue;
    let [best, least] = [-1, costs[cell]! + touching];
    for (let i = 0; i < PARTING_TRIES; i++) {
      const other = Math.floor(random() * cellCount);
      const photo = chosen[other]!;
      if (isLocked[other] || photo === chosen[cell] || alike[chosen[cell]!]!.has(photo)) continue;
      const cost = distance(cells, cell, looks, photo) + distance(cells, other, looks, chosen[cell]!) - costs[other]!;
      if (cost < least && canSwap(cell, other) && touchingCost(chosen, photo, cell, other) === 0 && touchingCost(chosen, chosen[cell]!, other, cell) === 0) [best, least] = [other, cost];
    }
    if (best < 0) continue;
    swap(cell, best);
    for (const at of [cell, best]) costs[at] = distance(cells, at, looks, chosen[at]!);
  }

  for (let round = 0; round < TRIES; round++) {
    for (let cell = 0; cell < cellCount; cell++) {
      if (isLocked[cell]) continue;
      const photo = chosen[cell]!;
      if (round % 2 === 0 && uses[photo]! > 1) {
        const other = Math.floor(random() * photoCount);
        if (uses[other]! >= mostUses || other === photo) continue;
        const cost = distance(cells, cell, looks, other);
        if (cost >= costs[cell]! || isNear(other, cell, cell) || cost + moreTouching(other, cell, cell) >= costs[cell]!) continue;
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
      if (cost + otherCost + moreTouching(photo, other, cell) + moreTouching(chosen[other]!, cell, other) >= before) continue;
      swap(cell, other);
      costs[cell] = cost;
      costs[other] = otherCost;
    }
  }
  return chosen;
}

/** How many copies of the photo, or how many of these photos, are too close to this cell, counted up to `most`. `except` is a cell that is about to get another photo. */
function copiesNear(chosen: Int32Array, columns: number, apart: number, photo: number | ReadonlySet<number>, cell: number, except: number, most = Infinity): number {
  const [column, row] = [cell % columns, Math.floor(cell / columns)];
  const [left, right] = [Math.max(0, column - apart + 1), Math.min(columns - 1, column + apart - 1)];
  let count = 0;
  for (let y = Math.max(0, row - apart + 1); y <= Math.min(chosen.length / columns - 1, row + apart - 1); y++) {
    for (let at = y * columns + left; at <= y * columns + right; at++) {
      if (at !== cell && at !== except && (typeof photo === "number" ? chosen[at] === photo : photo.has(chosen[at]!)) && ++count === most) return count;
    }
  }
  return count;
}

/** The mosaic from before with every photo of now. Undefined if copies are too close in it, if mending it would take longer than matching all anew, or a photo is there far more often than it should be. */
function mendedMosaic(before: Int32Array, cells: Float32Array, looks: Float32Array, columns: number, apart: number, lockedCells: ReadonlySet<number>, touchingCost: (chosen: Int32Array, photo: number, cell: number, except: number) => number): Int32Array | undefined {
  const photoCount = looks.length / VALUES;
  const chosen = Int32Array.from(before, (photo) => (photo >= 0 && photo < photoCount ? photo : -1));
  const uses = new Int32Array(photoCount);
  for (const photo of chosen) if (photo >= 0) uses[photo]!++;
  const added = [...uses.keys()].filter((photo) => uses[photo] === 0);
  let emptyCount = chosen.filter((photo) => photo < 0).length;
  if (added.length === 0 && emptyCount === 0) return chosen;
  const costs = Float64Array.from(chosen, (photo, cell) => (photo < 0 ? 0 : distance(cells, cell, looks, photo)));
  let sampledPairs = 0;
  for (let i = 0; i < added.length; i += PAIRS_SAMPLE) {
    for (let cell = 0; cell < chosen.length; cell++) if (distance(cells, cell, looks, added[i]!, costs[cell]) < costs[cell]!) sampledPairs++;
  }
  if (sampledPairs * PAIRS_SAMPLE > MOST_PAIRS) return undefined;
  const put = (photo: number, cell: number) => {
    if (chosen[cell]! >= 0) uses[chosen[cell]!]!--;
    else emptyCount--;
    uses[photo]!++;
    chosen[cell] = photo;
    costs[cell] = distance(cells, cell, looks, photo);
  };
  for (const photo of added) {
    let [best, least] = [-1, Infinity];
    const mustFill = emptyCount > 0;
    for (let cell = 0; cell < chosen.length; cell++) {
      const there = chosen[cell]!;
      if (mustFill ? there >= 0 : uses[there]! < 2 || lockedCells.has(cell)) continue;
      const worse = distance(cells, cell, looks, photo, least + costs[cell]!) - costs[cell]!;
      if (worse >= least) continue;
      const cost = worse + touchingCost(chosen, photo, cell, cell);
      if (cost < least) [best, least] = [cell, cost];
    }
    if (best < 0) return undefined;
    put(photo, best);
  }
  const mostUses = Math.ceil((chosen.length / photoCount) * MOST_OVERUSE);
  for (let cell = 0; cell < chosen.length && emptyCount > 0; cell++) {
    if (chosen[cell]! >= 0) continue;
    let [best, least] = [-1, Infinity];
    for (let photo = 0; photo < photoCount; photo++) {
      if (uses[photo]! >= mostUses) continue;
      let cost = distance(cells, cell, looks, photo);
      if (cost >= least || copiesNear(chosen, columns, apart, photo, cell, cell, 1) > 0) continue;
      cost += touchingCost(chosen, photo, cell, cell);
      if (cost < least) [best, least] = [photo, cost];
    }
    if (best < 0) return undefined;
    put(best, cell);
  }

  // More cells for the new photos, as often as any may be used, so that they are seen as much as those from before. Only where they come closer to the picture.
  const closer: { readonly photo: number; readonly cell: number; readonly by: number }[] = [];
  for (const photo of added) {
    for (let cell = 0; cell < chosen.length; cell++) {
      if (uses[chosen[cell]!]! < 2 || lockedCells.has(cell)) continue;
      const by = costs[cell]! - distance(cells, cell, looks, photo, costs[cell]);
      if (by > 0) closer.push({ photo, cell, by });
    }
  }
  closer.sort((one, other) => other.by - one.by);
  const isTaken = new Uint8Array(chosen.length); // By a new photo that suits it better.
  for (const { photo, cell, by } of closer) {
    const there = chosen[cell]!;
    if (isTaken[cell] || uses[photo]! >= mostUses || uses[there]! < 2 || copiesNear(chosen, columns, apart, photo, cell, cell, 1) > 0) continue;
    if (touchingCost(chosen, photo, cell, cell) - touchingCost(chosen, there, cell, cell) >= by) continue;
    put(photo, cell);
    isTaken[cell] = 1;
  }

  // After many photos came in small groups, the first ones would be nearly everywhere.
  if (added.length > 0 && uses.some((count) => count > mostUses * 2)) return undefined;
  return chosen.some((photo, cell) => copiesNear(chosen, columns, apart, photo, cell, cell, 1) > 0) ? undefined : chosen;
}

/** Multiply every channel of a photo, then add the other as with the blend mode "screen": 1 - (1 - photo * multiply) * (1 - screen). */
export interface CellTint {
  readonly multiply: Rgb;
  readonly screen: Rgb;
}

/** For a tile in `TilePlacements`: what to multiply by and what to add, both red, green and blue. */
export const FLOATS_PER_TINT = 6;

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

/** Colors that are missing count as medium grey, because no photo would be closer or further than another with them. */
function labOf(colors: Float32Array): Float32Array {
  const lab = new Float32Array(colors.length);
  const known = (color: number) => (Number.isFinite(color) ? color : 0.5);
  for (let i = 0; i < colors.length; i += 3) lab.set(oklabFromSrgb(known(colors[i]!), known(colors[i + 1]!), known(colors[i + 2]!)), i);
  return lab;
}

/** How far a photo is from a cell: squared, summed over the parts. From `most` on it only says that it is that far, which is faster. */
function distance(cells: Float32Array, cell: number, looks: Float32Array, photo: number, most = Infinity): number {
  let sum = 0;
  for (let i = 0, a = cell * VALUES, b = photo * VALUES; i < VALUES && sum < most; i++) {
    const difference = cells[a + i]! - looks[b + i]!;
    sum += difference * difference;
  }
  return sum;
}
