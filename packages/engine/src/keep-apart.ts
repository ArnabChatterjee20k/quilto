import type { TilePlacements } from "./collage.ts";

/** Tiles are beside each other when less than this part of the smaller one's short side would fit between them. */
const BETWEEN = 0.75;
/** And when they face each other along at least this part of it. Tiles that only meet at a corner aren't. */
const FACING = 0.15;
/** Swapped photos can have other shapes, and then many layouts move everything a little. So it looks again, but not forever. */
const MOST_ROUNDS = 5;
/** With more photos, placing the series one photo at a time takes longer than it saves. */
const MOST_PLACED_ONE_BY_ONE = 100;
/** Photos whose stretches (`stretchOf`) differ by less can change places without changing the layout much. */
const NEARLY_SAME_SHAPE = 0.2;
/** With so little difference it isn't worth looking for a photo that fits better. */
const SAME_SHAPE = 0.05;

type AlikeTo = (photoId: string) => ReadonlySet<string> | undefined;

/** An order of photos, and how many pairs that look alike are still beside each other in it. */
export interface PhotosApart {
  readonly photoIds: readonly string[];
  readonly pairsBeside: number;
}

/**
 * The photos in an order in which those that look alike aren't beside each other, as far as others can come between them. It is
 * the same list if there is nothing to improve. `place` gives the places of the photos in some order. `staying` are the photos
 * that must not move. Once `hasTime` says no, it stops with the best order so far. Few photos always get one round, because it
 * is short and most of the work is done in it.
 */
export function photosKeptApart(
  photoIds: readonly string[], place: (photoIds: readonly string[]) => TilePlacements, alikeTo: AlikeTo, staying: ReadonlySet<string>,
  hasTime: () => boolean = () => true,
): PhotosApart {
  let best: PhotosApart = { photoIds, pairsBeside: Infinity };
  let ids = photoIds;
  for (let round = 0; round < MOST_ROUNDS; round++) {
    const seats = seatsIn(place(ids), alikeTo);
    if (seats.pairsBeside < best.pairsBeside) best = { photoIds: ids, pairsBeside: seats.pairsBeside };
    if (seats.pairsBeside === 0) break;
    if (round === 0 && ids.length <= MOST_PLACED_ONE_BY_ONE) seatSeriesFirst(seats, alikeTo, staying);
    else separate(seats, staying, hasTime);
    const movedTo = new Map(seats.before.flatMap((id, i) => (seats.photoAt[i] === id ? [] : [[id, seats.photoAt[i]!] as const])));
    if (movedTo.size === 0) break;
    ids = ids.map((id) => movedTo.get(id) ?? id);
  }
  return best;
}

/** The places of a layout, and which photo is in each while photos change places. The places stay as they are. */
interface Seats {
  /** The photo that was in each place at first. */
  readonly before: readonly string[];
  readonly photoAt: readonly string[];
  readonly placeOf: ReadonlyMap<string, number>;
  /** The middle, width and height of each place. */
  readonly boxes: Float32Array;
  /** For each place, those beside it. */
  readonly beside: readonly (readonly number[])[];
  /** How many pairs were beside each other at first. */
  readonly pairsBeside: number;
  /** How many photos beside `place` look like the photo. `leaving` is the one that is there now, in case it moves to where the photo is. */
  alikeBeside(id: string, place: number, leaving?: string): number;
  swap(one: number, other: number): void;
}

function seatsIn(tiles: TilePlacements, alikeTo: AlikeTo): Seats {
  const { photoIds: before } = tiles;
  const boxes = boxesOf(tiles);
  const beside = placesBeside(boxes);
  const photoAt = [...before];
  const placeOf = new Map(before.map((id, i) => [id, i]));
  const alikeBeside = (id: string, place: number, leaving = id): number => {
    const alike = alikeTo(id);
    if (!alike?.size) return 0;
    const now = placeOf.get(id);
    let count = 0;
    for (const other of beside[place]!) if (alike.has(other === now ? leaving : photoAt[other]!)) count++;
    return count;
  };
  const pairsBeside = before.reduce((sum, id, place) => sum + alikeBeside(id, place), 0) / 2;
  const swap = (one: number, other: number) => {
    [photoAt[one], photoAt[other]] = [photoAt[other]!, photoAt[one]!];
    placeOf.set(photoAt[one]!, one).set(photoAt[other]!, other);
  };
  return { before, photoAt, placeOf, boxes, beside, pairsBeside, alikeBeside, swap };
}

/**
 * Goes through the photos that look like others, those with the most others first, and gives each a place away from the ones
 * like it. Of these it takes one that leaves most of the free places usable for the rest of the series. A place further from
 * where the photo is counts a little less, so that another order at first also gives another one in the end.
 */
