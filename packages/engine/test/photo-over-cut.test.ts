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

  it("is never cut through a face, and says so when that can't be", () => {
    let [moved, impossible] = [0, 0];
    for (let i = 0; i < 2000; i++) {
      const photo: Photo = { id: "a", width: Math.round(random(500, 6000)), height: Math.round(random(500, 6000)) };
      const faces = Array.from({ length: Math.ceil(random(0, 5)) }, (): FaceBox => {
        const width = random(0.02, 0.3);
        return { x: random(0, 1 - width), y: random(0, 0.7), width, height: random(0.05, 0.3) };
      });
      const [frame, crop] = [{ width: random(300, 900), height: random(300, 1300) }, { zoom: random(1, 2), ...(i % 2 ? { x: random(0, 1) } : {}), faces }];
      const next = cropBesideFaces({ ...photo, crop }, frame);
      const cutOf = (chosen: typeof next) => {
        const [x, , width] = coverCrop(photo.width, photo.height, frame.width, frame.height, chosen, "rectangle");
        return (x + width / 2) / photo.width;
      };
      const isThrough = (at: number) => faces.some(({ x, width }) => at > x + 1e-6 && at < x + width - 1e-6);
      if (!next) {
        impossible++;
        // No place at all: looked for in small steps, with as much room beside a face as the cut leaves.
        const half = coverCrop(photo.width, photo.height, frame.width, frame.height, crop, "rectangle")[2] / 2 / photo.width;
        for (let at = half; at <= 1 - half; at += 0.002) if (!faces.some(({ x, width }) => at > x - width * 0.26 && at < x + width * 1.26)) expect.fail(`${at} was free`);
        continue;
      }
      expect(isThrough(cutOf(next))).toBe(false);
      if (next !== crop) moved++;
      else expect(isThrough(cutOf(crop))).toBe(false);
    }
    expect(moved).toBeGreaterThan(100);
    expect(impossible).toBeGreaterThan(20);
  });

  it("keeps its crop when no face is in the way", () => {
    const crop = { zoom: 1.5, x: 0.7, y: 0.2 };
    expect(cropBesideFaces({ id: "a", width: 4000, height: 3000, crop }, { width: 800, height: 1200 })).toBe(crop);
  });
});
