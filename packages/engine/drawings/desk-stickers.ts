import { ellipse, moved, polygon } from "./path-shapes.ts";
import type { StickerPart } from "../src/sticker-drawing.ts";
import type { DrawnSticker } from "./stickers.ts";

/** Things that lie on a table, drawn as they look from above: with their own shadow, and light from the upper left. */
const black = (opacity: number, path: string, line?: number): StickerPart => ({ tone: "black", opacity, path, ...(line !== undefined && { line }) });
const white = (opacity: number, path: string, line?: number): StickerPart => ({ tone: "white", opacity, path, ...(line !== undefined && { line }) });
const see = (tone: StickerPart["tone"], opacity: number, path: string, line?: number): StickerPart => ({ tone, opacity, path, ...(line !== undefined && { line }) });
const own = (tone: StickerPart["tone"], path: string, line?: number): StickerPart => ({ tone, path, ...(line !== undefined && { line }) });
/** Softer the farther out, for something so high above the table. `line` is for something that is only a line. */
const shadowOf = (path: string, high: number, strength = 0.09, line = 0): StickerPart[] =>
  [2.6, 1.7, 0.9, 0.2].map((wide) => black(strength, moved(path, { right: high * 0.6, down: high }), line + wide * high));

/** From left to right, with teeth at both ends. */
function tapeShape(): string {
  const teeth = (x: number, out: number): [number, number][] => Array.from({ length: 13 }, (_, i) => [x + (i % 2 ? out : 0), 10 + i * 2.5]);
  return polygon([...teeth(4, 2.4), ...teeth(126, -2.4).reverse()], 0.2);
}
const tapeStripe = (i: number) => `M${8 + i * 14} 40 L${23 + i * 14} 10 H${29.5 + i * 14} L${14.5 + i * 14} 40 Z`;

const wire = "M31 26 V78 C31 98 9 98 9 78 V20 C9 -4 41 -4 41 20 V66";

const stem = "M52 118 C50 92 46 62 50 34 C51 24 54 14 60 6";
/** Along the x axis from 0. */
const leafShape = (long: number, wide: number) => `M0 0 C${long * 0.18} ${-wide * 0.9} ${long * 0.7} ${-wide} ${long} 0 C${long * 0.7} ${wide} ${long * 0.18} ${wide * 0.9} 0 0 Z`;
const leaves = ([[51, 104, -28, 33], [51, 100, 206, 31], [48.5, 84, -34, 31], [48.5, 80, 214, 32], [48, 63, -40, 29], [48, 59, 221, 28], [49.5, 43, -46, 26], [49.5, 40, 228, 25], [52.5, 26, -50, 21], [52.5, 23, 234, 20], [58, 10, -62, 19]] as const)
  .map(([x, y, turn, long], i) => ({
    tone: (["color", "dark", "color", "light"] as const)[i % 4]!,
    // Turned around the middle of the unit square, so its own start goes there first.
    place: (path: string) => moved(moved(path, { right: 50, down: 50 }), { turn, right: x - 50, down: y - 50 }), long,
  }));

/** A ring that a cup left: wider and darker in places, and open where the cup was dry. */
const ring = (start: number, end: number, radius: number, x = 50, y = 50) => {
  const at = (turn: number) => `${x + radius * Math.cos(turn)} ${y + radius * Math.sin(turn)}`;
  return `M${at(start)} A${radius} ${radius} 0 ${end - start > Math.PI ? 1 : 0} 1 ${at(end)}`;
};

const pencil = polygon([[4, 8], [160, 8], [190, 16], [160, 24], [4, 24]], 0.8);
const box = (x: number, y: number, width: number, height: number) => `M${x} ${y} H${x + width} V${y + height} H${x} Z`;

