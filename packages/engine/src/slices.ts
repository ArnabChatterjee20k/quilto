import type { Photo, Placements } from "./collage.ts";

/** A rectangle that holds one photo (its index), or is cut into smaller ones. */
export type Slice = number | Cut;

export interface Cut {
  /** Side by side when true, stacked when false. */
  readonly across: boolean;
  readonly parts: readonly Slice[];
  /** How much of the length each part gets. They add up to 1. */
  readonly shares: readonly number[];
}

/** Cuts a rectangle in proportion to the weights. */
export function cut(across: boolean, parts: readonly Slice[], weights: readonly number[]): Cut {
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  return { across, parts, shares: weights.map((weight) => weight / total) };
}

/** Width divided by height, limited so that no photo asks for a sliver. Broken sizes count as square. */
export function cellRatio(photo: Photo, min: number, max: number): number {
  const ratio = photo.width / photo.height;
  return photo.width > 0 && photo.height > 0 && ratio >= 0 ? Math.min(max, Math.max(min, ratio)) : 1;
}

/** Fills the rectangle with the slices, with one gap between all neighbors. */
export function placeSlices(
  root: Slice, count: number, x: number, y: number, width: number, height: number, requestedGap: number,
): Placements {
  const placements = new Float32Array(count * 4);
  const gap = Math.min(requestedGap, largestGap(root, width, 0, height, 0));
  const place = (slice: Slice, x: number, y: number, width: number, height: number): void => {
    if (typeof slice === "number") {
      placements.set([x, y, width, height], slice * 4);
      return;
    }
    const { across, parts, shares } = slice;
    const room = (across ? width : height) - gap * (parts.length - 1);
    for (let i = 0; i < parts.length; i++) {
      const length = room * shares[i]!;
      if (across) {
        place(parts[i]!, x, y, length, height);
        x += length + gap;
      } else {
        place(parts[i]!, x, y, width, length);
        y += length + gap;
      }
    }
  };
  place(root, x, y, width, height);
  return placements;
}

/**
 * The largest gap that is no longer than any photo's side and takes at most half of it.
 * A side is `width - widthLoss * gap`, so each photo's limit follows directly.
 */
function largestGap(slice: Slice, width: number, widthLoss: number, height: number, heightLoss: number): number {
  if (typeof slice === "number") {
    return Math.min(width / Math.max(1 + widthLoss, 2 * widthLoss), height / Math.max(1 + heightLoss, 2 * heightLoss));
  }
  const { across, parts, shares } = slice;
  const gaps = parts.length - 1;
  let limit = Infinity;
  for (let i = 0; i < parts.length; i++) {
    const share = shares[i]!;
    limit = Math.min(limit, across
      ? largestGap(parts[i]!, width * share, (widthLoss + gaps) * share, height, heightLoss)
      : largestGap(parts[i]!, width, widthLoss, height * share, (heightLoss + gaps) * share));
  }
  return limit;
}

/** Splits weights, in order, into groups with about equal sums. Returns where each group ends. */
export function balancedGroups(weights: readonly number[], groups: number): number[] {
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  const ends: number[] = [];
  let end = 0;
  let sum = 0;
  for (let group = 1; group <= groups; group++) {
    const target = (total * group) / groups;
    // Every group, also those still to come, gets at least one.
    const last = weights.length - (groups - group);
    do sum += weights[end++]!;
    while (end < last && (group === groups || sum + weights[end]! / 2 < target));
    ends.push(end);
  }
  return ends;
}
