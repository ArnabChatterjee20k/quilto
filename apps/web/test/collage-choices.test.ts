import { describe, expect, it } from "vitest";
import { placePhotos } from "@quilto/engine";
import type { Layout } from "@quilto/engine";
import { canvasSizes, collageFrom, gapFor, mostSpacing, photosSwapped, startingChoices } from "../src/collage-choices.ts";

const layouts: Layout[] = [
  { kind: "grid", columns: "auto" }, { kind: "justified", rows: "auto" }, { kind: "masonry", columns: "auto" }, { kind: "mosaic", seed: 3 },
];

describe("collageFrom", () => {
  it("looks the same at every size: lengths follow the canvas width", () => {
    for (const [size, canvas] of Object.entries(canvasSizes)) {
      const collage = collageFrom({ ...startingChoices, size, gap: 10, corners: 20 }, 4);
      expect(collage.canvas).toEqual(canvas);
      expect(collage.margin / canvas.width).toBeCloseTo(0.056);
      expect(collage.gap / canvas.width).toBeCloseTo(0.01);
      expect(collage.cornerRadius / canvas.width).toBeCloseTo(0.02);
    }
  });

  it("reads the background color", () => {
    expect(collageFrom({ ...startingChoices, background: "#ff8000" }, 1).background).toEqual([1, 128 / 255, 0, 1]);
  });

  it("leaves most of the canvas to the photos, however many there are and whatever is chosen", () => {
    for (const size of Object.keys(canvasSizes))
      for (const layout of layouts)
        for (const count of [1, 2, 24, 40, 1000]) {
          const choices = { ...startingChoices, size, layout, gap: 50, margin: 56 };
          const collage = collageFrom(choices, count);
          const photos = Array.from({ length: count }, (_, i) => ({ id: `${i}`, width: [4000, 3000, 1500][i % 3]!, height: [3000, 4000, 1500][i % 3]! }));
          const placements = placePhotos(photos, collage);
          let covered = 0;
          for (let i = 0; i < placements.length; i += 4) covered += placements[i + 2]! * placements[i + 3]!;
          const inside = (collage.canvas.width - collage.margin * 2) * (collage.canvas.height - collage.margin * 2);
          expect(covered / inside, `${size} ${layout.kind} ${count}`).toBeGreaterThan(0.4);
        }
  });
});

it("mostSpacing allows the whole range with few photos", () => {
  expect(mostSpacing(startingChoices, 12)).toEqual({ gap: 50, corners: 80 });
  expect(mostSpacing(startingChoices, 1000).gap).toBeLessThan(10);
});

describe("gapFor", () => {
  it("starts smaller with many photos, with room to go both ways", () => {
    expect([1, 24, 40, 300, 1000].map((count) => gapFor(startingChoices, count))).toEqual([14, 14, 11, 4, 2]);
    for (const count of [24, 40, 300, 1000]) {
      expect(gapFor(startingChoices, count)).toBeGreaterThan(1);
      expect(gapFor(startingChoices, count)).toBeLessThan(mostSpacing(startingChoices, count).gap / 2);
    }
  });

  it("keeps a chosen space when photos are added, within the limit", () => {
    const chosen = { ...startingChoices, gap: 6 };
    expect([1, 24, 1000].map((count) => gapFor(chosen, count))).toEqual([6, 6, 6]);
    expect(gapFor({ ...startingChoices, gap: 40 }, 1000)).toBe(mostSpacing(startingChoices, 1000).gap);
  });
});

describe("photosSwapped", () => {
  const choices = { ...startingChoices, photoIds: ["a", "b", "c", "d"] };

  it("trades two places and keeps the rest", () => {
    expect(photosSwapped(choices, "a", "c")).toEqual(["c", "b", "a", "d"]);
  });

  it("keeps a locked photo where it is, whichever way it is swapped", () => {
    const locked = { ...choices, lockedPhotoIds: ["c"] };
    expect(photosSwapped(locked, "a", "c")).toBe(locked.photoIds);
    expect(photosSwapped(locked, "c", "a")).toBe(locked.photoIds);
  });
});
