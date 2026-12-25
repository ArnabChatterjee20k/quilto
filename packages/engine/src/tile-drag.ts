import { canvasArea, clamp, shortestSide, shownTile, tileReach, turned, usualAngle } from "./arrangement.ts";
import type { CanvasArea } from "./arrangement.ts";
import { usableCanvasSide, usableMargin } from "./canvas-side.ts";
import type { Arrangement, Collage, Tile } from "./collage.ts";

/** Sides and corners by compass direction on the tile before it is turned, as in CSS cursor names. */
export type TileHandle = "n" | "ne" | "e" | "se" | "s" | "sw" | "w" | "nw";

/** A line to draw while a tile is snapped to it. Canvas pixels. */
export interface SnapGuide {
  readonly axis: "x" | "y";
  /** Where the line crosses that axis: "x" is a vertical line at x = `at`. */
  readonly at: number;
  /** The line's ends along the other axis: from the snapped tile to what it lines up with. */
  readonly from: number;
  readonly to: number;
}

export interface TileDragStep {
  readonly arrangement: Arrangement;
  readonly guides: readonly SnapGuide[];
}

/** Something to line up with. Its extent along the other axis tells how near it is. */
interface SnapLine {
  readonly at: number;
  readonly from: number;
  readonly to: number;
}

/**
 * One tile picked up: where it was, and what it can snap to. Work that depends on the other tiles is done here, once.
 * Each step takes the arrangement as it is by then and changes only this tile, so photos can come and go during a drag.
 * If this tile is gone or locked by then, a step changes nothing.
 */
export interface TileDrag {
  /** The tile when it was picked up. */
  readonly tile: Tile;
  readonly area: CanvasArea;
  /** Sorted by position. */
  readonly linesX: readonly SnapLine[];
  readonly linesY: readonly SnapLine[];
}

/** Null when the tile is locked or gone. */
export function startTileDrag(arrangement: Arrangement, photoId: string, collage: Collage): TileDrag | null {
  const tile = arrangement.tiles.find((tile) => tile.photoId === photoId);
  if (!tile || tile.locked) return null;
  const canvasWidth = usableCanvasSide(collage.canvas.width);
  const canvasHeight = usableCanvasSide(collage.canvas.height);
  const area = canvasArea(arrangement, collage.canvas);
  const { halfWidth, halfHeight } = area;
  const margin = usableMargin(collage.margin, canvasWidth, canvasHeight) / area.scale;

  const canvasLines = (half: number, otherHalf: number): SnapLine[] =>
    [-half, margin - half, 0, half - margin, half].map((at) => ({ at, from: -otherHalf, to: otherHalf }));
  const linesX = canvasLines(halfWidth, halfHeight);
  const linesY = canvasLines(halfHeight, halfWidth);
  for (const other of arrangement.tiles) {
    if (other === tile) continue;
    const { x, y } = shownTile(other, area);
    const reachX = tileReach(other, 0);
    const reachY = tileReach(other, 90);
    for (const at of [x - reachX, x, x + reachX]) linesX.push({ at, from: y - reachY, to: y + reachY });
    for (const at of [y - reachY, y, y + reachY]) linesY.push({ at, from: x - reachX, to: x + reachX });
  }
  linesX.sort((a, b) => a.at - b.at);
  linesY.sort((a, b) => a.at - b.at);
  return { tile, area, linesX, linesY };
}

/**
 * Moves the tile by canvas pixels since it was picked up. Its center stays on the canvas, so it can always be reached.
 * Edges and center snap to lines within `snapDistance` canvas pixels; 0 turns snapping off.
 */
export function moveTile(
  drag: TileDrag, arrangement: Arrangement, dx: number, dy: number, snapDistance: number,
): TileDragStep {
  const index = draggedIndex(drag, arrangement);
  if (index < 0) return { arrangement, guides: [] };
  const tile = arrangement.tiles[index]!;
  const { area, linesX, linesY } = drag;
  const offsetX = (dx || 0) / area.scale;
  const offsetY = (dy || 0) / area.scale;
  if (offsetX === 0 && offsetY === 0) {
    return { arrangement: withTile(arrangement, index, { ...tile, x: drag.tile.x, y: drag.tile.y }), guides: [] };
  }
  const start = shownTile(drag.tile, area);
  const reachX = tileReach(tile, 0);
  const reachY = tileReach(tile, 90);
  const { x, y } = shownTile({ ...tile, x: start.x + offsetX, y: start.y + offsetY }, area);
  const distance = snapDistance / area.scale;
  const snapX = snapCenter(linesX, x, reachX, y - reachY, y + reachY, distance);
  const snapY = snapCenter(linesY, y, reachY, x - reachX, x + reachX, distance);
  const moved = { ...tile, x: snapX?.center ?? x, y: snapY?.center ?? y };
  const guides = snapGuides(area, moved, snapX?.line ?? null, snapY?.line ?? null);
  return { arrangement: withTile(arrangement, index, keptBeyond(drag, moved)), guides };
}

