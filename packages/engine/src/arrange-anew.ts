import { clamp } from "./arrangement.ts";
import type { Arrangement, Tile } from "./collage.ts";
import { isInOutline } from "./outline.ts";

/** In arrangement pixels and degrees. A photo that is nearer than this to where the layout has it wasn't moved by hand. */
const SAME = 0.5;
const SAME_ANGLE = 0.01;
/** A photo of which more than the first part was in sight must not be left with less than the second one. */
const IN_SIGHT = 0.2;
const HIDDEN = 0.15;
/** How often photos are brought to the front for that. Each can cover another one. */
const MOST_ROUNDS = 3;
/** Points that are looked at along each side of a photo. */
const POINTS = 9;

/**
 * An arrangement for another canvas that fills it: the photos are where the layout has them there, and what was done by hand is
 * done again. A photo goes to the one that it was put next to, or on, and one that nobody would see any more comes to the front. `before` and `after` are what the layout alone gives, for the
 * arrangement's own canvas and for the other one. Null when most photos were moved, because then only the whole
 * of them makes sense, or when some would still be hidden.
 */
export function arrangedAnew(arrangement: Arrangement, before: Arrangement, after: Arrangement): Arrangement | null {
  const slots = new Map(before.tiles.map((tile) => [tile.photoId, { before: tile, after: tile }]));
  for (const tile of after.tiles) {
    const slot = slots.get(tile.photoId);
    if (slot) slot.after = tile;
  }
  const { tiles } = arrangement;
  if (tiles.length !== before.tiles.length || tiles.length !== after.tiles.length || !tiles.every(({ photoId }) => slots.has(photoId))) return null;
  const isUntouched = (tile: Tile) => isSamePlace(tile, slots.get(tile.photoId)!.before);
  if (tiles.filter(isUntouched).length * 2 < tiles.length) return null;

  const placed = tiles.map((tile): Tile => {
    const own = slots.get(tile.photoId)!;
    if (isUntouched(tile)) return { ...own.after, locked: tile.locked };
    let near = own;
    for (const slot of slots.values()) if (distance(tile, slot.before) < distance(tile, near.before)) near = slot;
    const [across, down] = [near.after.width / near.before.width, near.after.height / near.before.height];
    // One that has the size of the layout there gets the size it has there now. Another one keeps its shape.
    const even = Math.sqrt(across * down);
    const [wider, higher] = isSameSize(tile, near.before) ? [across, down] : [even, even];
    return {
      ...tile,
      x: clamp(near.after.x + (tile.x - near.before.x) * across, -after.width / 2, after.width / 2),
      y: clamp(near.after.y + (tile.y - near.before.y) * down, -after.height / 2, after.height / 2),
      width: tile.width * wider, height: tile.height * higher,
      angle: [near, own].find((slot) => Math.abs(slot.before.angle - tile.angle) < SAME_ANGLE)?.after.angle ?? tile.angle,
    };
  });
  let anew: Arrangement = { ...after, tiles: placed };
  const partsBefore = partsInSight(arrangement);
  for (let round = 0; round <= MOST_ROUNDS; round++) {
    const parts = partsInSight(anew);
    const isLost = ({ photoId }: Tile) => parts.get(photoId)! < HIDDEN && partsBefore.get(photoId)! > IN_SIGHT;
    const lost = anew.tiles.filter(isLost);
    if (lost.length === 0) return anew;
    anew = { ...anew, tiles: [...anew.tiles.filter((tile) => !isLost(tile)), ...lost] };
  }
  return null;
}

/** How much of each photo is on the canvas and under no other one. */
function partsInSight({ width, height, outline = "rectangle", tiles }: Arrangement): Map<string, number> {
  const turns = tiles.map((tile) => {
    const radians = (tile.angle * Math.PI) / 180;
    return { tile, cos: Math.cos(radians), sin: Math.sin(radians), reach: Math.hypot(tile.width, tile.height) / 2 };
  });
  return new Map(turns.map(({ tile, cos, sin, reach }, i) => {
    const above = turns.slice(i + 1).filter((other) => Math.abs(tile.x - other.tile.x) < reach + other.reach && Math.abs(tile.y - other.tile.y) < reach + other.reach);
    let [seen, all] = [0, 0];
    for (let point = 0; point < POINTS * POINTS; point++) {
      const right = (((point % POINTS) + 0.5) / POINTS - 0.5) * tile.width, down = ((Math.floor(point / POINTS) + 0.5) / POINTS - 0.5) * tile.height;
      if (!isInOutline(right, down, tile.width, tile.height, outline)) continue;
      all++;
      const x = tile.x + right * cos - down * sin, y = tile.y + right * sin + down * cos;
      if (Math.abs(x) > width / 2 || Math.abs(y) > height / 2) continue;
      if (!above.some(({ tile: other, cos, sin }) => {
        const dx = x - other.x, dy = y - other.y;
        return isInOutline(dx * cos + dy * sin, dy * cos - dx * sin, other.width, other.height, outline);
      })) seen++;
    }
    return [tile.photoId, seen / all];
  }));
}

const distance = (one: Tile, other: Tile) => Math.hypot(one.x - other.x, one.y - other.y);
const isSameSize = (one: Tile, other: Tile) => Math.abs(one.width - other.width) < SAME && Math.abs(one.height - other.height) < SAME;
const isSamePlace = (one: Tile, other: Tile) => distance(one, other) < SAME && isSameSize(one, other) && Math.abs(one.angle - other.angle) < SAME_ANGLE;