export const deskDrawings = {
  "paper-tape": {
    name: "Paper tape", group: "desk", color: "#e5a79b", box: [3, 9, 124, 32],
    parts: [
      ...shadowOf(tapeShape(), 1.1, 0.07), see("color", 0.9, tapeShape()), ...[0, 1, 2, 3, 4, 5, 6].map((i) => see("light", 0.72, tapeStripe(i))),
      white(0.16, "M6 14 H124", 3), black(0.05, "M6 36 H124", 4), white(0.12, "M20 21 H96", 0.7), black(0.05, "M34 29 H118", 0.6),
    ],
  },
  "paper-clip": {
    name: "Paper clip", group: "desk", color: "#9aa0a8", box: [6.4, -0.6, 37.2, 96.2],
    parts: [...shadowOf(wire, 2.2, 0.09, 3.4), own("dark", wire, 4.6), own("color", wire, 3.3), white(0.85, moved(wire, { right: -0.6, down: -0.6 }), 1)],
  },
  "pressed-leaves": {
    name: "Pressed leaves", group: "desk", color: "#8fa386", box: [21.6, -7.2, 59, 126.2],
    parts: [
      ...shadowOf(stem, 1.6, 0.07, 1.4), ...leaves.flatMap(({ place, long }) => shadowOf(place(leafShape(long, long * 0.34)), 1.7, 0.05)), own("dark", stem, 1.7), white(0.2, stem, 0.5),
      ...leaves.flatMap(({ tone, place, long }) => [
        own(tone, place(leafShape(long, long * 0.34))), black(0.09, place(`M0 0 C${long * 0.18} ${long * 0.3} ${long * 0.7} ${long * 0.34} ${long} 0 Z`)), white(0.38, place(`M1 0 H${long * 0.94}`), 0.6),
        ...[0.25, 0.42, 0.59, 0.75].map((part) => white(0.2, place(`M${long * part} 0 L${long * (part + 0.14)} ${-long * 0.17} M${long * part} 0 L${long * (part + 0.14)} ${long * 0.17}`), 0.35)),
      ]),
    ],
  },
  "coffee-ring": {
    name: "Coffee ring", group: "desk", color: "#7a4a24", box: [3.3, 3.4, 100.3, 93.2],
    parts: [
      see("color", 0.05, ellipse(50, 50, 43, 43)), see("color", 0.22, ring(0.5, 5.9, 44), 3.4), see("color", 0.2, ring(1.2, 4.4, 44.6), 4.8), see("color", 0.22, ring(2.2, 3.6, 43.6), 6), see("color", 0.42, ring(0.7, 5.6, 46), 0.7),
      see("color", 0.3, ring(1.4, 4.9, 42), 0.6), see("color", 0.3, ellipse(100, 66, 3.1, 2.9)), see("color", 0.45, "M97 66 A3.1 2.9 0 1 1 103 66", 0.5), see("color", 0.32, ellipse(106, 75, 1.4, 1.3)), see("color", 0.3, ellipse(95, 80, 0.9, 0.9)),
    ],
  },
  "pencil": {
    name: "Pencil", group: "desk", color: "#dba62e", box: [3.6, 7.2, 186.5, 17.7],
    parts: [
      ...shadowOf(pencil, 3, 0.085), own("color", box(26, 8, 134, 16)), white(0.28, box(26, 8, 134, 4.6)), black(0.2, box(26, 19, 134, 5)), white(0.4, "M26 12.6 H158", 0.5), black(0.12, "M26 19 H158", 0.5),
      own("light", "M160 8 L190 16 L160 24 Q163 21.3 160 18.8 Q163 16 160 13 Q163 10.6 160 8 Z"), black(0.14, "M160 24 L190 16 L160 18.8 Q163 21.3 160 24 Z"), black(0.78, "M181 13.6 L190 16 L181 18.4 Q183 16 181 13.6 Z"),
      own("light", box(13, 7.6, 13, 16.8)), black(0.34, box(13, 7.6, 13, 16.8)), white(0.5, box(13, 9.6, 13, 3)), black(0.3, "M16 7.6 V24.4 M19.5 7.6 V24.4 M23 7.6 V24.4", 0.8),
      own("light", "M13 8 H8 Q4 8 4 12 V20 Q4 24 8 24 H13 Z"), see("dark", 0.35, "M13 8 H8 Q4 8 4 12 V20 Q4 24 8 24 H13 Z"), black(0.16, "M13 24 H8 Q4 24 4 20 V19 H13 Z"), white(0.25, "M6.5 11.5 H13", 2),
    ],
  },
} as const satisfies Record<string, Omit<DrawnSticker, "isLater">>;
