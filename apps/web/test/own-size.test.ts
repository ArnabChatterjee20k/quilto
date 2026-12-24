import { collagePresets, lookOf, placeLayout } from "@quilto/engine";
import type { Layout } from "@quilto/engine";
import { describe, expect, it } from "vitest";
import { canvasOf, canvasSizes, collageFrom, sheetOf, sizeName, startingChoices, turnedName } from "../src/collage-choices.ts";
import { inUnit, MOST_PIXELS, ownCanvas, sideLimits, turned, withSide } from "../src/own-size.ts";
import type { OwnSize, SizeUnit } from "../src/own-size.ts";

const units = Object.keys(sideLimits) as SizeUnit[];
const isAllowed = ({ width, height, unit }: OwnSize) =>
  Math.min(width, height) >= sideLimits[unit].min && Math.max(width, height) <= sideLimits[unit].max && Math.max(width / height, height / width) <= 4;

describe("ownCanvas", () => {
  it("has 300 pixels for each inch of paper", () => {
    expect(ownCanvas({ width: 40, height: 30, unit: "cm" })).toEqual({ width: 4724, height: 3543 });
    expect(ownCanvas({ width: 12, height: 8, unit: "in" })).toEqual({ width: 3600, height: 2400 });
    expect(ownCanvas({ width: 1234, height: 777, unit: "px" })).toEqual({ width: 1234, height: 777 });
  });

  it("keeps the shape of a sheet with too many pixels", () => {
    const { width, height } = ownCanvas({ width: 300, height: 200, unit: "cm" });
    expect(width * height).toBeLessThanOrEqual(MOST_PIXELS);
    expect(width * height).toBeGreaterThan(MOST_PIXELS * 0.95);
    expect(width / height).toBeCloseTo(1.5, 3);
  });
});

describe("withSide", () => {
  it("takes the typed side, and moves the other only when the shape would get too narrow", () => {
    const size: OwnSize = { width: 20, height: 15, unit: "cm" };
    expect(withSide(size, "width", 40)).toEqual({ width: 40, height: 15, unit: "cm" });
    expect(withSide(size, "width", 100)).toEqual({ width: 100, height: 25, unit: "cm" });
    expect(withSide(size, "height", 4.567)).toEqual({ width: 18.28, height: 4.57, unit: "cm" });
    expect(withSide(size, "height", -3)).toEqual({ width: 8, height: 2, unit: "cm" });
    expect(withSide(size, "height", 1e9)).toEqual({ width: 75, height: 300, unit: "cm" });
  });

  it("never leaves the limits, whatever is typed", () => {
    for (const unit of units)
      for (let i = 0; i < 2000; i++) {
        const { min, max } = sideLimits[unit];
        let size: OwnSize = { width: min, height: min, unit };
        for (const side of ["width", "height", "width"] as const) {
          size = withSide(size, side, Math.random() ** 3 * max * 1.2);
          if (!isAllowed(size)) expect(size).toBe("allowed");
        }
        expect(isAllowed(turned(size))).toBe(true);
      }
  });
});

it("reads every size in the narrowest shape back as it was", () => {
  for (const unit of units) {
    const { min, max, steps } = sideLimits[unit];
    for (let short = min * steps; short <= (max * steps) / 4; short++) {
      const size: OwnSize = { width: (short * 4) / steps, height: short / steps, unit };
      for (const side of ["width", "height"] as const) for (const same of [size, turned(size)]) {
        const read = withSide(same, side, same[side]);
        if (read.width !== same.width || read.height !== same.height) expect(read).toEqual(same);
      }
    }
  }
});

