import { canvasArea, clamp, shownTile } from "./arrangement.ts";
import type { Arrangement, Tile } from "./collage.ts";
import { isInOutline } from "./outline.ts";

/** In arrangement pixels and degrees. A photo that is nearer than this to where the layout has it wasn't moved by hand. */
const SAME = 0.5;
const SAME_ANGLE = 0.01;
/** No photo may be left with less than this part of what was in sight of it. A little more than half, because only some points are looked at. */
const STILL_IN_SIGHT = 0.6;
/** With so much of it over an edge, a photo was put there on purpose. In some layouts photos touch the edge, and a small move brings them a little over it. */
const ON_PURPOSE = 0.15;
/** Tried one after the other. Between two photos it hides less of each. */
const SLIDES = [0, 0.5, -0.5, 1, -1, 1.5, -1.5];
/** With more photos over an edge, trying takes too long and hardly ever helps. */
const MOST_TO_SLIDE = 10;
/** How often photos are brought to the front for that. Each can cover another one. */
const MOST_ROUNDS = 3;
/** On the way back a photo that was changed goes to its old place in at most so many steps, while it is in the way. */
const MOST_STEPS = 8;
/** Points that are looked at on a photo. By the golden ratio no two are in line, so also a narrow strip is measured well. */
const POINTS = 233;
const GOLDEN = (Math.sqrt(5) - 1) / 2;

/**
 * An arrangement for another canvas that fills it: the photos are where the layout has them there, and what was done by hand is
 * done again. A photo that was whole on the canvas is so there, and one over an edge is over it by the same part of itself. A photo goes to the one that it was put next to, or on, and one that would lose much of what was in sight of it comes to the front. `before` and `after` are what the layout alone gives, for the
 * arrangement's own canvas and for the other one. Null when most photos were moved, because then only the whole
 * of them makes sense, or when some would still lose that.
 *
 * It is also the way back: `before` is then what this function made of `after`, and `arrangement` that with some changes. Photos that
 * weren't changed are then exactly as in `after`, also what covers what among them. The others give way: they come nearer to where they were
 * there, as far as needed. One that was moved in one direction only is in the other one where it was. Null only when all were changed.
 */
export function arrangedAnew(arrangement: Arrangement, before: Arrangement, after: Arrangement, isWayBack = false): Arrangement | null {
  const slots = new Map(before.tiles.map((tile) => [tile.photoId, { before: tile, after: tile }]));
  for (const tile of after.tiles) {
    const slot = slots.get(tile.photoId);
    if (slot) slot.after = tile;
  }
  const area = canvasArea(arrangement, arrangement);
  const tiles = arrangement.tiles.map((tile) => shownTile(tile, area));
  if (tiles.length !== before.tiles.length || tiles.length !== after.tiles.length || !tiles.every(({ photoId }) => slots.has(photoId))) return null;
  const isUntouched = (tile: Tile) => isSamePlace(tile, slots.get(tile.photoId)!.before);
  const untouched = tiles.filter(isUntouched).length;
  if (isWayBack ? untouched === 0 : untouched * 2 < tiles.length) return null;

  /** A photo over an edge can hide one there that was in sight before. Then `slide` moves it along that edge, by so many times its size. */
  const placedWith = (slide: number) => tiles.map((tile): Tile => {
    const own = slots.get(tile.photoId)!;
    const stays = (axis: "x" | "y") => isWayBack && Math.abs(tile[axis] - own.before[axis]) < SAME && hasSameForm(tile, own.before);
    if (isUntouched(tile)) return { ...own.after, locked: tile.locked };
    let near = own;
    for (const slot of slots.values()) if (distance(tile, slot.before) < distance(tile, near.before)) near = slot;
    const [across, down] = [near.after.width / near.before.width, near.after.height / near.before.height];
    // One that has the size of the layout there gets the size it has there now. Another one keeps its shape.
    const even = Math.sqrt(across * down);
    const [wider, higher] = isSameSize(tile, near.before) ? [across, down] : [even, even];
    const form = {
      width: tile.width * wider, height: tile.height * higher,
      angle: [near, own].find((slot) => Math.abs(slot.before.angle - tile.angle) < SAME_ANGLE)?.after.angle ?? tile.angle,
    };
    const [reachBefore, reach] = [reachOf(tile), reachOf(form)];
    const [overX, overY] = [partOver(tile.x, reachBefore.across, arrangement.width), partOver(tile.y, reachBefore.down, arrangement.height)];
    const [slideX, slideY] = [overY.isOnPurpose ? slide * reach.across * 2 : 0, overX.isOnPurpose ? slide * reach.down * 2 : 0];
    return {
      ...tile, ...form,
      x: stays("x") ? own.after.x : asFarOver(overX, near.after.x + (tile.x - near.before.x) * across + slideX, reach.across, after.width),
      y: stays("y") ? own.after.y : asFarOver(overY, near.after.y + (tile.y - near.before.y) * down + slideY, reach.down, after.height),
    };
  });
  const partsBefore = partsInSight({ ...arrangement, tiles });
  if (isWayBack) {
    for (const [id, part] of partsInSight(after)) partsBefore.set(id, Math.min(part, partsBefore.get(id)!));
    const changed = new Set(tiles.filter((tile) => !isUntouched(tile)).map(({ photoId }) => photoId));
    return givingWay({ ...after, tiles: stackedAsIn(after.tiles, before.tiles, placedWith(0)) }, after, changed, partsBefore);
  }
  const overOnPurpose = tiles.filter((tile) => {
    const { across, down } = reachOf(tile);
    return !isUntouched(tile) && (partOver(tile.x, across, arrangement.width).isOnPurpose || partOver(tile.y, down, arrangement.height).isOnPurpose);
  });
  for (const slide of overOnPurpose.length > 0 && overOnPurpose.length <= MOST_TO_SLIDE ? SLIDES : [0]) {
    const anew = withAllInSight({ ...after, tiles: placedWith(slide) }, partsBefore);
    if (anew) return anew;
  }
  return null;
}

