import { describe, expect, it } from "vitest";
import {
  arrangementFrom, cornerRadiusOf, coverCrop, isInOutline, matchPhotos, outlineOf, photoArea, photoIndexAt, placePhotos, placeTiles, restackTile, stackLevels,
  tileAt,
} from "../src/index.ts";
import type { Collage, Outline, Photo } from "../src/index.ts";
import { partOfAllowedTime } from "./timing.ts";

const photos = (count: number): Photo[] => Array.from({ length: count }, (_, i) => ({ id: `p${i}`, width: 3000 + (i % 3) * 1000, height: 3000 }));
const collage = (kind: "honeycomb" | "circles", changes: Partial<Collage> = {}): Collage =>
  ({ canvas: { width: 2400, height: 1600 }, layout: { kind }, margin: 50, gap: 14, cornerRadius: 30, background: [1, 1, 1, 1], ...changes });
const canvases = [[2400, 1600], [2160, 2160], [1080, 1920], [3000, 1500], [8000, 100], [100, 8000]] as const;
const counts = [1, 2, 3, 4, 5, 6, 7, 8, 11, 19, 23, 60, 200, 1000];
const kinds = ["honeycomb", "circles"] as const;
const outline: Record<(typeof kinds)[number], Outline> = { honeycomb: "hexagon", circles: "circle" };
const noZoom = { scale: 1, offsetX: 0, offsetY: 0 };

/** The number of photos in each row. */
function rowsOf(placements: Float32Array): number[] {
  const rows: number[] = [];
  for (let i = 0; i < placements.length; i += 4) {
    if (i === 0 || placements[i + 1] !== placements[i - 3]) rows.push(0);
    rows[rows.length - 1]!++;
  }
  return rows;
}