describe("inUnit", () => {
  it("keeps the size on paper", () => {
    const size: OwnSize = { width: 40, height: 30, unit: "cm" };
    const inInches = inUnit(ownCanvas(size), sheetOf(size), "in");
    expect(inInches).toEqual({ width: 15.75, height: 11.81, unit: "in" });
    expect(inUnit(ownCanvas(size), sheetOf(size), "px")).toEqual({ width: 4724, height: 3543, unit: "px" });
    expect(inUnit({ width: 3000, height: 1500 }, undefined, "in")).toEqual({ width: 10, height: 5, unit: "in" });
  });

  it("tells the real size, also outside the limits", () => {
    const poster: OwnSize = { width: 300, height: 200, unit: "cm" };
    expect(inUnit(ownCanvas(poster), sheetOf(poster), "px")).toEqual({ ...ownCanvas(poster), unit: "px" });
    expect(inUnit({ width: 100, height: 100 }, undefined, "cm")).toEqual({ width: 0.85, height: 0.85, unit: "cm" });
  });
});

describe("the list of sizes", () => {
  it("turns a size into the same one, lying or upright, and back", () => {
    for (const [name, { width, height }] of Object.entries(canvasSizes)) {
      const other = turnedName(name);
      if (!other) continue;
      expect(canvasSizes[other], name).toEqual({ width: height, height: width });
      expect(sheetOf(other), name).toEqual(sheetOf(name) && { width: sheetOf(name)!.height, height: sheetOf(name)!.width });
      expect(turnedName(other)).toBe(name);
    }
    expect(turnedName("Square")).toBeUndefined();
  });

  it("has the pixels of its sheets", () => {
    for (const [name, canvas] of Object.entries(canvasSizes)) {
      const sheet = sheetOf(name);
      if (sheet) expect(Math.abs(ownCanvas({ ...sheet, unit: "cm" }).width - canvas.width) + Math.abs(ownCanvas({ ...sheet, unit: "cm" }).height - canvas.height), name).toBeLessThanOrEqual(1);
    }
    expect(sizeName({ width: 20.5, height: 10, unit: "in" })).toBe("20.5 × 10 in");
  });
});

it("every preset and layout leaves room for photos in the narrowest shapes", () => {
  const layouts: Layout[] = [
    { kind: "grid", columns: "auto" }, { kind: "justified", rows: "auto" }, { kind: "masonry", columns: "auto" }, { kind: "mosaic", seed: 3 },
    { kind: "feature", at: "corner" }, { kind: "feature", at: "center" }, { kind: "scatter" }, { kind: "honeycomb" }, { kind: "circles" },
  ];
  for (const size of [{ width: 400, height: 100, unit: "px" }, { width: 100, height: 400, unit: "px" }, { width: 300, height: 75, unit: "cm" }] as const) {
    const canvas = canvasOf(size);
    for (const count of [1, 2, 5, 40, 1000]) {
      const photos = Array.from({ length: count }, (_, i) => ({ id: `${i}`, width: i % 3 ? 300 : 200, height: i % 2 ? 200 : 300 }));
      const looks = [...collagePresets.map((preset) => lookOf(preset, { ids: photos.map(({ id }) => id), colors: [] })), ...layouts.map((layout) => ({ layout, margin: 140, gap: 50, corners: 80 }))];
      for (const look of looks) {
        const { photoIds, placements } = placeLayout(photos, collageFrom({ ...startingChoices, ...look, size }, count));
        const label = `${sizeName(size)}, ${count} photos, ${JSON.stringify(look.layout)}`;
        expect(photoIds, label).toHaveLength(count);
        let covered = 0;
        for (let i = 0; i < placements.length; i += 4) {
          const [x, y, width, height] = placements.subarray(i, i + 4) as unknown as [number, number, number, number];
          if (!(width > 0 && height > 0 && x + width > 0 && y + height > 0 && x < canvas.width && y < canvas.height)) expect([x, y, width, height], label).toBe("inside");
          covered += width * height;
        }
        expect(covered / (canvas.width * canvas.height), label).toBeGreaterThan(0.02); // One upright photo in Scatter covers the least.
      }
    }
  }
});
