import { expect, it } from "vitest";
import { placePhotos } from "@quilto/engine";
import { collageFrom, startingChoices } from "../src/collage-choices.ts";
import type { ChosenSize } from "../src/collage-choices.ts";
import { sizeToZoomIn } from "../src/zoom-size.ts";

function zoomFor(count: number, { size = "Photo 3:2" as ChosenSize, longSide = 4000 } = {}) {
  const collage = collageFrom({ ...startingChoices, size }, count);
  const photos = Array.from({ length: count }, (_, i) => ({ id: `${i}`, width: longSide * (i % 3 ? 1 : 0.75), height: longSide * (i % 3 ? 0.75 : 1) }));
  const { scale, pixelsAcross } = sizeToZoomIn({ collage, photos, placements: placePhotos(photos, collage), crops: [] });
  return { scale, pixelsAcross, width: collage.canvas.width * scale, height: collage.canvas.height * scale };
}

it("is as always with few photos, and gives small ones enough pixels to see a face with many", () => {
  for (const count of [0, 1, 4, 20]) expect(zoomFor(count).scale).toBe(1);
  for (const count of [60, 130, 250]) expect(zoomFor(count).pixelsAcross).toBeGreaterThan(240);
  expect(zoomFor(130).width).toBeGreaterThan(4500);
});

it("has no more pixels than the photos have", () => {
  expect(zoomFor(130, { longSide: 160 }).scale).toBeLessThan(zoomFor(130).scale);
  expect(zoomFor(130, { longSide: 20 }).scale).toBe(1);
});

it("is never too large to open, whatever the size and the number of photos", () => {
  for (const size of ["Photo 3:2", "Story 9:16", { width: 300, height: 10_000, unit: "px" }, { width: 100, height: 100, unit: "px" }] as const) {
    const { scale, width, height } = zoomFor(1000, { size });
    expect(scale).toBeGreaterThanOrEqual(1);
    expect(width * height).toBeLessThanOrEqual(48_000_001);
    expect(Math.max(width, height)).toBeLessThanOrEqual(16_001);
  }
});
