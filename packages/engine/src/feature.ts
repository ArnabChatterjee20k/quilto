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
/** How many sizes to try for that decision, which takes a search for every count up to the number of photos. */
const ROUGH_STEPS = 5;
/** How much more the middle may cost than the corner. */
const MIDDLE_COST = 0.25;
/**
 * How much the worst crop of a single photo counts next to the average one. Around the corner no photo is cut much
 * anyway, and more weight only makes the arrangement change more often when photos are added.
 */
const WORST_CROP = { corner: 0.1, middle: 1 };

/** What `cropCost` gives for a photo that loses a third of its height. */
const CUT_BY_A_THIRD = 0.24;

/** `shape` is the canvas width over its height. The first photo is the large one. */
export function featureSlices(photos: readonly Photo[], layout: FeatureLayout, shape: number): Slice {
  if (photos.length === 1) return 0;
  const centered = layout.at === "center" && middleWorks(photos, shape);
  return bestAround(photos, centered, shape)?.slice ?? justifiedRows(photos, { kind: "justified", rows: "auto" }, shape);
}

/**
 * Whether the large photo can be in the middle without cutting the others much more than around the corner.
 * Once it was there for the first few photos it stays there, so adding photos one by one moves it at most once.
 */
function middleWorks(photos: readonly Photo[], shape: number): boolean {
  if (photos.length >= ALWAYS_MIDDLE) return true;
  for (let count = FEWEST_AROUND_MIDDLE; count <= photos.length; count++) {
    const first = photos.slice(0, count);
    const middle = bestAround(first, true, shape, ROUGH_STEPS);
    const corner = bestAround(first, false, shape, ROUGH_STEPS);
    if (middle && corner && middle.cost <= corner.cost + MIDDLE_COST) return true;
  }
  return false;
}

/** The least cropped arrangement of the others around the large photo. */
function bestAround(photos: readonly Photo[], centered: boolean, shape: number, mostSteps = 14): Arranged | undefined {
  const others = photos.length - 1;
  const ratio = cellRatio(photos[0]!, 0.4, 4);
  /** The part of the canvas the large photo should have. */
  const wanted = 0.32 + 0.6 / (others + 1);
  // Many photos fit almost any space, so fewer sizes are worth trying.
  const steps = others > 200 ? 3 : others > 40 ? 6 : mostSteps;
  const stretches = others > 200 ? [1] : others > 40 ? [1, 1.12] : [1, 0.88, 1.12, 1.3];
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
        const sizeCost = Math.log(area / shape / wanted) ** 2 * (others > 12 ? 0.6 : 0.3) + cropCost(width / tall, photos[0]!) * 2;
        if (best && sizeCost >= best.cost) continue;
        const typical = (shape - area) / others;
        const thinnest = Math.sqrt(typical) * (others > 40 ? 1.3 : 0.5);
        for (const around of surroundings(width, tall, shape, centered, thinnest))
          for (const style of styles) {
            const arranged = arrange(photos, around, width, tall, shape, style, worstCost, halves ? 2 : 1);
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

function arrange(photos: readonly Photo[], { left, right, top, bottom, bands }: Surroundings, width: number, height: number, shape: number, styles: readonly Style[], worstCost: number, rivalCost: number): Arranged | undefined {
  const sides: Side[] = bands
    ? [{ width: shape, height: top }, { width: left, height }, { width: right, height }, { width: shape, height: bottom }]
    : [{ width: left, height: 1 }, { width, height: top }, { width, height: bottom }, { width: right, height: 1 }];
  const counts = shareOut(photos.length - 1, sides);
  if (!counts) return undefined;
  const typical = (shape - width * height) / (photos.length - 1);
  let start = 1;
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
    ? stack(false, [slices[0], stack(true, [slices[1], 0, slices[2]], [left, width, right]), slices[3]], [top, height, bottom])
    : stack(true, [slices[0], stack(false, [slices[1], 0, slices[2]], [top, height, bottom]), slices[3]], [left, width, right]);
  // The others should look clearly smaller.
  const rivalry = Math.max(0, Math.log(largest / (width * height * 0.45))) * (largest > width * height ? rivalCost : 1);
  // Among many photos there is nearly always an arrangement that cuts none by more than about a third.
  if (photos.length >= ALWAYS_MIDDLE) worst += Math.max(0, worst - CUT_BY_A_THIRD) * 0.6;
  return { slice, cost: cost / (photos.length - 1) + rivalry * rivalry * 0.5 + worst * worstCost };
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
        const crop = cropCost(width / height, part[slice]!);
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
function cropCost(cellShape: number, photo: Photo): number {
  const crop = Math.log(cellShape / cellRatio(photo, 0.4, 4));
  return crop * crop * (crop > 0 ? 1.5 : 1);
}
