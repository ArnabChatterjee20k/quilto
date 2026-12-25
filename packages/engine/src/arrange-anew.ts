import { canvasArea, clamp, shownTile } from "./arrangement.ts";
import type { Arrangement, Tile } from "./collage.ts";
import { isInOutline } from "./outline.ts";

/** In arrangement pixels and degrees. A photo that is nearer than this to where the layout has it wasn't moved by hand. */
const SAME = 0.5;
const SAME_ANGLE = 0.01;
/** No photo may be left with less than this part of what was in sight of it. A little more than half, because only some points are looked at. */
const STILL_IN_SIGHT = 0.6;
/** How often photos are brought to the front for that. Each can cover another one. */
const MOST_ROUNDS = 3;
/** Points that are looked at on a photo. By the golden ratio no two are in line, so also a narrow strip is measured well. */
const POINTS = 233;
const GOLDEN = (Math.sqrt(5) - 1) / 2;

/**
 * An arrangement for another canvas that fills it: the photos are where the layout has them there, and what was done by hand is
 * done again. A photo goes to the one that it was put next to, or on, and one that would lose much of what was in sight of it comes to the front. `before` and `after` are what the layout alone gives, for the
 * arrangement's own canvas and for the other one. Null when most photos were moved, because then only the whole
 * of them makes sense, or when some would still lose that.
 *
 * It is also the way back: `before` is then what this function made of `after`, and `arrangement` that with some changes. A photo that
 * was moved in one direction only is in the other one where it was in `after`, none has to show more than there, and what covers what is
 * as it was there unless that was changed since.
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
  if (tiles.filter(isUntouched).length * 2 < tiles.length) return null;

  const placed = tiles.map((tile): Tile => {
    const own = slots.get(tile.photoId)!;
    const stays = (axis: "x" | "y") => isWayBack && Math.abs(tile[axis] - own.before[axis]) < SAME;
    if (isUntouched(tile)) return { ...own.after, locked: tile.locked };
    let near = own;
    for (const slot of slots.values()) if (distance(tile, slot.before) < distance(tile, near.before)) near = slot;
    const [across, down] = [near.after.width / near.before.width, near.after.height / near.before.height];
    // One that has the size of the layout there gets the size it has there now. Another one keeps its shape.
    const even = Math.sqrt(across * down);
    const [wider, higher] = isSameSize(tile, near.before) ? [across, down] : [even, even];
    return {
      ...tile,
      x: stays("x") ? own.after.x : clamp(near.after.x + (tile.x - near.before.x) * across, -after.width / 2, after.width / 2),
      y: stays("y") ? own.after.y : clamp(near.after.y + (tile.y - near.before.y) * down, -after.height / 2, after.height / 2),
      width: tile.width * wider, height: tile.height * higher,
      angle: [near, own].find((slot) => Math.abs(slot.before.angle - tile.angle) < SAME_ANGLE)?.after.angle ?? tile.angle,
    };
  });
  // On the way back, one that only had to come to the front for the other shape goes where it was.
  if (isWayBack && tiles.every(({ photoId }, i) => photoId === before.tiles[i]!.photoId)) {
    const order = new Map(after.tiles.map(({ photoId }, i) => [photoId, i]));
    placed.sort((one, other) => order.get(one.photoId)! - order.get(other.photoId)!);
  }
  let anew: Arrangement = { ...after, tiles: placed };
  const partsBefore = partsInSight({ ...arrangement, tiles });
  if (isWayBack) for (const [id, part] of partsInSight(after)) partsBefore.set(id, Math.min(part, partsBefore.get(id)!));
  for (let round = 0; round <= MOST_ROUNDS; round++) {
    const parts = partsInSight(anew);
    const isLost = ({ photoId }: Tile) => parts.get(photoId)! < partsBefore.get(photoId)! * STILL_IN_SIGHT;
    const lost = anew.tiles.filter(isLost);
    if (lost.length === 0) return anew;
    anew = { ...anew, tiles: [...anew.tiles.filter((tile) => !isLost(tile)), ...lost] };
  }
  return null;
}

/** How much of each photo is on the canvas and under no other one. */
function partsInSight({ width, height, outline = "rectangle", tiles }: Arrangement): Map<string, number> {
  const all = tiles.map((tile) => {
    const [cos, sin] = [Math.cos((tile.angle * Math.PI) / 180), Math.sin((tile.angle * Math.PI) / 180)];
    const [across, down] = [(tile.width * Math.abs(cos) + tile.height * Math.abs(sin)) / 2, (tile.width * Math.abs(sin) + tile.height * Math.abs(cos)) / 2];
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

const distance = (one: Tile, other: Tile) => Math.hypot(one.x - other.x, one.y - other.y);
const isSameSize = (one: Tile, other: Tile) => Math.abs(one.width - other.width) < SAME && Math.abs(one.height - other.height) < SAME;
const isSamePlace = (one: Tile, other: Tile) => distance(one, other) < SAME && isSameSize(one, other) && Math.abs(one.angle - other.angle) < SAME_ANGLE;
