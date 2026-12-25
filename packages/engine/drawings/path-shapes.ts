import paper from "paper";

/** Parts of drawings as SVG paths with only absolute M, L, H, V, C, Q, A and Z, so `moved` can read them. */

type Point = readonly [x: number, y: number];

const short = (value: number) => `${Math.round(value * 1000) / 1000}`;

export const circle = (x: number, y: number, radius: number) => ellipse(x, y, radius, radius);

export function ellipse(x: number, y: number, radiusX: number, radiusY: number): string {
  const half = (to: number) => `A${radiusX} ${radiusY} 0 1 1 ${to} ${y}`;
  return `M${x - radiusX} ${y} ${half(x + radiusX)} ${half(x - radiusX)} Z`;
}

export const box = (x: number, y: number, width: number, height: number, radius: number) =>
  polygon([[x, y], [x + width, y], [x + width, y + height], [x, y + height]], radius);

/** A closed shape whose corners are as round as `radius`, or as the sides beside them allow. */
export function polygon(corners: readonly Point[], radius: number): string {
  const parts = corners.map((corner, i) => {
    const towards = ([x, y]: Point) => {
      const length = Math.hypot(x - corner[0], y - corner[1]);
      const part = Math.min(radius, length / 2) / length;
      return `${short(corner[0] + (x - corner[0]) * part)} ${short(corner[1] + (y - corner[1]) * part)}`;
    };
    return `${i ? "L" : "M"}${towards(corners.at(i - 1)!)} Q${short(corner[0])} ${short(corner[1])} ${towards(corners[(i + 1) % corners.length]!)}`;
  });
  return `${parts.join(" ")} Z`;
}

/** The corners of a star around (x, y), its first point at the top. */
export function starCorners(x: number, y: number, points: number, outer: number, inner: number, wide = 1): Point[] {
  return Array.from({ length: points * 2 }, (_, i) => {
    const [turn, reach] = [(i * Math.PI) / points, i % 2 ? inner : outer];
    return [x + Math.sin(turn) * reach * wide, y - Math.cos(turn) * reach];
  });
}

export interface Move {
  readonly right?: number;
  readonly down?: number;
  /** Around (50, 50), as is `turn` in clockwise degrees. Before it is moved. */
  readonly scale?: number;
  readonly turn?: number;
  readonly isMirrored?: boolean;
}

/** The same path at another place. */
export function moved(path: string, { right = 0, down = 0, scale = 1, turn = 0, isMirrored = false }: Move): string {
  const [cos, sin] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)];
  const mirror = isMirrored ? -1 : 1;
  let at: Point = [0, 0];
  const place = (x: number, y: number) => {
    at = [x, y];
    const [fromMiddleX, fromMiddleY] = [(x - 50) * mirror * scale, (y - 50) * scale];
    return `${short(50 + right + fromMiddleX * cos - fromMiddleY * sin)} ${short(50 + down + fromMiddleX * sin + fromMiddleY * cos)}`;
  };
  return path.replace(/([MLHVCQAZ])([^MLHVCQAZ]*)/g, (_, command: string, rest: string) => {
    const numbers = (rest.match(/-?[\d.]+/g) ?? []).map(Number);
    if (command === "H") return `L${place(numbers[0]!, at[1])} `;
    if (command === "V") return `L${place(at[0], numbers[0]!)} `;
    if (command === "A") {
      const [radiusX, radiusY, angle, isLarge, isClockwise, x, y] = numbers as [number, number, number, number, number, number, number];
      return `A${short(radiusX * scale)} ${short(radiusY * scale)} ${angle * mirror + turn} ${isLarge} ${isMirrored ? 1 - isClockwise : isClockwise} ${place(x, y)} `;
    }
    const points = Array.from({ length: numbers.length / 2 }, (_, i) => place(numbers[i * 2]!, numbers[i * 2 + 1]!));
    return `${command}${points.join(" ")} `;
  });
}

/** The same path so many times, turned evenly around (50, 50). */
export const around = (path: string, count: number, start = 0) => Array.from({ length: count }, (_, i) => moved(path, { turn: start + (i * 360) / count })).join(" ");

/** The band with this width along a straight line. */
export function strip([x1, y1]: Point, [x2, y2]: Point, width: number): string {
  const [across, down] = [((y1 - y2) * width) / 2 / Math.hypot(x2 - x1, y2 - y1), ((x2 - x1) * width) / 2 / Math.hypot(x2 - x1, y2 - y1)];
  return `M${x1 + across} ${y1 + down} L${x2 + across} ${y2 + down} L${x2 - across} ${y2 - down} L${x1 - across} ${y1 - down} Z`;
}

paper.setup(new paper.Size(1, 1));

/** Smaller pieces look like dirt. */
const LEAST_AREA = 14;

/** What is inside of both. */
export const both = (one: string, other: string) => combined(one, other, "intersect");
/** What is inside of the first one only. */
export const without = (one: string, other: string) => combined(one, other, "subtract");

function combined(one: string, other: string, how: "intersect" | "subtract"): string {
  const shape = new paper.CompoundPath(one)[how](new paper.CompoundPath(other));
  const pieces = shape.children ? (shape.children as paper.Path[]) : [shape as paper.Path];
  const seen = pieces.filter(({ area }) => Math.abs(area) >= LEAST_AREA);
  if (seen.length === 0) throw new Error("Nothing is left of the shape.");
  return seen.map(({ pathData }) => pathData).join("");
}