describe.each(kinds)("%s", (kind) => {
  it("keeps every photo whole inside the margin, in one size, in rows that differ by one photo at most", () => {
    for (const [width, height] of canvases) {
      for (const count of counts) {
        for (const [margin, gap] of [[0, 0], [20, 5], [1e9, 1e9], [NaN, -5]] as const) {
          const placements = placePhotos(photos(count), collage(kind, { canvas: { width, height }, margin, gap }));
          const inset = margin > 0 ? Math.min(margin, Math.min(width, height) * 0.45) : 0;
          const where = `${count} on ${width} x ${height}, margin ${margin}, gap ${gap}`;
          const rounding = Math.max(width, height) * 1e-5;
          const [, , photoWidth, photoHeight] = placements as unknown as [number, number, number, number];
          expect(photoWidth > 0 && photoHeight > 0, where).toBe(true);
          expect(placements.every((value, i) => i % 4 < 2 || value === placements[i % 4]), where).toBe(true);
          // How far each photo is from the edge it is closest to, along each axis.
          const inside = placements.map((start, i) => (i % 4 > 1 ? Infinity : Math.min(start, (i % 4 ? height - photoHeight : width - photoWidth) - start)));
          expect(Math.min(...inside), where).toBeGreaterThanOrEqual(inset - rounding);
          const rows = rowsOf(placements);
          expect(Math.max(...rows) - Math.min(...rows), where).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it("touches two opposite sides of the space inside the margin, or nearly, and lies in its middle", () => {
    for (const [width, height] of canvases) {
      for (const count of counts) {
        const placements = placePhotos(photos(count), collage(kind, { canvas: { width, height }, margin: 0 }));
        const xs = placements.filter((_, i) => i % 4 === 0), ys = placements.filter((_, i) => i % 4 === 1);
        const [left, right] = [Math.min(...xs), width - Math.max(...xs) - placements[2]!];
        const [top, bottom] = [Math.min(...ys), height - Math.max(...ys) - placements[3]!];
        expect(Math.abs(left - right) + Math.abs(top - bottom), `${count} on ${width} x ${height}`).toBeLessThan(0.02);
        expect(Math.min(left / width, top / height), `${count} on ${width} x ${height}`).toBeLessThan(0.001);
      }
    }
  });

  it("leaves the gap between neighbors, and no photo overlaps another", () => {
    for (const count of [2, 5, 12, 60]) {
      for (const [width, height] of canvases.slice(0, 4)) {
        const placements = placePhotos(photos(count), collage(kind, { canvas: { width, height } }));
        // Grown by a part of the gap they still don't touch. Grown by more than it they do: circles can be up to 8% further apart.
        const grown = (by: number) => placements.map((value, i) => (i % 4 < 2 ? value - by / 2 : value + by));
        expect(Math.max(...stackLevels(grown(12), undefined, outline[kind])), `${count} on ${width} x ${height}`).toBe(0);
        expect(Math.max(...stackLevels(grown(22 + placements[2]! * (kind === "circles" ? 0.09 : 0)), undefined, outline[kind])), `${count} on ${width} x ${height}`).toBeGreaterThan(0);
      }
    }
  });

  it("changes the number of rows seldom when a photo is added", () => {
    for (const [width, height] of canvases.slice(0, 4)) {
      const rows = Array.from({ length: 60 }, (_, i) => rowsOf(placePhotos(photos(i + 1), collage(kind, { canvas: { width, height } }))).length);
      const changes = rows.filter((count, i) => i > 0 && count !== rows[i - 1]).length;
      expect(changes, `${width} x ${height}: ${rows}`).toBeLessThanOrEqual(width < height ? 28 : 12);
    }
  });

  it("gives photos no room on a canvas without any", () => {
    for (const canvas of [{ width: 0, height: 100 }, { width: NaN, height: 100 }, { width: 100, height: Infinity }]) {
      expect([...placePhotos(photos(3), collage(kind, { canvas }))].every((value) => value === 0)).toBe(true);
    }
    expect(placePhotos([], collage(kind))).toHaveLength(0);
  });

  it("is fast with many photos", () => {
    for (const canvas of [{ width: 2400, height: 1600 }, { width: 100, height: 8000 }]) {
      const many = photos(5000);
      expect(partOfAllowedTime(50, 5, () => placePhotos(many, collage(kind, { canvas })))).toBeLessThan(1);
    }
  });

  it("finds a photo by its outline, the same in the layout and moved by hand", () => {
    const input = photos(12);
    const shown = collage(kind);
    const placements = placePhotos(input, shown);
    const arrangement = arrangementFrom(input, placements, shown.canvas, undefined, outlineOf(shown));
    let between = 0;
    for (let y = 60; y < 1540; y += 13) {
      for (let x = 60; x < 2340; x += 13) {
        const index = photoIndexAt(placements, noZoom, { x, y }, undefined, outline[kind]);
        expect(tileAt(arrangement, shown.canvas, noZoom, { x, y })).toBe(input[index]?.id ?? null);
        if (index < 0) between++;
        else {
          const [left, top, width, height] = placements.subarray(index * 4, index * 4 + 4) as unknown as [number, number, number, number];
          expect(isInOutline(x - left - width / 2, y - top - height / 2, width, height, outline[kind])).toBe(true);
        }
      }
    }
    expect(between).toBeGreaterThan(100);
  });

  it("keeps the outline and every place when photos are moved by hand", () => {
    const input = photos(8);
    const shown = collage(kind);
    const placements = placePhotos(input, shown);
    const arrangement = arrangementFrom(input, placements, shown.canvas, undefined, outlineOf(shown));
    expect(arrangement.outline).toBe(outline[kind]);
    const more = matchPhotos(arrangement, [...input, { id: "wide", width: 900, height: 200 }]);
    expect(more.outline).toBe(outline[kind]);
    // A new one is as regular as the others, whatever the photo's shape.
    const added = more.tiles.at(-1)!;
    expect([added.photoId, added.width / added.height]).toEqual(["wide", expect.closeTo(kind === "circles" ? 1 : Math.sqrt(3) / 2, 9)]);
    placeTiles(arrangement, shown.canvas).placements.forEach((value, i) => expect(value).toBeCloseTo(placements[i]!, 2));
    // Their rectangles overlap, but the photos don't, so there is none to pass.
    for (const { id } of input) expect(restackTile(arrangement, shown.canvas, id, "forward")).toBe(arrangement);
  });
});

describe("honeycomb", () => {
  it("has the chosen gap across the slanted sides, as across the upright ones", () => {
    for (const count of [5, 12, 60, 200]) {
      for (const [width, height] of canvases.slice(0, 4)) {
        const placements = placePhotos(photos(count), collage("honeycomb", { canvas: { width, height }, gap: 20 }));
        const [left, top, photoWidth, photoHeight] = placements as unknown as [number, number, number, number];
        const inFirstRow = rowsOf(placements)[0]!;
        const slope = Math.hypot(photoHeight / 2, photoWidth);
        const between = Array.from({ length: count - inFirstRow }, (_, i) => {
          const [across, down] = [Math.abs(placements[(inFirstRow + i) * 4]! - left), placements[(inFirstRow + i) * 4 + 1]! - top];
          return ((across * photoHeight) / 2 + down * photoWidth - photoWidth * photoHeight) / slope;
        });
        const gaps = [Math.min(...between), ...(inFirstRow > 1 ? [placements[4]! - left - photoWidth] : [])];
        for (const gap of gaps) expect(Math.abs(gap - 20), `${count} on ${width} x ${height}: ${gaps}`).toBeLessThan(0.5);
      }
    }
  });
});

describe("outlines", () => {
  it("come from the layout unless one is given", () => {
    expect(outlineOf(collage("honeycomb"))).toBe("hexagon");
    expect(outlineOf(collage("circles"))).toBe("circle");
    expect(outlineOf(collage("circles", { layout: { kind: "grid", columns: 2 } }))).toBe("rectangle");
    expect(outlineOf(collage("circles", { outline: "rectangle" }))).toBe("rectangle");
    expect(cornerRadiusOf(collage("circles", { outline: "rectangle" }))).toBe(30);
    expect(cornerRadiusOf(collage("honeycomb"))).toBe(0);
  });

  it("overlap exactly when a point is in both", () => {
    let seed = 7;
    const chance = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    let overlapping = 0;
    for (const shape of ["hexagon", "circle"] as const) {
      for (let round = 0; round < 100; round++) {
        const placements = Float32Array.from([60, 60, 20 + chance() * 60, 20 + chance() * 60, 40 + chance() * 90, 40 + chance() * 90, 20 + chance() * 60, 20 + chance() * 60]);
        const angles = Float32Array.from([chance() * 360 - 180, chance() * 360 - 180]);
        const isIn = (tile: number, x: number, y: number) => photoIndexAt(placements.slice(tile * 4, tile * 4 + 4), noZoom, { x, y }, angles.slice(tile, tile + 1), shape) === 0;
        let shared = 0;
        for (let y = 0; y < 200; y += 1.5) for (let x = 0; x < 200; x += 1.5) if (isIn(0, x, y) && isIn(1, x, y)) shared++;
        const levels = stackLevels(placements, angles, shape);
        // A few shared points can be less than what counts as touching.
        if (shared > 8) expect(levels[1], `${shape} ${placements} ${angles}`).toBe(1);
        if (shared === 0 && levels[1] === 1) {
          // Then they only overlap between the points.
          const smaller = placements.map((value, i) => (i % 4 < 2 ? value + 1.5 : value - 3));
          expect(stackLevels(smaller, angles, shape)[1], `${shape} ${placements} ${angles}`).toBe(0);
        }
        if (shared > 8) overlapping++;
      }
    }
    expect(overlapping).toBeGreaterThan(40);
    expect(overlapping).toBeLessThan(170);
  });

  it("leave a frame of one width around the photo, also for paper", () => {
    for (const kind of ["print", "paper"] as const) {
      expect(photoArea(200, 200, 1e9, { kind, width: 8 }, "circle")).toEqual({ x: 8, y: 8, width: 184, height: 184, cornerRadius: 92 });
      const [width, height] = [300, 300 * 2 / Math.sqrt(3)];
      const area = photoArea(width, height, 0, { kind, width: 8 }, "hexagon");
      expect(area.x).toBe(8);
      expect(area.x * 2 + area.width).toBeCloseTo(width);
      expect(area.y * 2 + area.height).toBeCloseTo(height);
      expect(area.height / area.width).toBeCloseTo(height / width); // Still regular, so its slanted sides are 8 away too.
    }
    expect(photoArea(300, 200, 0, undefined, "hexagon")).toEqual({ x: 0, y: 0, width: 300, height: 200, cornerRadius: 0 });
  });

  it("lose less of the photo's top, unless a point was chosen", () => {
    expect(coverCrop(100, 120, 100, 100, undefined, "rectangle")[1]).toBeCloseTo(20 / 3);
    for (const shape of ["hexagon", "circle"] as const) {
      expect(coverCrop(100, 120, 100, 100, undefined, shape)[1]).toBeCloseTo(20 / 8);
      expect(coverCrop(100, 180, 100, 100, { zoom: 1, y: 0.5 }, shape)).toEqual(coverCrop(100, 180, 100, 100, { zoom: 1, y: 0.5 }, "rectangle"));
    }
  });
});

it("has the same middle in every row, or rows of one length in turns, with photos about as large as before", () => {
  const placed = (kind: "honeycomb" | "circles", count: number, [width, height]: readonly [number, number], isCentered: boolean) =>
    placePhotos(Array.from({ length: count }, (_, i) => ({ id: `${i}`, width: 1, height: 1 })), {
      canvas: { width, height }, layout: { kind, ...(isCentered && { isCentered: true as const }) }, margin: 50, gap: 20, cornerRadius: 0, background: [1, 1, 1, 1],
    });
  for (const kind of ["honeycomb", "circles"] as const) for (const canvas of [[1080, 1350], [1080, 1920], [2400, 1600]] as const) for (const count of [12, 13, 16, 20, 30, 40, 47, 130]) {
    const placements = placed(kind, count, canvas, true), before = placed(kind, count, canvas, false);
    const rows = new Map<number, number[]>();
    for (let i = 0; i < count; i++) {
      const row = Math.round(placements[i * 4 + 1]!);
      rows.set(row, [...(rows.get(row) ?? []), placements[i * 4]! + placements[i * 4 + 2]! / 2]);
    }
    const lengths = new Set([...rows.values()].map(({ length }) => length));
    if (lengths.size > 1) for (const middles of rows.values()) expect((middles[0]! + middles.at(-1)!) / 2, `${count} in ${kind}`).toBeCloseTo(canvas[0] / 2, 1);
    expect(placements[2]! * placements[3]!).toBeGreaterThan(before[2]! * before[3]! * 0.7);
  }
});
