import type { Outline, Placements } from "./collage.ts";
import { tilesOverlap } from "./outline.ts";

/** Overlapping by less than this share of a short side is only touching. */
const TOUCHING = 0.005;

/**
 * How high each tile lies: 0 on the canvas, otherwise one more than the highest tile it covers a part of. Tiles on the
 * same level never overlap. Drawing level by level, first all shadows of a level and then its photos, keeps the stacking
 * order, and tiles on the same level never shade each other. Photos in a grid are all on level 0. A tile that lies on
 * another one is raised, so it shades every lower tile near it, also one it only touches.
 */
export function stackLevels(placements: Placements, angles?: Float32Array, outline: Outline = "rectangle"): Uint32Array {
  const count = Math.floor(placements.length / 4);
  const levels = new Uint32Array(count);
  const centerX = new Float64Array(count), centerY = new Float64Array(count);
  const halfWidth = new Float64Array(count), halfHeight = new Float64Array(count);
  const cos = new Float64Array(count), sin = new Float64Array(count);
  const reachX = new Float64Array(count), reachY = new Float64Array(count);
  const isShown = (i: number) => halfWidth[i]! > 0 && halfHeight[i]! > 0 && Number.isFinite(centerX[i]! + centerY[i]! + reachX[i]! + reachY[i]!);
  let reachTotal = 0;
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (let i = 0; i < count; i++) {
    const width = placements[i * 4 + 2]!, height = placements[i * 4 + 3]!;
    centerX[i] = placements[i * 4]! + width / 2;
    centerY[i] = placements[i * 4 + 1]! + height / 2;
    halfWidth[i] = width / 2;
    halfHeight[i] = height / 2;
    const radians = ((angles?.[i] || 0) * Math.PI) / 180;
    cos[i] = Math.cos(radians);
    sin[i] = Math.sin(radians);
    reachX[i] = Math.abs(cos[i]!) * halfWidth[i]! + Math.abs(sin[i]!) * halfHeight[i]!;
    reachY[i] = Math.abs(sin[i]!) * halfWidth[i]! + Math.abs(cos[i]!) * halfHeight[i]!;
    if (!isShown(i)) continue;
    reachTotal += reachX[i]! + reachY[i]!;
    left = Math.min(left, centerX[i]!);
    top = Math.min(top, centerY[i]!);
    right = Math.max(right, centerX[i]!);
    bottom = Math.max(bottom, centerY[i]!);
  }

  const tileAt = (i: number) => ({
    x: centerX[i]!, y: centerY[i]!, width: halfWidth[i]! * 2, height: halfHeight[i]! * 2, angle: angles?.[i] || 0,
  });

  /** Two rectangles are apart when a line along one of their sides fits between them. */
  function overlaps(a: number, b: number): boolean {
    const x = centerX[b]! - centerX[a]!, y = centerY[b]! - centerY[a]!;
    const touching = TOUCHING * 2 * Math.min(halfWidth[a]!, halfHeight[a]!, halfWidth[b]!, halfHeight[b]!);
    if (Math.abs(x) >= reachX[a]! + reachX[b]! - touching || Math.abs(y) >= reachY[a]! + reachY[b]! - touching) return false;
    const alike = Math.abs(cos[a]! * cos[b]! + sin[a]! * sin[b]!), across = Math.abs(sin[a]! * cos[b]! - cos[a]! * sin[b]!);
    const isApart = (tile: number, other: number) =>
      Math.abs(x * cos[tile]! + y * sin[tile]!) >= halfWidth[tile]! + alike * halfWidth[other]! + across * halfHeight[other]! - touching
      || Math.abs(y * cos[tile]! - x * sin[tile]!) >= halfHeight[tile]! + across * halfWidth[other]! + alike * halfHeight[other]! - touching;
    return !isApart(a, b) && !isApart(b, a) && (outline === "rectangle" || tilesOverlap(tileAt(a), tileAt(b), outline, touching));
  }

  // Each tile is only compared with those in the same squares of a grid over the canvas. The squares are about as large
  // as the tiles, so that large tiles don't cover many.
  const across = Math.max(1, Math.floor(Math.min(Math.sqrt(count), ((right - left + bottom - top) / reachTotal) * count / 2) || 1));
  const square = (at: number, start: number, end: number) =>
    end > start ? Math.max(0, Math.min(across - 1, Math.floor(((at - start) / (end - start)) * across))) : 0;
  const tilesIn: number[][] = Array.from({ length: across * across }, () => []);
  const comparedWith = new Int32Array(count).fill(-1);
  for (let i = 0; i < count; i++) {
    if (!isShown(i)) continue;
    const firstColumn = square(centerX[i]! - reachX[i]!, left, right), lastColumn = square(centerX[i]! + reachX[i]!, left, right);
    const firstRow = square(centerY[i]! - reachY[i]!, top, bottom), lastRow = square(centerY[i]! + reachY[i]!, top, bottom);
    let level = 0;
    for (let row = firstRow; row <= lastRow; row++) {
      for (let column = firstColumn; column <= lastColumn; column++) {
        const tiles = tilesIn[row * across + column]!;
        // The latest first: it is often the highest, and then the others need no closer look.
        for (let at = tiles.length - 1; at >= 0; at--) {
          const other = tiles[at]!;
          if (levels[other]! < level || comparedWith[other] === i) continue;
          comparedWith[other] = i;
          if (overlaps(i, other)) level = levels[other]! + 1;
        }
        tiles.push(i);
      }
    }
    levels[i] = level;
  }
  return levels;
}
