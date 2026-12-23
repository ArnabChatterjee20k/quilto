import { usableCanvasSide } from "./canvas-side.ts";
import type { Arrangement, CanvasSize, Photo, Placements, Point, Tile, TilePlacements, View } from "./collage.ts";
import { cellRatio } from "./slices.ts";

/** Starts from where a layout put the photos on this canvas. */
export function arrangementFrom(photos: readonly Photo[], placements: Placements, canvas: CanvasSize): Arrangement {
  const width = usableCanvasSide(canvas.width);
  const height = usableCanvasSide(canvas.height);
  const tiles = photos.map((photo, i): Tile => {
    const tileWidth = placements[i * 4 + 2]!;
    const tileHeight = placements[i * 4 + 3]!;
    return {
      photoId: photo.id,
      x: placements[i * 4]! + tileWidth / 2 - width / 2,
      y: placements[i * 4 + 1]! + tileHeight / 2 - height / 2,
      width: tileWidth,
      height: tileHeight,
      angle: 0,
      locked: false,
    };
  });
  return { width, height, tiles };
}

/** Canvas pixels per arrangement pixel. */
export function arrangementScale(arrangement: Arrangement, canvas: CanvasSize): number {
  const scale = Math.min(
    usableCanvasSide(canvas.width) / arrangement.width,
    usableCanvasSide(canvas.height) / arrangement.height,
  );
  return scale > 0 && Number.isFinite(scale) ? scale : 1;
}

export function placeTiles(arrangement: Arrangement, canvas: CanvasSize): TilePlacements {
  const { tiles } = arrangement;
  const scale = arrangementScale(arrangement, canvas);
  const centerX = usableCanvasSide(canvas.width) / 2;
  const centerY = usableCanvasSide(canvas.height) / 2;
  const placements = new Float32Array(tiles.length * 4);
  const angles = new Float32Array(tiles.length);
  const photoIds = tiles.map((tile, i) => {
    placements[i * 4] = centerX + (tile.x - tile.width / 2) * scale;
    placements[i * 4 + 1] = centerY + (tile.y - tile.height / 2) * scale;
    placements[i * 4 + 2] = tile.width * scale;
    placements[i * 4 + 3] = tile.height * scale;
    angles[i] = tile.angle;
    return tile.photoId;
  });
  return { photoIds, placements, angles };
}

/** Photo id of the topmost tile at a screen point, or null. Parts hanging over the canvas edge are not drawn, so not found. */
export function tileAt(arrangement: Arrangement, canvas: CanvasSize, view: View, screenPoint: Point): string | null {
  const canvasX = (screenPoint.x - view.offsetX) / view.scale;
  const canvasY = (screenPoint.y - view.offsetY) / view.scale;
  const width = usableCanvasSide(canvas.width);
  const height = usableCanvasSide(canvas.height);
  if (!(canvasX >= 0 && canvasX < width && canvasY >= 0 && canvasY < height)) return null;
  const scale = arrangementScale(arrangement, canvas);
  const x = (canvasX - width / 2) / scale;
  const y = (canvasY - height / 2) / scale;
  const tile = arrangement.tiles.findLast((tile) => {
    const fromCenter = turned(x - tile.x, y - tile.y, -tile.angle);
    return fromCenter.x >= -tile.width / 2 && fromCenter.x < tile.width / 2
      && fromCenter.y >= -tile.height / 2 && fromCenter.y < tile.height / 2;
  });
  return tile?.photoId ?? null;
}

/**
 * Drops the tiles of photos that are gone and puts new photos on top, spread out from the center.
 * All other tiles stay as they are. Call it when photos change and when coming back from another layout.
 */