/**
 * Drags a handle by canvas pixels since the tile was picked up. The opposite corner or side stays where it is.
 * A corner keeps the tile's shape, a side changes it. The moved corner or side snaps as in `moveTile`,
 * except a side that is neither upright nor level, which has nothing to line up with.
 */
export function resizeTile(
  drag: TileDrag, arrangement: Arrangement, handle: TileHandle, dx: number, dy: number, snapDistance: number,
): TileDragStep {
  const index = draggedIndex(drag, arrangement);
  if (index < 0) return { arrangement, guides: [] };
  const { area } = drag;
  const { scale, halfWidth, halfHeight } = area;
  const { x, y, width, height } = drag.tile;
  const start = { ...arrangement.tiles[index]!, x, y, width, height };
  const unchanged = { arrangement: withTile(arrangement, index, start), guides: [] };
  const offsetX = (dx || 0) / scale;
  const offsetY = (dy || 0) / scale;
  if (offsetX === 0 && offsetY === 0) return unchanged;
  const tile = shownTile(start, area);
  const handleX = handle.includes("e") ? 1 : handle.includes("w") ? -1 : 0;
  const handleY = handle.includes("s") ? 1 : handle.includes("n") ? -1 : 0;
  // From the corner or side that stays put, to the one being dragged. Resizing only makes this longer or shorter.
  const span = turned(handleX * tile.width, handleY * tile.height, tile.angle);
  const length = Math.hypot(span.x, span.y);
  const fixedX = tile.x - span.x / 2;
  const fixedY = tile.y - span.y / 2;

  const shortSide = Math.min(handleX ? tile.width : Infinity, handleY ? tile.height : Infinity);
  if (!(shortSide > 0)) return unchanged; // placed on a canvas without size
  let min = Math.min(1, shortestSide(area) / shortSide);
  let max = Infinity;
  // The center moves along with the size and has to stay on the canvas.
  for (const [center, half, spanLength] of [[tile.x, halfWidth, span.x], [tile.y, halfHeight, span.y]] as const) {
    if (Math.abs(spanLength) < length * 1e-9) continue;
    const limits = [-half, half].map((edge) => 1 + ((edge - center) * 2) / spanLength);
    min = Math.max(min, Math.min(1, ...limits));
    max = Math.min(max, Math.max(1, ...limits));
  }
  const along = (offsetX * span.x) / length + (offsetY * span.y) / length;
  if (Number.isNaN(along)) return unchanged;
  let factor = clamp(1 + along / length, min, max);

  const resized = (): Tile => ({
    ...tile,
    x: fixedX + (span.x * factor) / 2,
    y: fixedY + (span.y * factor) / 2,
    width: handleX ? tile.width * factor : tile.width,
    height: handleY ? tile.height * factor : tile.height,
  });
  const isCorner = handleX !== 0 && handleY !== 0;
  if (!isCorner && tile.angle % 90 !== 0) return { arrangement: withTile(arrangement, index, keptBeyond(drag, resized())), guides: [] };

  const unsnapped = resized();
  /** The line for the dragged end on one axis, and the size at which it gets there. */
  const snapEnd = (lines: readonly SnapLine[], fixed: number, spanLength: number, center: number, reach: number) => {
    if (Math.abs(spanLength) < length * 1e-6) return null;
    // Measured along the drag, so that a snap never moves the end by more than the snap distance.
    const distance = ((snapDistance / scale) * Math.abs(spanLength)) / length;
    const ends = [fixed + spanLength * min, fixed + spanLength * max] as const;
    const line = nearestLine(
      lines, fixed + spanLength * factor, distance, Math.min(...ends), Math.max(...ends), center - reach, center + reach);
    return line && { line, factor: (line.at - fixed) / spanLength };
  };
  const snapX = snapEnd(drag.linesX, fixedX, span.x, unsnapped.y, tileReach(unsnapped, 90));
  const snapY = snapEnd(drag.linesY, fixedY, span.y, unsnapped.x, tileReach(unsnapped, 0));
  const nearest = snapX && snapY
    ? Math.abs(snapX.factor - factor) <= Math.abs(snapY.factor - factor) ? snapX : snapY
    : snapX ?? snapY;
  if (nearest) factor = nearest.factor;
  const isReached = (snap: typeof snapX) => snap !== null && Math.abs(snap.factor - factor) < 1e-9;
  const snapped = resized();
  const guides = snapGuides(area, snapped, isReached(snapX) ? snapX!.line : null, isReached(snapY) ? snapY!.line : null);
  return { arrangement: withTile(arrangement, index, keptBeyond(drag, snapped)), guides };
}

