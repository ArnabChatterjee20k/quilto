import { usableCanvasSide } from "./canvas-side.ts";
import type { Arrangement, CanvasSize, Outline, Photo, Placements, Point, Tile, TilePlacements, View } from "./collage.ts";
import { HEXAGON_HEIGHT } from "./honeycomb.ts";
import { isInOutline, tilesOverlap } from "./outline.ts";
import { cellRatio } from "./slices.ts";

/** A side cannot be made shorter than this share of the canvas's short side, unless it already is. */
export const minTileShare = 0.02;

/** The canvas as the arrangement sees it, centered on it. Lengths are in arrangement pixels. */
export interface CanvasArea {
  /** Canvas pixels per arrangement pixel. */
  readonly scale: number;
  readonly halfWidth: number;
  readonly halfHeight: number;
}

/** Starts from where a layout put the photos on this canvas. Without angles they are straight, and without an outline rectangles. */
export function arrangementFrom(
  photos: readonly Photo[], placements: Placements, canvas: CanvasSize, angles?: Float32Array, outline: Outline = "rectangle",
): Arrangement {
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
      angle: angles?.[i] ?? 0,
      locked: false,
    };
  });
  return { width, height, ...(outline === "rectangle" ? {} : { outline }), tiles };
}

export function canvasArea(arrangement: Arrangement, canvas: CanvasSize): CanvasArea {
  const width = usableCanvasSide(canvas.width);
  const height = usableCanvasSide(canvas.height);
  const fit = Math.min(width / arrangement.width, height / arrangement.height);
  const scale = fit > 0 && Number.isFinite(fit) ? fit : 1;
  return { scale, halfWidth: width / scale / 2, halfHeight: height / scale / 2 };
}

/** The tile as it is shown: with its center on the canvas. */
export function shownTile(tile: Tile, { halfWidth, halfHeight }: CanvasArea): Tile {
  const x = clamp(tile.x, -halfWidth, halfWidth);
  const y = clamp(tile.y, -halfHeight, halfHeight);
  return x === tile.x && y === tile.y ? tile : { ...tile, x, y };
}

export function placeTiles(arrangement: Arrangement, canvas: CanvasSize): TilePlacements {
  const { tiles } = arrangement;
  const area = canvasArea(arrangement, canvas);
  const { scale } = area;
  const placements = new Float32Array(tiles.length * 4);
  const angles = new Float32Array(tiles.length);
  const photoIds = tiles.map((tile, i) => {
    const { x, y } = shownTile(tile, area);
    placements[i * 4] = (area.halfWidth + x - tile.width / 2) * scale;
    placements[i * 4 + 1] = (area.halfHeight + y - tile.height / 2) * scale;
    placements[i * 4 + 2] = tile.width * scale;
    placements[i * 4 + 3] = tile.height * scale;
    angles[i] = tile.angle;
    return tile.photoId;
  });
  return { photoIds, placements, angles };
}

