import type { FeatureLayout, Photo } from "./collage.ts";
import { justifiedRows } from "./justified-rows.ts";
import { masonryColumns } from "./masonry.ts";
import { cellRatio, cut } from "./slices.ts";
import type { Slice } from "./slices.ts";

/** Room for other photos beside the large one. Lengths are parts of the canvas height. */
interface Side {
  readonly width: number;
  readonly height: number;
}

interface Arranged {
  readonly slice: Slice;
  readonly cost: number;
}

/** Around fewer photos, the middle nearly always cuts some of them in half. */
const FEWEST_AROUND_MIDDLE = 5;
/** From this many photos on, the middle always works. */
const ALWAYS_MIDDLE = 13;
const ALWAYS_MIDDLE_OF_SEVERAL = 30;
/** How many sizes to try for that decision, which takes a search for every count up to the number of photos. */
const ROUGH_STEPS = 5;
/** How much more the middle may cost than the corner. */
const MIDDLE_COST = 0.25;
/**
 * How much the worst crop of a single photo counts next to the average one. Around the corner no photo is cut much
 * anyway, and more weight only makes the arrangement change more often when photos are added.
 */
const WORST_CROP = { corner: 0.1, middle: 1 };

/** Side by side, more large photos than this would no longer look large. */
const MOST_LARGE = 6;
/** How many ways to put the large photos together are tried with the others around them, each with another shape. */
const WAYS_TOGETHER = 5;

/** The large photos, put together without cropping any. */
interface Heart {
  readonly count: number;
  readonly slice: Slice;
  /** Width over height. */
  readonly ratio: number;
  /** Its smallest photo's part of the area. */
  readonly smallest: number;
  readonly cost: number;
}

/** What `cropCost` gives for a photo that loses a third of its height. */
const CUT_BY_A_THIRD = 0.24;

/** `shape` is the canvas width over its height. The first photos are the large ones. */
export function featureSlices(photos: readonly Photo[], layout: FeatureLayout, shape: number): Slice {
  if (photos.length === 1) return 0;
  const count = largeCount(layout, photos.length);
  const heart = heartOfOne(photos);
  const arranged = count > 1
    ? aroundSeveral(photos, heartsOf(photos.slice(0, count), shape), layout.at === "center", shape)
    : bestAround(photos, heart, layout.at === "center" && middleWorks(photos, heart, shape), shape);
  return arranged?.slice ?? justifiedRows(photos, { kind: "justified", rows: "auto" }, shape);
}

/** Like around one large photo, but few photos may move the large ones out of the middle again. */
function aroundSeveral(photos: readonly Photo[], hearts: readonly Heart[], centered: boolean, shape: number): Arranged | undefined {
  const best = (inMiddle: boolean): Arranged | undefined => {
    let heart = hearts[0]!;
    let least = Infinity;
    // Many photos fit around any of them.
    if (photos.length <= 200) for (const each of hearts) {
      const cost = bestAround(photos, each, inMiddle, shape, "one size")?.cost ?? Infinity;
      if (cost < least) [heart, least] = [each, cost];
    }
    return bestAround(photos, heart, inMiddle, shape);
  };
  const middle = centered ? best(true) : undefined;
  if (middle && photos.length >= ALWAYS_MIDDLE_OF_SEVERAL) return middle;
  const corner = best(false);
  return middle && (!corner || middle.cost <= corner.cost + MIDDLE_COST) ? middle : corner;
}

/** How many photos can be large. Never more than a third, or there would be too few small ones to go around them. */
export const mostLarge = (photoCount: number): number => Math.max(1, Math.min(MOST_LARGE, Math.floor(photoCount / 3)));

/** How many photos the layout makes large. */
export function largeCount({ large = 1 }: FeatureLayout, photoCount: number): number {
  return Math.max(1, Math.min(Math.floor(large) || 1, mostLarge(photoCount)));
}

const heartOfOne = (photos: readonly Photo[]): Heart => ({ count: 1, slice: 0, ratio: cellRatio(photos[0]!, 0.4, 4), smallest: 1, cost: 0 });

