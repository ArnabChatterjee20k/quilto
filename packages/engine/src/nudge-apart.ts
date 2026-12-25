import type { Slice } from "./slices.ts";

/** The end of a part inside its cut, where the next one begins. */
interface Edge {
  readonly shares: number[];
  /** The part before it. */
  readonly part: number;
  readonly length: number;
}

interface Tile {
  readonly from: readonly [x: number, y: number];
  readonly to: readonly [x: number, y: number];
  /** Undefined at the edge of the canvas. */
  readonly startEdges: readonly [x: Edge | undefined, y: Edge | undefined];
  readonly endEdges: readonly [x: Edge | undefined, y: Edge | undefined];
}

/** The part of its width or height that a tile may give up so that it doesn't touch another one. */
export const MOST_NUDGED = 0.16;
/** Moving one tile can make another two touch. */
const ROUNDS = 3;
const NOTHING = 1e-6;

/** Moves cuts a little where two of the first `count` photos share only a short piece of an edge, so that at most their corners meet. `shape` is the width, and 1 the height. */
export function nudgeApart(slice: Slice, count: number, shape: number): Slice {
  const nudged = copyOf(slice);
  let tiles = tilesOf(nudged, count, shape);
  for (let round = 0; round < ROUNDS; round++) {
    let isDone = true;
    for (let one = 0; one < count; one++)
      for (let other = 0; other < one; other++) {
        if (!separate(tiles[one]!, tiles[other]!)) continue;
        isDone = false;
        tiles = tilesOf(nudged, count, shape);
      }
    if (isDone) break;
  }
  return nudged;
}

const copyOf = (slice: Slice): Slice => typeof slice === "number" ? slice : { ...slice, parts: slice.parts.map(copyOf), shares: [...slice.shares] };

function tilesOf(slice: Slice, count: number, shape: number): Tile[] {
  const tiles: Tile[] = [];
  const visit = (slice: Slice, tile: Tile): void => {
    if (typeof slice === "number") {
      if (slice < count) tiles[slice] = tile;
      return;
    }
    const axis = slice.across ? 0 : 1, shares = slice.shares as number[];
    const length = tile.to[axis] - tile.from[axis];
    let at = tile.from[axis];
    slice.parts.forEach((part, i) => {
      const next = at + shares[i]! * length;
      const isLast = i === shares.length - 1;
      if (typeof part !== "number" || part < count) visit(part, {
        from: withAt(tile.from, axis, at), to: withAt(tile.to, axis, isLast ? tile.to[axis] : next),
        startEdges: i === 0 ? tile.startEdges : withAt(tile.startEdges, axis, { shares, part: i - 1, length }),
        endEdges: isLast ? tile.endEdges : withAt(tile.endEdges, axis, { shares, part: i, length }),
      });
      at = next;
    });
  };
  visit(slice, { from: [0, 0], to: [shape, 1], startEdges: [undefined, undefined], endEdges: [undefined, undefined] });
  return tiles;
}

const withAt = <Value>([x, y]: readonly [Value, Value], axis: 0 | 1, value: Value): readonly [Value, Value] => axis === 0 ? [value, y] : [x, value];

/** Whether it moved them. */
function separate(one: Tile, other: Tile): boolean {
  const overlapOn = (axis: 0 | 1) => Math.min(one.to[axis], other.to[axis]) - Math.max(one.from[axis], other.from[axis]);
  const overlaps = [overlapOn(0), overlapOn(1)] as const;
  if (Math.min(...overlaps) < -NOTHING || Math.max(...overlaps) < NOTHING) return false;
  const axis = overlaps[0] > overlaps[1] ? 0 : 1;
  const [first, second] = one.from[axis] < other.from[axis] ? [one, other] : [other, one];
  const overlap = overlaps[axis];
  if ([first, second].some(({ from, to }) => overlap > (to[axis] - from[axis]) * MOST_NUDGED)) return false;
  const edges = [[first.endEdges[axis], -1], [second.startEdges[axis], 1]] as const;
  const movable = edges.filter(([edge]) => edge !== undefined).length;
  for (const [edge, direction] of edges) {
    if (!edge) continue;
    const { shares, part, length } = edge;
    const by = Math.min((overlap / movable + NOTHING) / length, shares[part + (direction < 0 ? 0 : 1)]! / 2);
    shares[part]! += direction * by;
    shares[part + 1]! -= direction * by;
  }
  return movable > 0;
}