/** Brings photos to the front that would lose much of what was in sight of them. Null when that isn't enough. */
function withAllInSight(arrangement: Arrangement, partsBefore: ReadonlyMap<string, number>): Arrangement | null {
  let anew = arrangement;
  for (let round = 0; round <= MOST_ROUNDS; round++) {
    const parts = partsInSight(anew);
    const isLost = ({ photoId }: Tile) => parts.get(photoId)! < partsBefore.get(photoId)! * STILL_IN_SIGHT;
    const lost = anew.tiles.filter(isLost);
    if (lost.length === 0) return anew;
    anew = { ...anew, tiles: [...anew.tiles.filter((tile) => !isLost(tile)), ...lost] };
  }
  return null;
}

interface PartOver {
  readonly left: number;
  readonly right: number;
  /** Over one edge, and further than one gets who only puts it near another photo. */
  readonly isOnPurpose: boolean;
}

/** How much of a photo is over the two edges of one axis: `right` is the bottom on the other one. */
function partOver(middle: number, reach: number, size: number): PartOver {
  const [left, right] = [-1, 1].map((side) => Math.max(0, side * middle + reach - size / 2) / (reach * 2)) as [number, number];
  return { left, right, isOnPurpose: Math.max(left, right) >= ON_PURPOSE && Math.min(left, right) === 0 };
}

/**
 * Where the middle of a photo comes on one axis, wanted at `to`. One that was over an edge on purpose is over it by the same part
 * again, and any other one no further than before: mostly not at all. Where it doesn't fit, only its middle is on the canvas.
 */
function asFarOver({ left, right, isOnPurpose }: PartOver, to: number, reach: number, size: number): number {
  const farthest = (part: number) => size / 2 - reach + part * reach * 2;
  if (isOnPurpose) return left > 0 ? -farthest(left) : farthest(right);
  const [least, most] = [-farthest(left), farthest(right)];
  return least > most ? clamp(to, -size / 2, size / 2) : clamp(to, least, most);
}

/** The photos that were changed go back towards their places in `first`, step by step, until nobody has lost much. All others stay. */
function givingWay(arrangement: Arrangement, first: Arrangement, changed: ReadonlySet<string>, partsBefore: ReadonlyMap<string, number>): Arrangement {
  const firsts = new Map(first.tiles.map((tile) => [tile.photoId, tile]));
  const wanted = new Map(arrangement.tiles.map((tile) => [tile.photoId, tile]));
  const steps = new Map<string, number>();
  let now = arrangement;
  for (let round = 0; round < MOST_STEPS * 2; round++) {
    const parts = partsInSight(now);
    const lost = now.tiles.filter(({ photoId }) => parts.get(photoId)! < partsBefore.get(photoId)! * STILL_IN_SIGHT);
    if (lost.length === 0) return now;
    const isInTheWay = (tile: Tile) => (steps.get(tile.photoId) ?? 0) < MOST_STEPS && lost.some((other) => other === tile || reachesOver(tile, other));
    const going = new Set(now.tiles.filter((tile) => changed.has(tile.photoId) && isInTheWay(tile)).map(({ photoId }) => photoId));
    if (going.size === 0) return now; // What is still covered was covered on purpose: in its old place, but in front.
    now = {
      ...now,
      tiles: now.tiles.map((tile) => {
        if (!going.has(tile.photoId)) return tile;
        const [from, to] = [wanted.get(tile.photoId)!, firsts.get(tile.photoId)!];
        const step = (steps.get(tile.photoId) ?? 0) + 1;
        steps.set(tile.photoId, step);
        const part = step / MOST_STEPS;
        const between = (side: "x" | "y" | "width" | "height") => from[side] + (to[side] - from[side]) * part;
        return { ...from, x: between("x"), y: between("y"), width: between("width"), height: between("height") };
      }),
    };
  }
  return now;
}