/** The ways to put the large photos together in their order that make them most alike in size, in different shapes. */
function heartsOf(large: readonly Photo[], shape: number): Heart[] {
  const ratios = large.map((photo) => cellRatio(photo, 0.5, 2.5));
  const ways = [...waysToCut(ratios, 0, ratios.length, true), ...waysToCut(ratios, 0, ratios.length, false)].map(({ slice, ratio, parts }): Heart => {
    const smallest = Math.min(...parts);
    // Very wide or tall ones leave only strips for the others.
    const unlikeCanvas = Math.max(0, Math.abs(Math.log(ratio / shape)) - Math.log(1.5));
    return { count: large.length, slice, ratio, smallest, cost: Math.log(Math.max(...parts) / smallest) ** 2 * 0.15 + unlikeCanvas ** 2 * 0.5 };
  }).sort((one, other) => one.cost - other.cost);
  const chosen: Heart[] = [];
  for (const way of ways) {
    if (chosen.length === WAYS_TOGETHER) break;
    if (chosen.every(({ ratio }) => Math.abs(Math.log(ratio / way.ratio)) > 0.12)) chosen.push(way);
  }
  return chosen;
}

/** A rectangle of whole photos from `start` to `end`. `parts` are their parts of its area. */
interface Way {
  readonly slice: Slice;
  readonly ratio: number;
  readonly parts: readonly number[];
}

/** Every way to cut a rectangle into these photos, in their order, with the first cut in the given direction. */
function waysToCut(ratios: readonly number[], start: number, end: number, across: boolean): Way[] {
  if (end - start === 1) return [{ slice: start, ratio: ratios[start]!, parts: [1] }];
  const ways: Way[] = [];
  const go = (from: number, before: readonly Way[]): void => {
    if (from === end) {
      // Side by side they are equally tall, and stacked equally wide.
      const lengths = before.map(({ ratio }) => (across ? ratio : 1 / ratio));
      const total = lengths.reduce((sum, length) => sum + length, 0);
      ways.push({
        slice: cut(across, before.map(({ slice }) => slice), lengths), ratio: across ? total : 1 / total,
        parts: before.flatMap(({ parts }, i) => parts.map((part) => (part * lengths[i]!) / total)),
      });
      return;
    }
    for (let to = from + 1; to <= end; to++) {
      if (from === start && to === end) continue;
      for (const way of waysToCut(ratios, from, to, !across)) go(to, [...before, way]);
    }
  };
  go(start, []);
  return ways;
}

/**
 * Whether the large photo can be in the middle without cutting the others much more than around the corner.
 * Once it was there for the first few photos it stays there, so adding photos one by one moves it at most once.
 */
function middleWorks(photos: readonly Photo[], heart: Heart, shape: number): boolean {
  if (photos.length >= ALWAYS_MIDDLE) return true;
  for (let count = FEWEST_AROUND_MIDDLE; count <= photos.length; count++) {
    const first = photos.slice(0, count);
    const middle = bestAround(first, heart, true, shape, ROUGH_STEPS);
    const corner = bestAround(first, heart, false, shape, ROUGH_STEPS);
    if (middle && corner && middle.cost <= corner.cost + MIDDLE_COST) return true;
  }
  return false;
}