export function matchPhotos(arrangement: Arrangement, photos: readonly Photo[]): Arrangement {
  const photoIds = new Set(photos.map((photo) => photo.id));
  const kept = arrangement.tiles.filter((tile) => photoIds.has(tile.photoId));
  const placedIds = new Set(kept.map((tile) => tile.photoId));
  const added = photos.filter((photo) => !placedIds.has(photo.id));
  if (added.length === 0 && kept.length === arrangement.tiles.length) return arrangement;

  const { width, height } = arrangement;
  // About the size a grid would give them.
  const side = Math.min(Math.sqrt((width / photos.length) * height), Math.min(width, height) / 2);
  let spot = 0;
  const tiles = added.map((photo): Tile => {
    const ratio = Math.sqrt(cellRatio(photo, 1 / 3, 3));
    const tile = { photoId: photo.id, width: side * ratio, height: side / ratio, angle: 0, locked: false };
    for (;;) {
      // A sunflower spiral: spots are evenly spread, and the last one reaches the edge.
      const reach = Math.sqrt(Math.min(1, spot / photos.length)) / 2;
      const turn = spot * Math.PI * (3 - Math.sqrt(5));
      const x = (width - tile.width) * reach * Math.cos(turn);
      const y = (height - tile.height) * reach * Math.sin(turn);
      spot++;
      const hidesTile = kept.some((other) => Math.abs(other.x - x) < side / 4 && Math.abs(other.y - y) < side / 4);
      if (!hidesTile || spot > photos.length * 2) return { ...tile, x, y };
    }
  });
  return { width, height, tiles: [...kept, ...tiles] };
}

/**
 * Changes what a tile covers. "forward" and "backward" pass the next tile that overlaps it,
 * because passing any other tile would look like nothing happened. Locked tiles stay.
 */
export function restackTile(
  arrangement: Arrangement, photoId: string, to: "front" | "forward" | "backward" | "back",
): Arrangement {
  const { tiles } = arrangement;
  const index = tiles.findIndex((tile) => tile.photoId === photoId);
  const tile = tiles[index];
  if (!tile || tile.locked) return arrangement;
  // Layouts are placed in 32-bit numbers, so neighbors that only touch can overlap by a rounding error.
  const touching = (arrangement.width + arrangement.height) * 1e-6;
  const overlaps = (other: Tile) => tilesOverlap(tile, other, touching);
  let target: number;
  switch (to) {
    case "front": target = tiles.length - 1; break;
    case "back": target = 0; break;
    case "forward": target = tiles.findIndex((other, i) => i > index && overlaps(other)); break;
    case "backward": target = tiles.findLastIndex((other, i) => i < index && overlaps(other)); break;
  }
  if (target < 0 || target === index) return arrangement;
  const restacked = tiles.toSpliced(index, 1);
  restacked.splice(target, 0, tile);
  return { ...arrangement, tiles: restacked };
}

export function setTileLocked(arrangement: Arrangement, photoId: string, locked: boolean): Arrangement {
  const index = arrangement.tiles.findIndex((tile) => tile.photoId === photoId);
  const tile = arrangement.tiles[index];
  if (!tile || tile.locked === locked) return arrangement;
  return { ...arrangement, tiles: arrangement.tiles.with(index, { ...tile, locked }) };
}

/** Turns a vector clockwise, y pointing down. */
export function turned(x: number, y: number, degrees: number): Point {
  const radians = (degrees * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  return { x: x * cos - y * sin, y: x * sin + y * cos };
}

/** How far a tile reaches from its center in a direction: 0 is right, 90 is down. */
export function tileReach(tile: Tile, direction: number): number {
  const radians = ((direction - tile.angle) * Math.PI) / 180;
  return (Math.abs(Math.cos(radians)) * tile.width + Math.abs(Math.sin(radians)) * tile.height) / 2;
}

/** Two rectangles are apart when a line along one of their sides fits between them. */
function tilesOverlap(a: Tile, b: Tile, tolerance: number): boolean {
  return [a.angle, a.angle + 90, b.angle, b.angle + 90].every((direction) => {
    const distance = Math.abs(turned(b.x - a.x, b.y - a.y, -direction).x);
    return distance < tileReach(a, direction) + tileReach(b, direction) - tolerance;
  });
}
