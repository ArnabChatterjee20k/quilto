import type { MosaicLayout, Photo, Placements } from "./collage.ts";
import { arrangeInPlaces, balancedGroups, cellRatio, cut, FIT, placeSlices } from "./slices.ts";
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
const MOST_WORSE = 0.25;
const HEIGHT_WEIGHT = 1.5;
/** Of an even share of the area, what each of so few photos gets at least. Someone chose every one of them to be seen. */
const SMALLEST_PART = 0.4;
/** Of each of so few photos. In the end that is up to half, because spacing and `arrangementShape` change the cells a little. */
const MOST_LOST = 0.47;

/** The same with swapped photos. Fitting the cells to them can make some of few photos tiny again, so those are evened out once more. */
export function mosaicInPlaces(photos: readonly Photo[], layout: MosaicLayout, shape: number): Slice {
  const fitted = (fit: number) => arrangeInPlaces(photos, (as) => mosaicBlocks(as, layout, shape), fit);
  if (photos.length > FEW || photos.every(({ placeShape }) => placeShape === undefined)) return fitted(FIT);
  const way = evenedWay(fitted(FIT), photos, shape);
  if (way.mostLost <= MOST_LOST) return way.slice;
  // Better a photo a little beside its new place than one with less than half left.
  const closer = evenedWay(fitted(1), photos, shape);
  return (closer.mostLost < way.mostLost ? closer : way).slice;
}

/** Bands of blocks from top to bottom. `shape` is the canvas width over its height. */
function mosaicBlocks(photos: readonly Photo[], layout: MosaicLayout, shape: number): Slice {
  const random = seededRandom(layout.seed);
  const ratios = photos.map((photo) => cellRatio(photo, 0.5, 3));
  if (photos.length <= FEW) return oneOfTheBest(photos, ratios, shape, layout.seed);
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

function oneOfTheBest(photos: readonly Photo[], ratios: readonly number[], shape: number, seed: number): Slice {
  const found = new Map<string, Way>();
  for (const { slice } of allBlocks(ratios, 0, ratios.length)) {
    const way = evenedWay(slice, photos, shape);
    // Other cuts can give the same cells, as in two rows of two.
    const places = way.cells.map((side) => Math.round(side * 100)).join();
    if (!(found.get(places)?.cost! <= way.cost)) found.set(places, way);
  }
  let ways = [...found.values()].sort((one, other) => one.cost - other.cost);
  const leastLost = Math.min(...ways.map(({ mostLost }) => mostLost));
  // Where not every photo can keep its half, or not without tiny ones, cropping less comes first.
  ways = ways.filter(({ mostLost }) => mostLost <= Math.max(MOST_LOST, leastLost));
  if (ways.some(({ hasTiny }) => !hasTiny)) ways = ways.filter(({ hasTiny }) => !hasTiny);
  const good = ways.filter(({ cost }) => cost <= ways[0]!.cost + MOST_WORSE);
  return good[(seed >>> 0) % good.length]!.slice;
}

interface Way {
  readonly slice: Slice;
  /** In a square with sides of 1. */
  readonly cells: Placements;
  /** How far the cells' shapes are from their photos', and how tiny the smallest is. */
  readonly cost: number;
  /** The part that is cut off the photo that loses most. */
  readonly mostLost: number;
  readonly hasTiny: boolean;
}

/** Evens out the cells no more than it takes to give each one its `SMALLEST_PART`, and not where that would crop a photo by more than `MOST_LOST`. */
function evenedWay(slice: Slice, photos: readonly Photo[], shape: number): Way {
  const steps = [evenedOut(slice, 0)];
  // At the last one, all cells are equally large.
  while (steps.length <= 10 && steps.at(-1)!.smallest * photos.length < SMALLEST_PART) steps.push(evenedOut(slice, steps.length / 10));
  let best = wayOf(steps.at(-1)!, photos, shape);
  // Less even crops less. The first step that crops little enough has the largest small cells.
  for (let step = steps.length - 2; step >= 0 && best.mostLost > MOST_LOST; step--) {
    const way = wayOf(steps[step]!, photos, shape);
    if (way.mostLost < best.mostLost) best = way;
  }
  return best;
}

function wayOf({ slice, smallest: part }: { slice: Slice; smallest: number }, photos: readonly Photo[], shape: number): Way {
  const count = photos.length;
  const cells = placeSlices(slice, count, 0, 0, 1, 1, 0);
  const smallest = part * count;
  let [cost, mostLost] = [Math.max(0, SMALLEST_PART - smallest) * 2, 0];
  photos.forEach((photo, i) => {
    // Above 0, the photo loses height.
    const crop = Math.log((shape * cells[i * 4 + 2]!) / cells[i * 4 + 3]! / cellRatio(photo, 1 / 3, 3));
    cost += (crop > 0 ? crop * HEIGHT_WEIGHT : -crop) / count;
    mostLost = Math.max(mostLost, 1 - Math.exp(-Math.abs(crop)));
  });
  return { slice, cells, cost, mostLost, hasTiny: smallest < SMALLEST_PART };
}

/** With an evenness of 0 the slices stay as they are, with 1 each photo gets the same area. `smallest` is a part of the whole area. */
function evenedOut(slice: Slice, evenness: number): { slice: Slice; count: number; smallest: number } {
  if (typeof slice === "number") return { slice, count: 1, smallest: 1 };
  const parts = slice.parts.map((part) => evenedOut(part, evenness));
  const count = parts.reduce((sum, part) => sum + part.count, 0);
  const evened = cut(slice.across, parts.map((part) => part.slice), slice.shares.map((share, i) => share ** (1 - evenness) * (parts[i]!.count / count) ** evenness));
  return { slice: evened, count, smallest: Math.min(...parts.map((part, i) => part.smallest * evened.shares[i]!)) };
}

/** Every way to cut a rectangle for these photos in order, one cut after another. */
function allBlocks(ratios: readonly number[], start: number, end: number): Block[] {
  if (end - start === 1) return [{ slice: start, ratio: ratios[start]!, smallest: 1 }];
  const blocks: Block[] = [];
  for (let middle = start + 1; middle < end; middle++)
    for (const first of allBlocks(ratios, start, middle))
      for (const second of allBlocks(ratios, middle, end))
        // Three in a row come out alike whichever cut is first, so only one of those ways is taken.
        for (const across of [true, false]) if (typeof first.slice === "number" || first.slice.across !== across) blocks.push(joined(across, first, second));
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
export function seededRandom(seed: number): () => number {
  let state = seed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}