/** The least cropped arrangement of the others around the large photos. */
function bestAround(photos: readonly Photo[], heart: Heart, centered: boolean, shape: number, mostSteps: number | "one size" = 14): Arranged | undefined {
  const others = photos.length - heart.count;
  const { ratio } = heart;
  /** The part of the canvas the large photos should have. */
  const wanted = (heart.count === 1 ? 0.32 : 0.66 - 0.34 / heart.count) + 0.6 / photos.length;
  // Many photos fit almost any space, so fewer sizes are worth trying.
  const steps = mostSteps === "one size" ? 1 : others > 200 ? 3 : others > 40 ? 6 : mostSteps;
  const stretches = others > 200 || mostSteps === "one size" ? [1] : others > 40 ? [1, 1.12] : [1, 0.88, 1.12, 1.3];
  // Around up to 40 photos each side can have its own way. Among more, one pattern all around looks calmer.
  const styles: readonly (readonly Style[])[] =
    others < 12 ? [["rows", "columns"]] : others < 40 ? [["rows"], ["columns"], ["rows", "columns"]] : [["rows"], ["columns"]];
  const worstCost = centered ? WORST_CROP.middle : WORST_CROP.corner;
  // Two photos of about one shape can share the canvas in any proportion, and then the first gets more.
  const halves = others === 1 && Math.abs(Math.log(cellRatio(photos[1]!, 0.4, 4) / ratio)) < Math.log(1.2);
  let best: Arranged | undefined;
  for (const stretch of stretches) {
    for (let step = 0; step < steps; step++) {
      const share = wanted * (0.78 + (0.52 * (step + 0.5)) / steps);
      const cell = ratio * stretch;
      const height = Math.min(1, Math.sqrt((share * shape) / cell), shape / cell);
      const sizes = [[height * cell, height], [shape, height], [height * cell, 1]];
      if (halves) sizes.push([shape, share], [share * shape, 1]);
      for (const [width, tall] of sizes as [number, number][]) {
        if (width >= shape && tall >= 1) continue;
        const area = width * tall;
        // Several large ones that fill nearly everything would leave only specks to the others.
        const isTooMuch = heart.count > 1 && area / shape > wanted;
        const sizeCost = Math.log(area / shape / wanted) ** 2 * (isTooMuch ? 1.5 : others > 12 ? 0.6 : 0.3) + cropCost(width / tall, ratio) * 2 + heart.cost;
        if (best && sizeCost >= best.cost) continue;
        const typical = (shape - area) / others;
        const thinnest = Math.sqrt(typical) * (others > 40 ? 1.3 : 0.5);
        for (const around of surroundings(width, tall, shape, centered, thinnest))
          for (const style of styles) {
            const arranged = arrange(photos, heart, around, width, tall, shape, style, worstCost, halves ? 2 : 1);
            if (arranged && arranged.cost + sizeCost < (best?.cost ?? Infinity)) best = { slice: arranged.slice, cost: arranged.cost + sizeCost };
          }
      }
    }
  }
  return best;
}

type Style = "rows" | "columns";

/** The space on each side of the large photo. */
interface Surroundings {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
  /** The top and bottom run along the whole width. Otherwise the left and right run along the whole height. */
  readonly bands: boolean;
}

/** Nothing if the space on a side would be thinner than `thinnest`. */
function surroundings(width: number, height: number, shape: number, centered: boolean, thinnest: number): Surroundings[] {
  const across = Math.max(0, shape - width), down = Math.max(0, 1 - height);
  const parts = centered ? 2 : 1;
  if ([across, down].some((room) => room > 1e-9 && room / parts < thinnest)) return [];
  const [left, right] = centered ? [across / 2, across / 2] : [0, across];
  const [top, bottom] = centered ? [down / 2, down / 2] : [0, down];
  return (across > 0 && down > 0 ? [true, false] : [true]).map((bands) => ({ left, right, top, bottom, bands }));
}

