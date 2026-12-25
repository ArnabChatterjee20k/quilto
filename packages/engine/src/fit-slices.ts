import type { Photo } from "./collage.ts";
import { cellRatio } from "./slices.ts";
import type { Slice } from "./slices.ts";

/** What the photos of an arrangement should be like once it is fitted. The first `count` photos are the large ones. */
export interface Wanted {
  readonly count: number;
  /** Width over height of the space for them. */
  readonly shape: number;
  /** The part of it that each large photo should have. */
  readonly large: number;
  /** How much it counts that the others are alike in size. */
  readonly alike: number;
}

export interface Fitted {
  readonly slice: Slice;
  /** The lower, the better. */
  readonly cost: number;
}

/** What a photo may lose of its width or height, and what is aimed at, so that the result is safely below. */
export const MOST_LOST = 0.32;
const AIMED_CUT = -Math.log(1 - 0.29);
/** How many times the area of every other one a large photo should have. */
const STANDS_OUT = 1.6;
const ROUNDS = 60;


const beyond = (value: number): number => Math.max(0, value);

/** The same arrangement with the cuts moved, so that no photo loses much and the large ones get the wanted size. */
export function fitSlices(slice: Slice, photos: readonly Photo[], { count, shape, large, alike }: Wanted): Fitted {
  // Every part of every cut, each before the ones within it.
  const parents: number[] = [], across: boolean[] = [], photoOf: number[] = [], logs: number[] = [], firsts: number[] = [], cutOf: number[] = [];
  const visit = (slice: Slice, parent: number): void => {
    if (typeof slice === "number") {
      if (parent >= 0) photoOf[parent] = slice;
      return;
    }
    const first = parents.length, own = firsts.length;
    firsts.push(first);
    slice.parts.forEach((_, i) => {
      parents.push(parent);
      across.push(slice.across);
      photoOf.push(-1);
      cutOf.push(own);
      logs.push(Math.log(slice.shares[i]!));
    });
    slice.parts.forEach((part, i) => visit(part, first + i));
  };
  visit(slice, -1);
  const size = parents.length;
  const lengthsOf: number[] = firsts.map((first, i) => cutOf.filter((own) => own === i).length + first);
  const ratios = Float64Array.from(photos, (photo) => Math.log(cellRatio(photo, 0.4, 4)));
  const others = photos.length - count;
  const wantedLarge = Math.log(large), usualOther = Math.log((1 - Math.min(0.9, large * count)) / others), mostOther = wantedLarge - Math.log(STANDS_OUT);

  const shares = Float64Array.from(logs), widths = new Float64Array(size), heights = new Float64Array(size), pull = new Float64Array(size), speed = new Float64Array(size), force = new Float64Array(size);
  const normalize = (): void => {
    for (let own = 0; own < firsts.length; own++) {
      let total = 0;
      for (let i = firsts[own]!; i < lengthsOf[own]!; i++) total += Math.exp(shares[i]!);
      const log = Math.log(total);
      for (let i = firsts[own]!; i < lengthsOf[own]!; i++) shares[i]! -= log;
    }
  };
  let cost = 0;
  const measure = (): void => {
    cost = 0;
    pull.fill(0);
    force.fill(0);
    for (let i = 0; i < size; i++) {
      const parent = parents[i]!;
      const width = parent < 0 ? Math.log(shape) : widths[parent]!, height = parent < 0 ? 0 : heights[parent]!;
      widths[i] = across[i] ? width + shares[i]! : width;
      heights[i] = across[i] ? height : height + shares[i]!;
    }
    for (let i = size - 1; i >= 0; i--) {
      const photo = photoOf[i]!;
      if (photo >= 0) {
        const cut = widths[i]! - heights[i]! - ratios[photo]!, area = widths[i]! + heights[i]! - Math.log(shape);
        const tooCut = beyond(Math.abs(cut) - AIMED_CUT);
        // Losing height counts more, because that cuts off heads.
        const weight = (cut > 0 ? 1.5 : 1) * (photo < count ? 2 : 1);
        cost += cut * cut * weight + tooCut * tooCut * 200;
        let byRatio = 2 * cut * weight + 400 * tooCut * Math.sign(cut), byArea: number;
        if (photo < count) {
          const off = area - wantedLarge, weight = off < 0 ? 40 : 6;
          cost += off * off * weight;
          byArea = 2 * off * weight;
        } else {
          const off = area - usualOther, tooLarge = beyond(area - mostOther);
          cost += off * off * alike + tooLarge * tooLarge * 60;
          byArea = 2 * alike * off + 120 * tooLarge;
        }
        pull[i]! += byArea; // By how much more its length costs, whichever way it is cut.
        force[i]! += byRatio;
      }
      const parent = parents[i]!;
      if (parent >= 0) {
        pull[parent]! += pull[i]!;
        force[parent]! += force[i]!;
      }
    }
  };
  let best = Float64Array.from(shares), least = Infinity;
  const mean = new Float64Array(size), spread = new Float64Array(size);
  for (let round = 1; round <= ROUNDS; round++) {
    measure();
    if (cost < least) [best, least] = [Float64Array.from(shares), cost];
    for (let own = 0; own < firsts.length; own++) {
      let total = 0;
      for (let i = firsts[own]!; i < lengthsOf[own]!; i++) total += speed[i] = pull[i]! + (across[i] ? force[i]! : -force[i]!);
      for (let i = firsts[own]!; i < lengthsOf[own]!; i++) {
        const slope = speed[i]! - Math.exp(shares[i]!) * total;
        mean[i] = 0.8 * mean[i]! + 0.2 * slope;
        spread[i] = 0.95 * spread[i]! + 0.05 * slope * slope;
        shares[i]! -= ((0.06 * (1 - round / (ROUNDS + 1)) + 0.002) * mean[i]!) / (1 - 0.8 ** round) / (Math.sqrt(spread[i]! / (1 - 0.95 ** round)) + 1e-6);
      }
    }
    normalize();
  }
  let next = 0;
  const rebuilt = (slice: Slice): Slice => {
    if (typeof slice === "number") return slice;
    const first = next;
    next += slice.parts.length;
    return { ...slice, shares: slice.parts.map((_, i) => Math.exp(best[first + i]!)), parts: slice.parts.map(rebuilt) };
  };
  return { slice: rebuilt(slice), cost: least };
}
