import type { Photo } from "./collage.ts";
import { cellRatio } from "./slices.ts";
import type { Slice } from "./slices.ts";

/** What an arrangement should be like once it is fitted. The first `count` photos are the large ones. */
export interface Wanted {
  readonly count: number;
  /** Width over height of the space for the photos. */
  readonly shape: number;
  /** The part of it that each large photo should have. */
  readonly large: number;
  /** From 0 to 1: how much it counts that no large photo gets too large, and that the others are alike in size. */
  readonly alike: number;
}

export interface Fitted {
  readonly slice: Slice;
  /** The lower, the better. */
  readonly cost: number;
}

/** The part of its width or height that no photo should lose more than, and the one that is aimed at, to be safely below. */
export const MOST_LOST = 0.32;
const AIMED_AT = 0.29;
/** How many times the area of every other one a large photo should have. */
const STANDS_OUT = 1.6;
/** After this many, more change nothing that can be seen. */
const ROUNDS = 60;

/**
 * The same arrangement with its cuts moved, so that no photo loses much and the large ones get the wanted size.
 *
 * It goes downhill in small steps, each as long as Adam (a common way to do that) would make it. With logarithms, a
 * photo's shape and area are only sums of the shares above it, so one pass down and one up give the way for all of them.
 */
export function fitSlices(slice: Slice, photos: readonly Photo[], { count, shape, large, alike }: Wanted): Fitted {
  // One entry for every part of every cut. Those within a part come after it.
  const parents: number[] = [], across: boolean[] = [], photoOf: number[] = [], start: number[] = [];
  /** Where the parts of each cut begin and end. */
  const cuts: { readonly from: number; readonly to: number }[] = [];
  const visit = (slice: Slice, parent: number): void => {
    if (typeof slice === "number") {
      if (parent >= 0) photoOf[parent] = slice;
      return;
    }
    const from = parents.length;
    cuts.push({ from, to: from + slice.parts.length });
    for (const share of slice.shares) {
      parents.push(parent);
      across.push(slice.across);
      photoOf.push(-1);
      start.push(Math.log(share));
    }
    slice.parts.forEach((part, i) => visit(part, from + i));
  };
  visit(slice, -1);

  const ratios = photos.map((photo) => Math.log(cellRatio(photo, 0.4, 4)));
  const canvas = Math.log(shape), aimedAt = -Math.log(1 - AIMED_AT);
  const wantedLarge = Math.log(large), mostOther = wantedLarge - Math.log(STANDS_OUT);
  const usualOther = Math.log((1 - Math.min(0.9, large * count)) / (photos.length - count));

  // All are logarithms.
  const numbers = () => new Float64Array(parents.length);
  const shares = Float64Array.from(start), widths = numbers(), heights = numbers();
  /** How fast the cost grows with the width over height, and with the area, of everything in a part. */
  const byRatio = numbers(), byArea = numbers();
  const slopes = numbers(), means = numbers(), squares = numbers();

  /** Also finds the slopes. */
  const costNow = (): number => {
    let cost = 0;
    byRatio.fill(0);
    byArea.fill(0);
    for (let i = 0; i < parents.length; i++) {
      const parent = parents[i]!;
      const width = parent < 0 ? canvas : widths[parent]!, height = parent < 0 ? 0 : heights[parent]!;
      widths[i] = across[i] ? width + shares[i]! : width;
      heights[i] = across[i] ? height : height + shares[i]!;
    }
    for (let i = parents.length - 1; i >= 0; i--) {
      const photo = photoOf[i]!, parent = parents[i]!;
      if (photo >= 0) {
        const cut = widths[i]! - heights[i]! - ratios[photo]!, tooCut = Math.max(0, Math.abs(cut) - aimedAt);
        // Losing height counts more, because that is what cuts off heads.
        const weight = (cut > 0 ? 1.5 : 1) * (photo < count ? 2 : 1);
        cost += cut * cut * weight + tooCut * tooCut * 200;
        byRatio[i] = 2 * cut * weight + 400 * tooCut * Math.sign(cut);
        const area = widths[i]! + heights[i]! - canvas;
        if (photo < count) {
          const off = area - wantedLarge, weight = off < 0 ? 40 : 40 * alike;
          cost += off * off * weight;
          byArea[i] = 2 * off * weight;
        } else {
          const off = area - usualOther, tooLarge = Math.max(0, area - mostOther);
          cost += off * off * alike + tooLarge * tooLarge * 60;
          byArea[i] = 2 * off * alike + 120 * tooLarge;
        }
      }
      if (parent >= 0) {
        byRatio[parent]! += byRatio[i]!;
        byArea[parent]! += byArea[i]!;
      }
    }
    return cost;
  };

  let best = shares.slice(), least = Infinity;
  for (let round = 1; round <= ROUNDS; round++) {
    const cost = costNow();
    if (cost < least) [best, least] = [shares.slice(), cost];
    const step = 0.06 * (1 - round / (ROUNDS + 1)) + 0.002;
    const meansAreNow = 1 - 0.8 ** round, squaresAreNow = 1 - 0.95 ** round; // They begin at 0.
    for (const { from, to } of cuts) {
      let slope = 0, total = 0;
      for (let i = from; i < to; i++) slope += slopes[i] = byArea[i]! + (across[i] ? byRatio[i]! : -byRatio[i]!);
      for (let i = from; i < to; i++) {
        // What one part gets, the others lose.
        const own = slopes[i]! - Math.exp(shares[i]!) * slope;
        const mean = means[i] = 0.8 * means[i]! + 0.2 * own;
        const square = squares[i] = 0.95 * squares[i]! + 0.05 * own * own;
        const share = shares[i] = shares[i]! - (step * mean) / meansAreNow / (Math.sqrt(square / squaresAreNow) + 1e-6);
        total += Math.exp(share);
      }
      const all = Math.log(total);
      for (let i = from; i < to; i++) shares[i]! -= all;
    }
  }

  let next = 0;
  const fitted = (slice: Slice): Slice => {
    if (typeof slice === "number") return slice;
    const { from, to } = cuts[next++]!;
    return { across: slice.across, parts: slice.parts.map(fitted), shares: Array.from(best.subarray(from, to), Math.exp) };
  };
  return { slice: fitted(slice), cost: least };
}
