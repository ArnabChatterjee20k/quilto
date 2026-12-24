import type { TilePlacements } from "./collage.ts";

/** Tiles are beside each other when less than this part of the smaller one's short side would fit between them. */
const BETWEEN = 0.75;
/** And when they face each other along at least this part of it. Tiles that only meet at a corner aren't. */
const FACING = 0.15;
/** Swapped photos can have other shapes, and then many layouts move everything a little. So it looks again, but not forever. */
const MOST_ROUNDS = 5;

/** An order of photos, and how many pairs that look alike are still beside each other in it. */
export interface PhotosApart {
  readonly photoIds: readonly string[];
  readonly pairsBeside: number;
}

/**
 * The photos in an order in which those that look alike aren't beside each other, as far as others can come between them. It is
 * the same list if there is nothing to improve. `place` gives the places of the photos in some order. `staying` are the photos
 * that must not move. Once `hasTime` says no, it stops with the best order so far.
 */
export function photosKeptApart(
  photoIds: readonly string[], place: (photoIds: readonly string[]) => TilePlacements, alikeTo: (photoId: string) => ReadonlySet<string> | undefined, staying: ReadonlySet<string>,
  hasTime: () => boolean = () => true,
): PhotosApart {
  let best: PhotosApart = { photoIds, pairsBeside: Infinity };
  let ids = photoIds;
  for (let round = 0; round < MOST_ROUNDS; round++) {
    const { count, movedTo } = separated(place(ids), alikeTo, staying, hasTime);
    if (count < best.pairsBeside) best = { photoIds: ids, pairsBeside: count };
    if (count === 0 || movedTo.size === 0 || (round > 0 && !hasTime())) break;
    ids = ids.map((id) => movedTo.get(id) ?? id);
  }
  return best;
}

/** How many pairs are beside each other now, and which photo should come to the place of each one that should move, as if all places stayed as they are. */
function separated(tiles: TilePlacements, alikeTo: (photoId: string) => ReadonlySet<string> | undefined, staying: ReadonlySet<string>, hasTime: () => boolean) {
  const { photoIds: before } = tiles;
  const boxes = boxesOf(tiles);
  const photoAt = [...before];
  const placeOf = new Map(before.map((id, i) => [id, i]));
  /** How many photos beside `place` look like the photo. `leaving` is the one that is there now, in case it moves to where the photo is. */
  const alikeBeside = (id: string, place: number, leaving?: string): number => {
    let count = 0;
    for (const other of alikeTo(id) ?? []) {
      const otherPlace = other === leaving ? placeOf.get(id) : placeOf.get(other);
      if (otherPlace !== undefined && otherPlace !== place && areBeside(boxes, place, otherPlace)) count++;
    }
    return count;
  };
  const stretchAt = (place: number) => Math.log(boxes[place * 4 + 2]! / boxes[place * 4 + 3]!);
  let count = 0;
  before.forEach((id, place) => (count += alikeBeside(id, place) / 2));
  if (count === 0) return { count, movedTo: new Map<string, string>() };
  for (let from = 0; from < before.length && hasTime(); from++) {
    const id = photoAt[from]!;
    if (staying.has(id)) continue;
    const now = alikeBeside(id, from);
    if (now === 0) continue;
    let [best, bestGain, bestMisfit]: [number | undefined, number, number] = [undefined, 0, Infinity];
    for (let to = 0; to < photoAt.length; to++) {
      const other = photoAt[to]!;
      if (to === from || staying.has(other)) continue;
      const misfit = Math.abs(stretchAt(from) - stretchAt(to));
      if (bestGain === now && misfit >= bestMisfit) continue;
      const gain = now + alikeBeside(other, to) - alikeBeside(id, to, other) - alikeBeside(other, from, id);
      if (gain > bestGain || (gain === bestGain && best !== undefined && misfit < bestMisfit)) [best, bestGain, bestMisfit] = [to, gain, misfit];
    }
    if (best === undefined) continue;
    const other = photoAt[best]!;
    [photoAt[from], photoAt[best]] = [other, id];
    placeOf.set(other, from).set(id, best);
  }
  return { count, movedTo: new Map(before.flatMap((id, i) => (photoAt[i] === id ? [] : [[id, photoAt[i]!] as const]))) };
}

/** The middle, width and height of the upright box around each tile, also when it's turned. */
function boxesOf({ placements, angles }: TilePlacements): Float32Array {
  const boxes = new Float32Array(placements.length);
  angles.forEach((angle, i) => {
    const [left, top, width, height] = placements.subarray(i * 4, i * 4 + 4) as unknown as [number, number, number, number];
    const [across, down] = [Math.abs(Math.cos((angle * Math.PI) / 180)), Math.abs(Math.sin((angle * Math.PI) / 180))];
    boxes.set([left + width / 2, top + height / 2, width * across + height * down, width * down + height * across], i * 4);
  });
  return boxes;
}

function areBeside(boxes: Float32Array, one: number, other: number): boolean {
  const [a, b] = [one * 4, other * 4];
  const [width, height, otherWidth, otherHeight] = [boxes[a + 2]!, boxes[a + 3]!, boxes[b + 2]!, boxes[b + 3]!];
  const across = Math.abs(boxes[a]! - boxes[b]!) - (width + otherWidth) / 2;
  const down = Math.abs(boxes[a + 1]! - boxes[b + 1]!) - (height + otherHeight) / 2;
  const side = Math.min(width, height, otherWidth, otherHeight);
  return Math.max(across, down) < side * BETWEEN && Math.min(across, down) < -side * FACING;
}
