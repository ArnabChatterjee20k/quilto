import { cut } from "./slices.ts";
import type { Slice } from "./slices.ts";

/** A rectangle of whole photos from `start` to `end`. `parts` are their parts of its area. The slice is made only for those that are of use. */
export interface Way {
  readonly slice: () => Slice;
  readonly ratio: number;
  readonly parts: readonly number[];
}

/** Every way to cut a rectangle into these photos, in their order, with the first cut in the given direction. `found` has the ones for shorter parts, which are needed many times. */
export function waysToCut(ratios: readonly number[], start: number, end: number, across: boolean, found = new Map<string, readonly Way[]>()): readonly Way[] {
  const known = found.get(`${start} ${end} ${across}`);
  if (known) return known;
  if (end - start === 1) return [{ slice: () => start, ratio: ratios[start]!, parts: [1] }];
  const ways: Way[] = [];
  /** Side by side they are equally tall, and stacked equally wide. */
  const lengthOf = (ratio: number) => (across ? ratio : 1 / ratio);
  const go = (from: number, before: readonly Way[]): void => {
    if (from === end) {
      let total = 0;
      for (const { ratio } of before) total += lengthOf(ratio);
      const parts: number[] = [];
      for (const way of before) for (const part of way.parts) parts.push((part * lengthOf(way.ratio)) / total);
      ways.push({ slice: () => cut(across, before.map(({ slice }) => slice()), before.map(({ ratio }) => lengthOf(ratio))), ratio: across ? total : 1 / total, parts });
      return;
    }
    for (let to = from + 1; to <= end; to++) {
      if (from === start && to === end) continue;
      for (const way of waysToCut(ratios, from, to, !across, found)) go(to, [...before, way]);
    }
  };
  go(start, []);
  found.set(`${start} ${end} ${across}`, ways);
  return ways;
}
