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

it("turned photos stay off a title that keeps their corners out, and still come close to it", () => {
  const cornersOf = (count: number, input: Collage) => {
    const { placements, angles } = placeLayout(photos(count), input);
    return Array.from(angles, (angle, i) => {
      const [, y, width, height] = placements.subarray(i * 4, i * 4 + 4) as unknown as [number, number, number, number];
      const turn = (Math.abs(angle) * Math.PI) / 180;
      const half = (Math.sin(turn) * width + Math.cos(turn) * height) / 2;
      return [y + height / 2 - half, y + height / 2 + half] as const;
    });
  };
  for (const canvas of [...canvases, { width: 2160, height: 2160 }, { width: 400, height: 1600 }])
    for (const count of [1, 2, 3, 4, 5, 6, 7, 9, 12, 24, 60, 300, 1000])
      for (const margin of [0, 60])
        for (const share of [0.08, 0.25, 0.4]) {
          const what = `${count} photos, ${canvas.width} x ${canvas.height}, margin ${margin}, ${share}`;
          const height = canvas.height * share;
          const withRoom = (side: "top" | "bottom") => ({ ...collage(canvas, { kind: "scatter" }, { side, height, keepsCornersOut: true }), margin });
          const below = Math.min(...cornersOf(count, withRoom("top")).map(([top]) => top)) - margin - height;
          const above = canvas.height - margin - height - Math.max(...cornersOf(count, withRoom("bottom")).map(([, bottom]) => bottom));
          for (const free of [below, above]) {
            expect(free, what).toBeGreaterThan(-canvas.height * 0.0005);
            if (count > 1) expect(free, what).toBeLessThan(canvas.height * 0.04);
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

/** In rows, a photo and the one to its right begin and end at the same height. In columns, that goes for the sides of the one below it. */
function areRows(placements: ArrayLike<number>, large: number): boolean {
  const key = (...lengths: number[]) => lengths.map((length) => Math.round(length * 10)).join(" ");
  const tiles = Array.from({ length: placements.length / 4 - large }, (_, i) => [0, 1, 2, 3].map((side) => placements[(i + large) * 4 + side]!) as [number, number, number, number]);
  const [starts, tops] = [new Set(tiles.map(([x, y, , height]) => key(x, y, height))), new Set(tiles.map(([x, y, width]) => key(x, y, width)))];
  const hasNear = (known: ReadonlySet<string>, first: number, second: number, third: number, moves: "first" | "second") =>
    [-0.1, 0, 0.1].some((off) => known.has(key(first + (moves === "first" ? off : 0), second + (moves === "second" ? off : 0), third)));
  const beside = tiles.filter(([x, y, width, height]) => hasNear(starts, x + width, y, height, "first")).length;
  const below = tiles.filter(([x, y, width, height]) => hasNear(tops, x, y + height, width, "second")).length;
  return beside > below;
}

it.each([90, 191, 1000])("in Large photos with %i photos, no title turns rows into columns, or columns into rows", (count) => {
  const seen = new Set<boolean>();
  for (const canvas of [...canvases, { width: 6000, height: 4000 }, { width: 2160, height: 2160 }, { width: 2400, height: 3000 }])
    for (const at of ["corner", "center"] as const)
      for (const large of [1, 2, 5])
        for (const [mix, shapes] of Object.entries({ mixed: [4 / 3, 3 / 4, 3 / 2, 2 / 3], upright: [3 / 4, 3 / 4, 2 / 3, 4 / 3], wide: [3 / 2, 4 / 3, 16 / 9, 3 / 4] })) {
          const photos = Array.from({ length: count }, (_, i): Photo => ({ id: `${i}`, width: 1000 * shapes[(i * i + (i >> 2)) % 4]!, height: 1000 }));
          const rowsWith = (part: number, margin: number) =>
            areRows(placeLayout(photos, { ...collage(canvas, { kind: "feature", at, large }, part > 0 ? { side: "top", height: canvas.height * part } : undefined), margin, gap: 0 }).placements, large);
          for (const [part, margin] of [[0.05, 60], [0.12, 0], [0.25, 60], [0.4, 0]] as const) {
            const plain = rowsWith(0, margin);
            seen.add(plain);
            expect.soft(rowsWith(part, margin), `${canvas.width} x ${canvas.height}, ${at}, ${large} large, ${mix}, title ${part}, margin ${margin}`).toBe(plain);
          }
        }
  expect(seen.size).toBe(2);
}, 120_000);

it("a title in Large photos takes about its own part of each wide photo, and no more", () => {
  const photos = Array.from({ length: 191 }, (_, i): Photo => ({ id: `${i}`, width: [900, 1600, 1200, 900][i % 4]!, height: [1200, 1200, 900, 1200][i % 4]! }));
  for (const canvas of [{ width: 7087, height: 4724 }, ...canvases]) {
    const areaOfWide = (part: number) => {
      const { placements } = placeLayout(photos, collage(canvas, { kind: "feature", at: "corner", large: 2 }, part > 0 ? { side: "top", height: canvas.height * part } : undefined));
      return photos.reduce((sum, { width, height }, i) => sum + (i > 1 && width > height ? placements[i * 4 + 2]! * placements[i * 4 + 3]! : 0), 0);
    };
    for (const part of [0.05, 0.1, 0.2]) expect(areaOfWide(part) / areaOfWide(0), `${canvas.width} x ${canvas.height}, ${part}`).toBeGreaterThan((1 - part) * 0.75);
  }
});

it("with room at both edges, photos fill what is between them, and what is free at the top stays as it was alone", () => {
  for (const canvas of canvases) for (const layout of layouts) for (const count of [1, 2, 5, 12, 60]) {
    const [height, otherHeight] = [canvas.height * 0.2, canvas.height * 0.12];
    const over = layout.kind === "scatter" ? canvas.height * 0.06 : 1;
    const what = `${layout.kind}, ${count} photos, ${canvas.width} x ${canvas.height}`;
    const [top, bottom] = reach(count, collage(canvas, layout, { side: "top", height, other: { height: otherHeight } }));
    expect(top, what).toBeGreaterThan(60 + height - over);
    expect(bottom, what).toBeLessThan(canvas.height - 60 - otherHeight + over);
    expect(reach(count, collage(canvas, layout, { side: "bottom", height: otherHeight, other: { height } })), what).toEqual([top, bottom]);
    if (layout.kind === "scatter" || layout.kind === "honeycomb" || layout.kind === "circles") continue;
    expect(top, what).toBeCloseTo(60 + height, 0);
    expect(bottom, what).toBeCloseTo(canvas.height - 60 - otherHeight, 0);
  }
});

it("turned photos stay off both edges that keep their corners out", () => {
  for (const canvas of canvases) for (const count of [1, 2, 5, 12, 60, 300]) for (const keepsOther of [true, false]) {
    const [height, otherHeight] = [canvas.height * 0.2, canvas.height * 0.15];
    const { placements, angles } = placeLayout(photos(count), collage(canvas, { kind: "scatter" }, { side: "top", height, keepsCornersOut: true, other: { height: otherHeight, ...(keepsOther && { keepsCornersOut: true }) } }));
    for (let i = 0; i < count; i++) {
      const [, y, width, tall] = placements.subarray(i * 4, i * 4 + 4) as unknown as [number, number, number, number];
      const turn = (Math.abs(angles[i]!) * Math.PI) / 180;
      const half = (Math.sin(turn) * width + Math.cos(turn) * tall) / 2;
      const what = `${count} photos, ${canvas.width} x ${canvas.height}`;
      expect(y + tall / 2 - half, what).toBeGreaterThan(60 + height - canvas.height * 0.0005);
      if (keepsOther) expect(y + tall / 2 + half, what).toBeLessThan(canvas.height - 60 - otherHeight + canvas.height * 0.0005);
    }
  }
});

it("however much two edges ask for, a good part stays for photos", () => {
  for (const [height, other] of [[1e9, 1e9], [1000, 1e9], [1e9, 100]] as const) {
    const [top, bottom] = reach(5, collage({ width: 1080, height: 1920 }, { kind: "grid", columns: 1 }, { side: "top", height, other: { height: other } }));
    expect(bottom - top).toBeCloseTo(1800 * 0.4, 0);
  }
});