/**
 * Turns the tile clockwise by degrees since it was picked up.
 * Multiples of 45 within `snapDegrees` attract it, so it is easy to get straight again; 0 turns that off.
 */
export function turnTile(drag: TileDrag, arrangement: Arrangement, degrees: number, snapDegrees: number): Arrangement {
  const index = draggedIndex(drag, arrangement);
  if (index < 0) return arrangement;
  let { angle } = drag.tile;
  if (Number.isFinite(degrees) && degrees !== 0) {
    angle += degrees;
    const straight = Math.round(angle / 45) * 45;
    angle = usualAngle(Math.abs(angle - straight) <= snapDegrees ? straight : angle);
  }
  return withTile(arrangement, index, { ...arrangement.tiles[index]!, angle });
}

/** Where the dragged tile is by now, or -1 when it is gone or locked. */
function draggedIndex(drag: TileDrag, arrangement: Arrangement): number {
  return arrangement.tiles.findIndex((tile) => tile.photoId === drag.tile.photoId && !tile.locked);
}

/** A tile from beyond this canvas keeps its place there on the axes on which it was not seen to move. */
function keptBeyond({ tile: { x, y }, area }: TileDrag, tile: Tile): Tile {
  const shown = shownTile({ ...tile, x, y }, area);
  const isAt = (place: number, before: number) => Math.abs(place - before) < 1e-9 * (area.halfWidth + area.halfHeight);
  return { ...tile, x: isAt(tile.x, shown.x) ? x : tile.x, y: isAt(tile.y, shown.y) ? y : tile.y };
}

function withTile(arrangement: Arrangement, index: number, tile: Tile): Arrangement {
  return { ...arrangement, tiles: arrangement.tiles.with(index, tile) };
}

function snapGuides(
  { scale, halfWidth, halfHeight }: CanvasArea, tile: Tile, lineX: SnapLine | null, lineY: SnapLine | null,
): SnapGuide[] {
  const guides: SnapGuide[] = [];
  const addGuide = (axis: "x" | "y", line: SnapLine, half: number, otherHalf: number, center: number, reach: number) =>
    guides.push({
      axis,
      at: (line.at + half) * scale,
      from: (Math.min(line.from, center - reach) + otherHalf) * scale,
      to: (Math.max(line.to, center + reach) + otherHalf) * scale,
    });
  if (lineX) addGuide("x", lineX, halfWidth, halfHeight, tile.y, tileReach(tile, 90));
  if (lineY) addGuide("y", lineY, halfHeight, halfWidth, tile.x, tileReach(tile, 0));
  return guides;
}

/**
 * The nearest line for a tile's two edges and center on one axis, and where the center goes.
 * That is never off the canvas: the line at the canvas edge is always nearer.
 */
function snapCenter(
  lines: readonly SnapLine[], center: number, reach: number, from: number, to: number, distance: number,
): { line: SnapLine; center: number } | null {
  let nearest: { line: SnapLine; center: number } | null = null;
  for (const offset of [0, -reach, reach]) {
    const line = nearestLine(lines, center + offset, distance, -Infinity, Infinity, from, to);
    if (!line) continue;
    const snapped = line.at - offset;
    if (!nearest || Math.abs(snapped - center) < Math.abs(nearest.center - center)) nearest = { line, center: snapped };
  }
  return nearest;
}

/**
 * The line nearest to `position`, within `distance` and between `min` and `max`. Only lines of nearby things count:
 * no further away along the other axis than the tile's own length there (`from` to `to`).
 * With 1,000 tiles there would otherwise be a line everywhere.
 */
function nearestLine(
  lines: readonly SnapLine[], position: number, distance: number, min: number, max: number, from: number, to: number,
): SnapLine | null {
  if (!(distance > 0)) return null;
  const last = Math.min(position + distance, max);
  let start = 0;
  for (let end = lines.length; start < end;) {
    const middle = (start + end) >> 1;
    if (lines[middle]!.at < Math.max(position - distance, min)) start = middle + 1;
    else end = middle;
  }
  let nearest: SnapLine | null = null;
  let nearestDistance = Infinity;
  for (let i = start; i < lines.length && lines[i]!.at <= last; i++) {
    const line = lines[i]!;
    const lineDistance = Math.abs(line.at - position);
    if (lineDistance < nearestDistance && Math.max(line.from - to, from - line.to) <= to - from) {
      nearest = line;
      nearestDistance = lineDistance;
    }
  }
  return nearest;
}