function arrange(photos: readonly Photo[], heart: Heart, { left, right, top, bottom, bands }: Surroundings, width: number, height: number, shape: number, styles: readonly Style[], worstCost: number, rivalCost: number): Arranged | undefined {
  const sides: Side[] = bands
    ? [{ width: shape, height: top }, { width: left, height }, { width: right, height }, { width: shape, height: bottom }]
    : [{ width: left, height: 1 }, { width, height: top }, { width, height: bottom }, { width: right, height: 1 }];
  const counts = shareOut(photos.length - heart.count, sides);
  if (!counts) return undefined;
  const typical = (shape - width * height) / (photos.length - heart.count);
  let start = heart.count;
  let cost = 0;
  let largest = 0;
  let worst = 0;
  const slices = sides.map((side, i) => {
    if (counts[i] === 0) return undefined;
    const filled = fill(photos, start, start + counts[i]!, side, typical, styles, worstCost);
    start += counts[i]!;
    cost += filled.cost;
    largest = Math.max(largest, filled.largest);
    worst = Math.max(worst, filled.worst);
    return filled.slice;
  });
  const stack = (across: boolean, parts: (Slice | undefined)[], lengths: number[]): Slice => {
    const kept = parts.map((part, i) => ({ part, length: lengths[i]! })).filter(({ part }) => part !== undefined);
    return kept.length === 1 ? kept[0]!.part! : cut(across, kept.map(({ part }) => part!), kept.map(({ length }) => length));
  };
  const slice = bands
    ? stack(false, [slices[0], stack(true, [slices[1], heart.slice, slices[2]], [left, width, right]), slices[3]], [top, height, bottom])
    : stack(true, [slices[0], stack(false, [slices[1], heart.slice, slices[2]], [top, height, bottom]), slices[3]], [left, width, right]);
  // The others should look clearly smaller.
  const rivalry = Math.max(0, Math.log(largest / (width * height * heart.smallest * 0.45))) * (largest > width * height ? rivalCost : 1);
  // It must be clear which of several were made large. Next to a single one, that is never in doubt.
  const doubt = heart.count === 1 ? 0 : Math.max(0, Math.log(largest / (width * height * heart.smallest * 0.67)));
  // Among many photos there is nearly always an arrangement that cuts none by more than about a third.
  if (photos.length >= ALWAYS_MIDDLE) worst += Math.max(0, worst - CUT_BY_A_THIRD) * 0.6;
  return { slice, cost: cost / (photos.length - heart.count) + rivalry * rivalry * 0.5 + doubt * 1.5 + worst * worstCost };
}

/** Photos by area. Every side gets at least one, or else the sides are of no use. */
function shareOut(count: number, sides: readonly Side[]): number[] | undefined {
  const areas = sides.map(({ width, height }) => width * height);
  const total = areas.reduce((sum, area) => sum + area, 0);
  const counts = areas.map((area) => area > 0 ? Math.max(1, Math.floor((count * area) / total)) : 0);
  let left = count - counts.reduce((sum, part) => sum + part, 0);
  if (left < 0) return undefined;
  for (; left > 0; left--) {
    let neediest = 0;
    areas.forEach((area, i) => { if (area / (counts[i]! + 0.5) > areas[neediest]! / (counts[neediest]! + 0.5)) neediest = i; });
    counts[neediest]!++;
  }
  return counts;
}

/** Arranges the photos from `start` to `end` in one side, in the better of the styles. `typical` is the area each should have. */
function fill(photos: readonly Photo[], start: number, end: number, side: Side, typical: number, styles: readonly Style[], worstCost: number): Arranged & { largest: number; worst: number } {
  const part = photos.slice(start, end);
  const shape = side.width / side.height;
  let best = { slice: start as Slice, cost: Infinity, largest: 0, worst: 0 };
  let bestScore = Infinity;
  for (const style of styles) {
    const option = style === "rows"
      ? justifiedRows(part, { kind: "justified", rows: "auto" }, shape)
      : masonryColumns(part, { kind: "masonry", columns: "auto" }, shape);
    let cost = 0;
    let largest = 0;
    let worst = 0;
    const visit = (slice: Slice, width: number, height: number): Slice => {
      if (typeof slice === "number") {
        const crop = cropCost(width / height, cellRatio(part[slice]!, 0.4, 4));
        cost += crop + Math.log((width * height) / typical) ** 2 * 0.1;
        worst = Math.max(worst, crop);
        largest = Math.max(largest, width * height);
        return slice + start;
      }
      return { ...slice, parts: slice.parts.map((inner, i) => slice.across ? visit(inner, width * slice.shares[i]!, height) : visit(inner, width, height * slice.shares[i]!)) };
    };
    const slice = visit(option, side.width, side.height);
    const score = cost + worst * worstCost * photos.length;
    if (score < bestScore) {
      best = { slice, cost, largest, worst };
      bestScore = score;
    }
  }
  return best;
}

/** Losing height counts more than losing width, because that is what cuts off heads. */
function cropCost(cellShape: number, ratio: number): number {
  const crop = Math.log(cellShape / ratio);
  return crop * crop * (crop > 0 ? 1.5 : 1);
}