function seatSeriesFirst({ before, placeOf, boxes, beside, swap }: Seats, alikeTo: AlikeTo, staying: ReadonlySet<string>): void {
  const stretches = before.map((_, place) => stretchOf(boxes, place));
  const tileSide = Math.sqrt(before.reduce((sum, _, place) => sum + boxes[place * 4 + 2]! * boxes[place * 4 + 3]!, 0) / before.length);
  const seated = new Set(before.filter((id) => staying.has(id)));
  const isTaken = before.map((id) => staying.has(id));
  const likeOthers = before.flatMap((id, i) => (alikeTo(id)?.size && !staying.has(id) ? [{ id, stretch: stretches[i]!, alike: alikeTo(id)! }] : []));
  for (const { id, stretch, alike } of likeOthers.sort((one, other) => other.alike.size - one.alike.size)) {
    const alikeNextTo = before.map(() => 0);
    for (const other of alike) if (seated.has(other)) for (const place of beside[placeOf.get(other)!]!) alikeNextTo[place]!++;
    const from = placeOf.get(id)!;
    let [best, fewest, bestCost] = [from, Infinity, Infinity];
    before.forEach((_, to) => {
      const count = alikeNextTo[to]!;
      if (isTaken[to] || count > fewest) return;
      const misfit = Math.abs(stretch - stretches[to]!);
      const way = Math.hypot(boxes[to * 4]! - boxes[from * 4]!, boxes[to * 4 + 1]! - boxes[from * 4 + 1]!) / tileSide;
      const madeUseless = beside[to]!.filter((place) => !isTaken[place] && alikeNextTo[place] === 0).length;
      const cost = (misfit > NEARLY_SAME_SHAPE ? 100 * misfit : 0) + 2 * way + madeUseless;
      if (count < fewest || cost < bestCost) [best, fewest, bestCost] = [to, count, cost];
    });
    swap(from, best);
    isTaken[best] = true;
    seated.add(id);
  }
}

/** Swaps each photo that is beside one like it with the photo for which that helps most. */
function separate({ photoAt, boxes, alikeBeside, swap }: Seats, staying: ReadonlySet<string>, hasTime: () => boolean): void {
  for (let from = 0; from < photoAt.length && hasTime(); from++) {
    const id = photoAt[from]!;
    if (staying.has(id)) continue;
    const now = alikeBeside(id, from);
    if (now === 0) continue;
    let [best, bestGain, bestMisfit]: [number | undefined, number, number] = [undefined, 0, Infinity];
    for (let step = 1; step < photoAt.length && !(bestGain >= now && bestMisfit < SAME_SHAPE); step++) {
      const to = (from + step) % photoAt.length;
      const other = photoAt[to]!;
      if (staying.has(other)) continue;
      const misfit = Math.abs(stretchOf(boxes, from) - stretchOf(boxes, to));
      const gain = now + alikeBeside(other, to) - alikeBeside(id, to, other) - alikeBeside(other, from, id);
      if (gain > bestGain || (gain === bestGain && best !== undefined && misfit < bestMisfit)) [best, bestGain, bestMisfit] = [to, gain, misfit];
    }
    if (best !== undefined) swap(from, best);
  }
}

/** 0 for a square, more for wider places and as much below 0 for higher ones. */
const stretchOf = (boxes: Float32Array, place: number) => Math.log(boxes[place * 4 + 2]! / boxes[place * 4 + 3]!);

/** For each place, those beside it. Only looks at those in the same part of the canvas, because there can be many. */
function placesBeside(boxes: Float32Array): readonly (readonly number[])[] {
  const count = boxes.length / 4;
  const beside: number[][] = Array.from({ length: count }, () => []);
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < count; i++) {
    left = Math.min(left, boxes[i * 4]!);
    top = Math.min(top, boxes[i * 4 + 1]!);
    right = Math.max(right, boxes[i * 4]!);
    bottom = Math.max(bottom, boxes[i * 4 + 1]!);
  }
  const size = Math.max(1, Math.sqrt(((right - left + 1) * (bottom - top + 1)) / count));
  const [columns, rows] = [Math.floor((right - left) / size) + 1, Math.floor((bottom - top) / size) + 1];
  const cells: number[][] = Array.from({ length: columns * rows }, () => []);
  const within = (value: number, most: number) => Math.min(most, Math.max(0, Math.floor(value / size)));
  const seen = new Int32Array(count).fill(-1);
  for (let one = 0; one < count; one++) {
    const reach = Math.min(boxes[one * 4 + 2]!, boxes[one * 4 + 3]!) * (BETWEEN / 2);
    const [across, down] = [boxes[one * 4 + 2]! / 2 + reach, boxes[one * 4 + 3]! / 2 + reach];
    const [x, y] = [boxes[one * 4]! - left, boxes[one * 4 + 1]! - top];
    for (let row = within(y - down, rows - 1); row <= within(y + down, rows - 1); row++) {
      for (let column = within(x - across, columns - 1); column <= within(x + across, columns - 1); column++) {
        const cell = cells[row * columns + column]!;
        for (const other of cell) {
          if (seen[other] === one) continue;
          seen[other] = one;
          if (!areBeside(boxes, one, other)) continue;
          beside[one]!.push(other);
          beside[other]!.push(one);
        }
        cell.push(one);
      }
    }
  }
  return beside;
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