/** Photo id of the topmost tile at a screen point, or null. Parts hanging over the canvas edge are not drawn, so not found. */
export function tileAt(arrangement: Arrangement, canvas: CanvasSize, view: View, screenPoint: Point): string | null {
  const area = canvasArea(arrangement, canvas);
  const { scale, halfWidth, halfHeight } = area;
  const x = (screenPoint.x - view.offsetX) / view.scale / scale - halfWidth;
  const y = (screenPoint.y - view.offsetY) / view.scale / scale - halfHeight;
  if (!(x >= -halfWidth && x < halfWidth && y >= -halfHeight && y < halfHeight)) return null;
  const tile = arrangement.tiles.findLast((tile) => {
    const shown = shownTile(tile, area);
    const fromCenter = turned(x - shown.x, y - shown.y, -tile.angle);
    return isInOutline(fromCenter.x, fromCenter.y, tile.width, tile.height, arrangement.outline ?? "rectangle");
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
  // Hexagons and circles as regular as the ones they join.
  const shape = arrangement.outline === "hexagon" ? 1 / HEXAGON_HEIGHT : arrangement.outline === "circle" ? 1 : undefined;
  let spot = 0;
  const tiles = added.map((photo): Tile => {
    const ratio = Math.sqrt(shape ?? cellRatio(photo, 1 / 3, 3));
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
  return { ...arrangement, tiles: [...kept, ...tiles] };
}

/**
 * Changes what a tile covers. "forward" and "backward" pass the next tile that overlaps it,
 * because passing any other tile would look like nothing happened on this canvas. Locked tiles stay.
 */
export function restackTile(
  arrangement: Arrangement, canvas: CanvasSize, photoId: string, to: "front" | "forward" | "backward" | "back",
): Arrangement {
  const { tiles } = arrangement;
  const index = tiles.findIndex((tile) => tile.photoId === photoId);
  const tile = tiles[index];
  if (!tile || tile.locked) return arrangement;
  // Layouts are placed in 32-bit numbers, so neighbors that only touch can overlap by a rounding error.
  const touching = (arrangement.width + arrangement.height) * 1e-6;
  const area = canvasArea(arrangement, canvas);
  const shown = shownTile(tile, area);
  const overlaps = (other: Tile) => tilesOverlap(shown, shownTile(other, area), arrangement.outline ?? "rectangle", touching);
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

/**
 * Sets a tile's exact width and height, in canvas pixels before turning, and angle, in clockwise degrees.
 * What is left out or not a number stays, and so does the center. A side is kept between the smallest size and
 * 10 times the canvas's long side. With `keepsShape`, one side is enough and the other follows, so both stop when
 * one reaches its smallest or largest size. Locked tiles stay as they are.
 */
export function setTileShape(
  arrangement: Arrangement, canvas: CanvasSize, photoId: string,
  shape: { readonly width?: number; readonly height?: number; readonly angle?: number; readonly keepsShape?: boolean },
): Arrangement {
  const index = arrangement.tiles.findIndex((tile) => tile.photoId === photoId);
  const tile = arrangement.tiles[index];
  if (!tile || tile.locked) return arrangement;
  const area = canvasArea(arrangement, canvas);
  const longest = Math.max(area.halfWidth, area.halfHeight) * 20;
  const side = (asked: number | undefined, present: number) =>
    asked === undefined || Number.isNaN(asked)
      ? present
      : clamp(asked / area.scale, Math.min(shortestSide(area), present), Math.max(longest, present));
  let width = side(shape.width, tile.width);
  let height = side(shape.height, tile.height);
  const [short, long] = [Math.min(tile.width, tile.height), Math.max(tile.width, tile.height)];
  if (shape.keepsShape && short > 0) {
    const asked = width !== tile.width ? width / tile.width : height / tile.height;
    const factor = clamp(asked, Math.min(1, shortestSide(area) / short), Math.max(1, longest / long));
    width = tile.width * factor;
    height = tile.height * factor;
  }
  const angle = shape.angle !== undefined && Number.isFinite(shape.angle) ? usualAngle(shape.angle) : tile.angle;
  return { ...arrangement, tiles: arrangement.tiles.with(index, { ...tile, width, height, angle }) };
}

/** The smallest a side can be made, in arrangement pixels. */
export function shortestSide({ halfWidth, halfHeight }: CanvasArea): number {
  return Math.min(halfWidth, halfHeight) * 2 * minTileShare;
}

/** The same angle, from -180 up to 180 degrees. One that already is comes back exactly as it was. */
export function usualAngle(degrees: number): number {
  if (degrees >= -180 && degrees < 180) return degrees + 0; // Not -0.
  // Going around leaves a rounding error, and 33.3 has to stay readable in a file.
  const around = (((degrees + 180) % 360) + 360) % 360 - 180;
  const rounded = Math.round(around * 1e9) / 1e9;
  return rounded === 180 ? -180 : rounded + 0;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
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
