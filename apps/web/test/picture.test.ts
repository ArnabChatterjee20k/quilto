import { describe, expect, it } from "vitest";
import { canvasSizes, collageFrom, sheetOf, startingChoices } from "../src/collage-choices.ts";
import type { ChosenSize } from "../src/collage-choices.ts";
import { MOST_PIXELS } from "../src/own-size.ts";
import { pictureDpi, pictureScales, pictureSize } from "../src/picture.ts";
import { printNote, purposeOf } from "../src/print-note.ts";

describe("pictureScales", () => {
  it.each(Object.entries(canvasSizes))("gives a useful Quick share for %s", (_, canvas) => {
    const scale = pictureScales["quick-share"](canvas);
    const shortSide = Math.min(canvas.width, canvas.height);
    expect(scale).toBeGreaterThanOrEqual(0.5);
    expect(scale).toBeLessThanOrEqual(1);
    expect(shortSide * scale).toBeGreaterThanOrEqual(Math.min(1080, shortSide) - 1e-9);
  });

  it("never makes a small collage larger", () => {
    expect(pictureScales["quick-share"]({ width: 300, height: 900 })).toBe(1);
  });
});

it.each<[ChosenSize, string, string]>([
  ["20 × 15 cm", "For printing, 20 × 15 cm", "For a larger print, 40 × 30 cm"],
  ["80 × 60 cm", "For printing, 80 × 60 cm", "For a larger print, 97.8 × 73.3 cm"],
  ["A4 print", "For printing, A4 portrait", "For a larger print, 42 × 59.4 cm"],
  [{ width: 8.25, height: 6, unit: "in" }, "For printing, 8.25 × 6 in", "For a larger print, 16.5 × 12 in"],
  ["Story 9:16", "Full quality, to post or keep", "Large print"],
  [{ width: 1000, height: 1000, unit: "px" }, "Full quality, to post or keep", "Large print"],
])("the choices for %o say what they are for", (size, full, large) => {
  const { canvas } = collageFrom({ ...startingChoices, size }, 1);
  expect(purposeOf(size, "full-quality", 1)).toBe(full);
  expect(purposeOf(size, "large-print", pictureScales["large-print"](canvas))).toBe(large);
});

describe("pictureDpi", () => {
  const collageOf = (size: ChosenSize) => collageFrom({ ...startingChoices, size }, 1);
  const dpiOf = (size: ChosenSize, scale: number) => pictureDpi(collageOf(size), scale, sheetOf(size));

  it("keeps sizes on paper the same with fewer pixels, gives larger paper with more, and marks the rest as 300", () => {
    for (const size of ["A4 print", "A3 print", "40 × 30 cm", { width: 40, height: 30, unit: "cm" }, { width: 12, height: 8, unit: "in" }] as const)
      expect([0.5, 1, 2].map((scale) => dpiOf(size, scale))).toEqual([150, 300, 300]);
    expect(dpiOf("Post 4:5", 2)).toBe(300);
    expect(dpiOf({ width: 5000, height: 4000, unit: "px" }, 1)).toBe(300);
  });

  it("gives very large sheets fewer dots, and says so", () => {
    const poster = { width: 200, height: 150, unit: "cm" } as const;
    expect(dpiOf(poster, 1)).toBe(146);
    expect(printNote(collageOf(poster), 1, poster, 0)).toBe("Prints 200 × 150 cm at 146 dpi, a little soft up close, good on a wall.");
    const largest = { width: 300, height: 200, unit: "cm" } as const;
    expect(printNote(collageOf(largest), 1, largest, 0)).toBe("Prints 300 × 200 cm at 103 dpi, soft up close, good from a few steps away.");
    expect(printNote(collageOf("40 × 30 cm"), 1, "40 × 30 cm", 0)).toBe("Prints 40 × 30 cm at 300 dpi, enough to look sharp up close.");
    const small = { width: 400, height: 100, unit: "px" } as const;
    expect(printNote(collageOf(small), 1, small, 0)).toBe("");
    expect(printNote(collageOf(small), 2, small, 0)).toBe("Prints sharply up to 6.7 × 1.6 cm.");
    expect(printNote(collageOf("Photo 3:2"), 2, "Photo 3:2", 0)).toBe("Prints sharply up to 40 × 27 cm.");
    expect(printNote(collageOf("40 × 30 cm"), 2, "40 × 30 cm", 0)).toBe("Prints 80 × 60 cm at 300 dpi, enough to look sharp up close.");
  });

  it("doesn't promise a sharp print of photos that are too small", () => {
    expect(printNote(collageOf("40 × 30 cm"), 1, "40 × 30 cm", 1)).toBe("Prints 40 × 30 cm at 300 dpi. 1 photo is too small to look sharp at this size.");
    expect(printNote(collageOf("Photo 3:2"), 2, "Photo 3:2", 1000)).toBe("Prints 40 × 27 cm at 300 dpi. 1,000 photos are too small to look sharp at this size.");
  });

  it("says the same about the picture in the background", () => {
    const noteFor = (count: number) => printNote(collageOf("40 × 30 cm"), 1, "40 × 30 cm", count, true);
    expect(noteFor(0)).toBe("Prints 40 × 30 cm at 300 dpi. The picture in the background is too small to look sharp at this size. Blurring it hides that.");
    expect(noteFor(1)).toBe("Prints 40 × 30 cm at 300 dpi. 1 photo and the picture in the background are too small to look sharp at this size. Blurring the background hides it there.");
    expect(noteFor(3)).toBe("Prints 40 × 30 cm at 300 dpi. 3 photos and the picture in the background are too small to look sharp at this size. Blurring the background hides it there.");
  });

  it("never makes a file larger than the largest", () => {
    for (const size of ["80 × 60 cm", { width: 300, height: 300, unit: "cm" }, { width: 300, height: 75, unit: "cm" }, { width: 10_000, height: 10_000, unit: "px" }, "A3 print"] as const) {
      const { canvas } = collageOf(size);
      const { width, height } = pictureSize(collageOf(size), pictureScales["large-print"](canvas));
      expect(width * height).toBeLessThanOrEqual(MOST_PIXELS * 1.001);
    }
  });
});
