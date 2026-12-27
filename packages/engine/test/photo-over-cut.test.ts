import { describe, expect, it } from "vitest";
import { coverCrop, cropBesideFaces, overCutLimits, overCutShare, placeLayout, placeOverCut } from "../src/index.ts";
import type { Collage, FaceBox, Layout, Photo } from "../src/index.ts";

let last = 11;
const random = (from: number, to: number) => from + ((last = (last * 48271) % 2147483647) / 2147483647) * (to - from);
const layouts: readonly Layout[] = [
  { kind: "grid", columns: "auto" }, { kind: "justified", rows: "auto" }, { kind: "masonry", columns: "auto" }, { kind: "mosaic", seed: 3 },
  { kind: "feature", at: "corner" }, { kind: "honeycomb" }, { kind: "circles" }, { kind: "shape", form: "heart" },
];

describe("a photo that goes over to the next page", () => {
  it("is the same photo on both pages, and its halves meet at a whole pixel", () => {
    for (let i = 0; i < 500; i++) {
      const canvas = { width: Math.round(random(300, 6000)), height: Math.round(random(300, 6000)) };
      const { part, first, next } = placeOverCut(overCutShare(random(0.05, 9), canvas, 40), canvas, random(-10, 900));
      expect(Number.isInteger(part)).toBe(true);
      expect(part / canvas.width).toBeGreaterThan(overCutLimits.min - 0.01);
      expect(part / canvas.width).toBeLessThan(overCutLimits.max + 0.01);
      expect([first[0] + part, next[0] + part]).toEqual([canvas.width, 0]);
      expect(first.slice(1)).toEqual(next.slice(1));
      expect(first[2]).toBe(part * 2);
      expect(first[3]).toBeGreaterThan(0);
    }
    for (const odd of [0, NaN, Infinity, -5]) expect(placeOverCut(odd, { width: 100, height: 100 }, NaN).part).toBeGreaterThan(0);
  });

  it("has the others beside it in every layout, whether it comes from one side or both", () => {
    const photos = Array.from({ length: 9 }, (_, i): Photo => ({ id: `${i}`, width: i % 2 ? 3000 : 4000, height: i % 2 ? 4000 : 3000 }));
    for (const layout of layouts) for (const [left, right] of [[0, 400], [300, 0], [432, 432]] as const) {
      const collage: Collage = { canvas: { width: 1080, height: 1350 }, layout, margin: 40, gap: 12, cornerRadius: 0, background: [1, 1, 1, 1], sideRoom: { left, right } };
      const { placements } = placeLayout(photos, collage);
      for (let i = 0; i < placements.length; i += 4) {
        const [x, , width, height] = placements.subarray(i, i + 4) as unknown as [number, number, number, number];
        expect(x, layout.kind).toBeGreaterThanOrEqual((left ? left + 12 : 40) - 0.01);
        expect(x + width, layout.kind).toBeLessThanOrEqual((right ? 1080 - right - 12 : 1040) + 0.01);
        expect(width * height).toBeGreaterThan(0);
      }
    }
  });

  it("changes no layout where no such photo is", () => {
    const photos = Array.from({ length: 5 }, (_, i): Photo => ({ id: `${i}`, width: 4000, height: 3000 }));
    for (const layout of layouts) {
      const collage: Collage = { canvas: { width: 1080, height: 1350 }, layout, margin: 40, gap: 12, cornerRadius: 0, background: [1, 1, 1, 1] };
      expect(placeLayout(photos, { ...collage, sideRoom: { left: 0, right: 0 } })).toEqual(placeLayout(photos, collage));
    }
  });

  it("has every face whole on one side of the cut and at all other edges, and says so when that can't be", () => {
    let [moved, zoomed, impossible] = [0, 0, 0];
    for (let i = 0; i < 3000; i++) {
      const photo: Photo = { id: "a", width: Math.round(random(500, 6000)), height: Math.round(random(500, 6000)) };
      const faces = Array.from({ length: Math.ceil(random(0, 5)) }, (): FaceBox => {
        const width = random(0.02, 0.3);
        return { x: random(0, 1 - width), y: random(0, 0.7), width, height: random(0.05, 0.3) };
      });
      const largest = Math.max(...faces.map(({ height }) => height));
      const large = faces.filter(({ height }) => height >= largest * 0.4);
      const [frame, crop] = [{ width: random(300, 900), height: random(300, 1300) }, { zoom: 1, faces, hasRoomBelow: i % 2 === 0 }];
      const partOf = (chosen: Photo["crop"]) => {
        const [x, y, width, height] = coverCrop(photo.width, photo.height, frame.width, frame.height, chosen, "rectangle");
        return { x: x / photo.width, y: y / photo.height, width: width / photo.width, height: height / photo.height };
      };
      const isFine = (part: ReturnType<typeof partOf>, room = 0) => {
        const cut = part.x + part.width / 2;
        return !faces.some(({ x, width }) => cut > x - width * room + 1e-6 && cut < x + width * (1 + room) - 1e-6)
          && large.every(({ x, y, width, height }) => x >= part.x - 1e-6 && x + width <= part.x + part.width + 1e-6 && y >= part.y - 1e-6 && y + height <= part.y + part.height + 1e-6);
      };
      const next = cropBesideFaces({ ...photo, crop }, frame);
      if (next) {
        expect(isFine(partOf(next))).toBe(true);
        if (next !== crop) moved++;
        if (next.zoom > 1) zoomed++;
        continue;
      }
      impossible++;
      // Looked for in small steps, also closer: there is no place.
      const usual = partOf(crop);
      for (let at = 0.004; at < 1; at += 0.004) {
        const closer = Math.max(1, usual.width / 2 / Math.min(at, 1 - at));
        if (closer > 1.6) continue;
        const [width, height] = [usual.width / closer, usual.height / closer];
        const [top, bottom] = [Math.min(...large.map(({ y }) => y)), Math.max(...large.map(({ y, height }) => y + height))];
        if (isFine({ x: at - width / 2, y: Math.max(0, Math.min(top, bottom - height)), width, height }, 0.26)) expect.fail(`${at} was free`);
      }
    }
    expect(moved).toBeGreaterThan(100);
    expect(zoomed).toBeGreaterThan(20);
    expect(impossible).toBeGreaterThan(20);
  });

  it("leaves out only a face that somebody cropped away, and puts a group on both pages", () => {
    const frame = { width: 864, height: 1270 }, wide: Photo = { id: "a", width: 6000, height: 4000 };
    const [left, right] = [{ x: 0.36, y: 0.3, width: 0.09, height: 0.18 }, { x: 0.55, y: 0.3, width: 0.09, height: 0.18 }];
    const cutOf = (crop: Photo["crop"]) => {
      const [x, , width] = coverCrop(wide.width, wide.height, frame.width, frame.height, crop, "rectangle");
      return (x + width / 2) / wide.width;
    };
    const both = cropBesideFaces({ ...wide, crop: { zoom: 1, faces: [left, right] } }, frame);
    expect(cutOf(both)).toBeGreaterThan(0.45);
    expect(cutOf(both)).toBeLessThan(0.55);
    const chosen = { zoom: 3, x: 0.75 };
    expect(cropBesideFaces({ ...wide, crop: chosen }, frame, [left])).toBe(chosen);
  });

  it("keeps its crop when no face is in the way", () => {
    const crop = { zoom: 1.5, x: 0.7, y: 0.2 };
    expect(cropBesideFaces({ id: "a", width: 4000, height: 3000, crop }, { width: 800, height: 1200 })).toBe(crop);
  });
});