/** Whether the boxes around two photos overlap, whatever their angles are. */
const reachesOver = (one: Tile, other: Tile) => distance(one, other) < (Math.hypot(one.width, one.height) + Math.hypot(other.width, other.height)) / 2;

/** The order of `first`, but photos that were brought to the front or back since `before` are over the one that they are over now. */
function stackedAsIn(first: readonly Tile[], before: readonly Tile[], now: readonly Tile[]): Tile[] {
  const restacked = notInOrder(before.map(({ photoId }) => photoId), now.map(({ photoId }) => photoId));
  const tiles = new Map(now.map((tile) => [tile.photoId, tile]));
  const order = first.map(({ photoId }) => photoId).filter((id) => !restacked.has(id));
  now.forEach(({ photoId }, i) => {
    if (!restacked.has(photoId)) return;
    if (i === now.length - 1) order.push(photoId);
    else order.splice(i > 0 ? order.indexOf(now[i - 1]!.photoId) + 1 : 0, 0, photoId);
  });
  return order.map((id) => tiles.get(id)!);
}

/** The fewest that were taken out and put elsewhere, to get from one order to the other. */
function notInOrder(before: readonly string[], now: readonly string[]): Set<string> {
  const places = new Map(before.map((id, i) => [id, i]));
  const order = now.map((id) => places.get(id)!);
  const [longest, previous] = [order.map(() => 1), order.map(() => -1)];
  let last = 0;
  order.forEach((place, i) => {
    for (let k = 0; k < i; k++) if (order[k]! < place && longest[k]! >= longest[i]!) [longest[i], previous[i]] = [longest[k]! + 1, k];
    if (longest[i]! > longest[last]!) last = i;
  });
  const moved = new Set(now);
  for (let i = last; i >= 0; i = previous[i]!) moved.delete(now[i]!);
  return moved;
}

/** How much of each photo is on the canvas and under no other one. */
function partsInSight({ width, height, outline = "rectangle", tiles }: Arrangement): Map<string, number> {
  const all = tiles.map((tile) => {
    const { cos, sin, across, down } = reachOf(tile);
    return { ...tile, cos, sin, left: tile.x - across, right: tile.x + across, top: tile.y - down, bottom: tile.y + down };
  });
  // From left to right, so each photo is compared only with the ones that start before it ends.
  const above = all.map((): (typeof all)[number][] => []);
  const order = all.map((_, i) => i).sort((one, other) => all[one]!.left - all[other]!.left);
  order.forEach((i, at) => {
    const tile = all[i]!;
    for (let k = at + 1; k < order.length && all[order[k]!]!.left < tile.right - SAME; k++) {
      const other = all[order[k]!]!;
      if (other.top < tile.bottom - SAME && tile.top < other.bottom - SAME) above[Math.min(i, order[k]!)]!.push(all[Math.max(i, order[k]!)]!);
    }
  });
  return new Map(all.map((tile, i) => {
    const covering = above[i]!;
    const isInside = tile.left > -width / 2 && tile.right < width / 2 && tile.top > -height / 2 && tile.bottom < height / 2;
    if (covering.length === 0 && isInside) return [tile.photoId, 1];
    const isInSight = (x: number, y: number) => {
      if (Math.abs(x) > width / 2 || Math.abs(y) > height / 2) return false;
      for (const other of covering) {
        const dx = x - other.x, dy = y - other.y;
        if (isInOutline(dx * other.cos + dy * other.sin, dy * other.cos - dx * other.sin, other.width, other.height, outline)) return false;
      }
      return true;
    };
    let [seen, points] = [0, 0];
    for (let point = 0; point < POINTS; point++) {
      const x = ((point + 0.5) / POINTS - 0.5) * tile.width, y = (((point * GOLDEN) % 1) - 0.5) * tile.height;
      if (!isInOutline(x, y, tile.width, tile.height, outline)) continue;
      points++;
      if (isInSight(tile.x + x * tile.cos - y * tile.sin, tile.y + x * tile.sin + y * tile.cos)) seen++;
    }
    return [tile.photoId, seen / points];
  }));
}

/** How far a turned photo goes from its middle, to each side. */
function reachOf({ width, height, angle }: Pick<Tile, "width" | "height" | "angle">) {
  const [cos, sin] = [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)];
  return { cos, sin, across: (width * Math.abs(cos) + height * Math.abs(sin)) / 2, down: (width * Math.abs(sin) + height * Math.abs(cos)) / 2 };
}

const distance = (one: Tile, other: Tile) => Math.hypot(one.x - other.x, one.y - other.y);
const isSameSize = (one: Tile, other: Tile) => Math.abs(one.width - other.width) < SAME && Math.abs(one.height - other.height) < SAME;
const hasSameForm = (one: Tile, other: Tile) => isSameSize(one, other) && Math.abs(one.angle - other.angle) < SAME_ANGLE;
const isSamePlace = (one: Tile, other: Tile) => distance(one, other) < SAME && hasSameForm(one, other);
