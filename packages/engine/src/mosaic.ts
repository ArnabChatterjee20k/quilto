import type { MosaicLayout, Photo } from "./collage.ts";
import { balancedGroups, cellRatio, cut, placeSlices } from "./slices.ts";
import type { Cut, Slice } from "./slices.ts";

/** Photos are arranged in blocks this small: enough ways to cut one that some way nearly always fits. */
const SMALLEST_BLOCK = 4;
const LARGEST_BLOCK = 8;

/** A block that crops less than about this part is taken at once, so different seeds look different. */
const GOOD_CROP = 0.08;
const MOST_ATTEMPTS = 300;

/**
 * Up to this many photos, all ways to cut are looked at, and seeds next to each other choose different ones. The best
 * alone would make every seed the same, because few photos hardly ever fit well.
 */
const FEW = 5;
/** How much more than the best one a way may crop. Losing height counts more than losing width, because that cuts off heads. */
const MOST_WORSE = 0.45;
const HEIGHT_WEIGHT = 1.5;

/** Bands of blocks from top to bottom. `shape` is the canvas width over its height. */
export function mosaicBlocks(photos: readonly Photo[], layout: MosaicLayout, shape: number): Slice {
  const random = seededRandom(layout.seed);
  const ratios = photos.map((photo) => cellRatio(photo, 0.5, 3));
  if (photos.length <= FEW) return oneOfTheBest(ratios, shape, layout.seed);
  const sizes = blockSizes(photos.length, random);
  // With many photos, settle for a less perfect block sooner.
  const impatience = Math.max(0.002, photos.length / 200_000);

  const bandCount = Math.min(sizes.length, Math.max(1, Math.round(Math.sqrt(sizes.length / shape))));
  let block = 0;
  let photo = 0;
  const bandWeights: number[] = [];
  const bands = balancedGroups(sizes, bandCount).map((end) => {
    const bandSizes = sizes.slice(block, end);
    block = end;
    const bandPhotos = bandSizes.reduce((sum, size) => sum + size, 0);
    bandWeights.push(bandPhotos);
    const bandShape = (shape * photos.length) / bandPhotos;
    const blocks = bandSizes.map((size) => {
      photo += size;
      return bestBlock(ratios, photo - size, photo, (bandShape * size) / bandPhotos, impatience, random);
    });
    return cut(true, blocks, bandSizes);
  });
  return cut(false, bands, bandWeights);
}

function blockSizes(count: number, random: () => number): number[] {
  const sizes: number[] = [];
  while (count > LARGEST_BLOCK) {
    const size = SMALLEST_BLOCK + Math.floor(random() * (LARGEST_BLOCK - SMALLEST_BLOCK + 1));
    // Leaves enough for one more block.
    sizes.push(Math.min(count - SMALLEST_BLOCK, size));
    count -= sizes.at(-1)!;
  }
  sizes.push(count);
  return sizes;
}

/** Cuts a block in random ways until one crops little and has no tiny cells, or else keeps the best. */
function bestBlock(
  ratios: readonly number[], start: number, end: number, shape: number, impatience: number, random: () => number,
): Slice {
  let best: Slice = start;
  let bestCost = Infinity;
  for (let attempt = 0; attempt < MOST_ATTEMPTS && bestCost > GOOD_CROP + attempt * impatience; attempt++) {
    const block = randomBlock(ratios, start, end, shape, random);
    // Fitting the block to its place changes every cell's shape by this same factor.
    const crop = Math.abs(Math.log(block.ratio / shape));
    const smallest = block.smallest * (end - start);
    const cost = crop + Math.max(0, 0.4 - smallest) * 2;
    if (cost < bestCost) {
      best = block.slice;
      bestCost = cost;
    }
  }
  return best;
}

function oneOfTheBest(ratios: readonly number[], shape: number, seed: number): Slice {
  const found = new Map<string, { slice: Slice; cost: number }>();
  for (const { slice, ratio, smallest } of allBlocks(ratios, 0, ratios.length)) {
    // Above 1, cells are wider than their photos, which then lose height.
    const crop = Math.log(shape / ratio);
    const cost = (crop > 0 ? crop * HEIGHT_WEIGHT : -crop) + Math.max(0, 0.4 - smallest * ratios.length) * 2;
    // Photos in a row come out alike however the row was cut.
    const places = placeSlices(slice, ratios.length, 0, 0, 1, 1, 0).map((side) => Math.round(side * 100)).join();
    if (!(found.get(places)?.cost! <= cost)) found.set(places, { slice, cost });
  }
  const ways = [...found.values()].sort((one, other) => one.cost - other.cost);
  const good = ways.filter(({ cost }) => cost <= ways[0]!.cost + MOST_WORSE);
  return good[(seed >>> 0) % good.length]!.slice;
}

/** Every way to cut a rectangle for these photos in order, one cut after another. */
function allBlocks(ratios: readonly number[], start: number, end: number): Block[] {
  if (end - start === 1) return [{ slice: start, ratio: ratios[start]!, smallest: 1 }];
  const blocks: Block[] = [];
  for (let middle = start + 1; middle < end; middle++)
    for (const first of allBlocks(ratios, start, middle))
      for (const second of allBlocks(ratios, middle, end)) blocks.push(joined(true, first, second), joined(false, first, second));
  return blocks;
}

interface Block {
  readonly slice: Slice;
  /** Width over height when no photo in it is cropped. */
  readonly ratio: number;
  /** Area of its smallest cell, as a part of the block. */
  readonly smallest: number;
}

function randomBlock(ratios: readonly number[], start: number, end: number, shape: number, random: () => number): Block {
  if (end - start === 1) return { slice: start, ratio: ratios[start]!, smallest: 1 };
  const middle = start + 1 + Math.floor(random() * (end - start - 1));
  // Wide places are mostly cut side by side, tall ones mostly stacked.
  const across = random() * (1 + shape * shape) < shape * shape;
  const firstPart = (middle - start) / (end - start);
  const first = randomBlock(ratios, start, middle, across ? shape * firstPart : shape / firstPart, random);
  const second = randomBlock(ratios, middle, end, across ? shape * (1 - firstPart) : shape / (1 - firstPart), random);
  return joined(across, first, second);
}

function joined(across: boolean, first: Block, second: Block): Block {
  const weights = across ? [first.ratio, second.ratio] : [1 / first.ratio, 1 / second.ratio];
  const total = weights[0]! + weights[1]!;
  return {
    slice: cut(across, [first.slice, second.slice], weights),
    ratio: across ? total : 1 / total,
    smallest: Math.min((first.smallest * weights[0]!) / total, (second.smallest * weights[1]!) / total),
  };
}

/** Mulberry32: numbers from 0 up to 1 that depend only on the seed. */
function seededRandom(seed: number): () => number {
  let state = seed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}
