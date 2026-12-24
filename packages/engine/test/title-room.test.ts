import { expect, it } from "vitest";
import { placeLayout } from "../src/index.ts";
import type { CanvasSize, Collage, Layout, Photo, TitleRoom } from "../src/index.ts";

const layouts: Layout[] = [
  { kind: "grid", columns: "auto" }, { kind: "grid", columns: 3 }, { kind: "justified", rows: "auto" }, { kind: "masonry", columns: "auto" }, { kind: "mosaic", seed: 3 },
  { kind: "feature", at: "corner" }, { kind: "feature", at: "center" }, { kind: "feature", at: "spread", large: 3, size: -40 }, { kind: "scatter" }, { kind: "honeycomb" }, { kind: "circles" },
];
const canvases: CanvasSize[] = [{ width: 4724, height: 3543 }, { width: 1080, height: 1920 }, { width: 3000, height: 1500 }];
const shapes = [[4000, 3000], [3000, 4000], [3000, 3000], [6000, 2000]] as const;
const photos = (count: number): Photo[] => Array.from({ length: count }, (_, i) => ({ id: `${i}`, width: shapes[i % 4]![0], height: shapes[i % 4]![1] }));
const collage = (canvas: CanvasSize, layout: Layout, titleRoom?: TitleRoom): Collage => ({
  canvas, layout, gap: 20, margin: 60, cornerRadius: 0, background: [1, 1, 1, 1], ...(titleRoom && { titleRoom }),
});

/** From the top of the highest photo to the bottom of the lowest. Corners of turned photos can hang over a little. */
function reach(count: number, input: Collage): [top: number, bottom: number] {
  const { placements } = placeLayout(photos(count), input);
  const tops = Array.from({ length: count }, (_, i) => placements[i * 4 + 1]!);
  return [Math.min(...tops), Math.max(...tops.map((top, i) => top + placements[i * 4 + 3]!))];
}

it("no layout puts a photo into the title's room, and photos fill the rest", () => {
  for (const canvas of canvases) for (const layout of layouts) for (const count of [1, 2, 5, 12, 60]) {
    const height = canvas.height * 0.15;
    const over = layout.kind === "scatter" ? canvas.height * 0.06 : 1;
    const what = `${layout.kind}, ${count} photos, ${canvas.width} x ${canvas.height}`;
    const [top, bottom] = reach(count, collage(canvas, layout, { side: "top", height }));
    expect(top, what).toBeGreaterThan(60 + height - over);
    expect(bottom, what).toBeLessThan(canvas.height - 60 + over);
    const [topBelow, bottomBelow] = reach(count, collage(canvas, layout, { side: "bottom", height }));
    expect(bottomBelow, what).toBeLessThan(canvas.height - 60 - height + over);
    // The same picture, only higher up.
    expect(Math.abs(topBelow - (top - height)), what).toBeLessThan(1);
    expect(Math.abs(bottomBelow - (bottom - height)), what).toBeLessThan(1);
    if (layout.kind !== "scatter" && layout.kind !== "honeycomb" && layout.kind !== "circles") {
      expect(top, what).toBeCloseTo(60 + height, 0);
      expect(bottom, what).toBeCloseTo(canvas.height - 60, 0);
    }
  }
});

it("room without a height changes nothing, whatever it says", () => {
  for (const layout of layouts) {
    const plain = placeLayout(photos(7), collage(canvases[0]!, layout));
    for (const height of [0, -500, NaN]) expect(placeLayout(photos(7), collage(canvases[0]!, layout, { side: "top", height }))).toEqual(plain);
  }
});

it("however high the title is, photos keep some of the canvas", () => {
  for (const layout of layouts) for (const height of [1e4, 1e30, Infinity]) for (const side of ["top", "bottom"] as const) {
    const { placements } = placeLayout(photos(9), collage(canvases[2]!, layout, { side, height }));
    expect(placements.every(Number.isFinite)).toBe(true);
    for (let i = 0; i < 9; i++) expect(Math.min(placements[i * 4 + 2]!, placements[i * 4 + 3]!), layout.kind).toBeGreaterThan(30);
  }
});
