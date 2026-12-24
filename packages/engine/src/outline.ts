import type { Collage, Outline, Tile } from "./collage.ts";

/** How the photos of a collage are cut out. */
export function outlineOf({ outline, layout }: Collage): Outline {
  return outline ?? (layout.kind === "honeycomb" ? "hexagon" : layout.kind === "circles" ? "circle" : "rectangle");
}

/** The corner radius that is drawn. A circle is a rectangle with corners as round as they get, and a hexagon has none. */
export function cornerRadiusOf(collage: Collage): number {
  const outline = outlineOf(collage);
  return outline === "rectangle" ? collage.cornerRadius : outline === "circle" ? ROUNDEST : 0;
}

/** More than half of any tile. Not infinite, because a graphics card may not know that. */
const ROUNDEST = 1e9;

/** Corners of a hexagon around 0, clockwise from the top, in half widths and half heights. */
export const hexagonCorners: readonly (readonly [number, number])[] = [[0, -1], [1, -0.5], [1, 0.5], [0, 1], [-1, 0.5], [-1, -0.5]];

/** Whether a point is in a tile, measured from its center before the tile is turned. */
export function isInOutline(x: number, y: number, width: number, height: number, outline: Outline): boolean {
  if (!(x >= -width / 2 && x < width / 2 && y >= -height / 2 && y < height / 2)) return false;
  if (outline === "hexagon") return Math.abs(y) / height + Math.abs(x) / width / 2 <= 0.5;
  if (outline === "rectangle") return true;
  const radius = Math.min(width, height) / 2;
  return Math.hypot(Math.max(0, Math.abs(x) - width / 2 + radius), Math.max(0, Math.abs(y) - height / 2 + radius)) <= radius;
}

export type PlacedTile = Pick<Tile, "x" | "y" | "width" | "height" | "angle">;

/** Overlapping by less than `tolerance` is only touching. */
export function tilesOverlap(a: PlacedTile, b: PlacedTile, outline: Outline, tolerance: number): boolean {
  const x = b.x - a.x, y = b.y - a.y;
  if (outline === "circle") {
    const reach = (Math.min(a.width, a.height) + Math.min(b.width, b.height)) / 2 - tolerance;
    return distanceBetween(middleLine(a), middleLine(b)) < reach;
  }
  // Two such shapes are apart when a line along one of their sides fits between them.
  return [...sideDirections(a, outline), ...sideDirections(b, outline)].every((direction) => {
    const radians = (direction * Math.PI) / 180;
    const distance = Math.abs(x * Math.cos(radians) + y * Math.sin(radians));
    return distance < reachOf(a, direction, outline) + reachOf(b, direction, outline) - tolerance;
  });
}

/** The directions that sides face, in clockwise degrees from right. Opposite sides count once. */
function sideDirections({ width, height, angle }: PlacedTile, outline: Outline): number[] {
  if (outline === "rectangle") return [angle, angle + 90];
  const slanted = (Math.atan2(width, height / 2) * 180) / Math.PI;
  return [angle, angle + slanted, angle - slanted];
}

/** How far a tile reaches from its center in a direction. */
function reachOf({ width, height, angle }: PlacedTile, direction: number, outline: Outline): number {
  const radians = ((direction - angle) * Math.PI) / 180;
  const cos = Math.abs(Math.cos(radians)), sin = Math.abs(Math.sin(radians));
  if (outline === "rectangle") return (cos * width + sin * height) / 2;
  return Math.max(sin * height, cos * width + (sin * height) / 2) / 2;
}

type Line = readonly [x1: number, y1: number, x2: number, y2: number];

/** A stretched circle is everything within its radius of this line. */
function middleLine({ x, y, width, height, angle }: PlacedTile): Line {
  const radians = ((width >= height ? angle : angle + 90) * Math.PI) / 180;
  const half = Math.abs(width - height) / 2;
  const alongX = half * Math.cos(radians), alongY = half * Math.sin(radians);
  return [x - alongX, y - alongY, x + alongX, y + alongY];
}

function distanceBetween(a: Line, b: Line): number {
  const side = ([x1, y1, x2, y2]: Line, x: number, y: number) => (x2 - x1) * (y - y1) - (y2 - y1) * (x - x1);
  const crosses = (line: Line, other: Line) => side(line, other[0], other[1]) * side(line, other[2], other[3]) < 0;
  if (crosses(a, b) && crosses(b, a)) return 0;
  const toLine = ([x1, y1, x2, y2]: Line, x: number, y: number) => {
    const length = (x2 - x1) ** 2 + (y2 - y1) ** 2;
    const along = length > 0 ? Math.min(1, Math.max(0, ((x - x1) * (x2 - x1) + (y - y1) * (y2 - y1)) / length)) : 0;
    return Math.hypot(x - x1 - along * (x2 - x1), y - y1 - along * (y2 - y1));
  };
  return Math.min(toLine(a, b[0], b[1]), toLine(a, b[2], b[3]), toLine(b, a[0], a[1]), toLine(b, a[2], a[3]));
}
