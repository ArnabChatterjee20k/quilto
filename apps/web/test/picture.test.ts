import { describe, expect, it } from "vitest";
import { canvasOf, canvasSizes, collageFrom, sheetOf, startingChoices } from "../src/collage-choices.ts";
import type { ChosenSize } from "../src/collage-choices.ts";
import { MOST_PIXELS } from "../src/own-size.ts";
import { isOffered, paperScaleOf, pictureDpi, pictureScales, pictureSize } from "../src/picture.ts";
import { printNote, purposeOf } from "../src/print-note.ts";

describe("pictureScales", () => {
  it.each(Object.entries(canvasSizes))("gives a useful Quick share for %s", (_, canvas) => {
    const scale = pictureScales["quick-share"](canvas);
    const shortSide = Math.min(canvas.width, canvas.height);
    const longSide = Math.max(canvas.width, canvas.height);
    expect(scale).toBeLessThanOrEqual(1);
    expect(longSide * scale).toBeLessThanOrEqual(2560 + 1e-9);
    expect(shortSide * scale).toBeGreaterThanOrEqual(Math.min(1080, shortSide, (2560 * shortSide) / longSide) - 1e-9);
  });

  it("keeps a picture for messages small, however large the poster is, and offers half the print beside it", () => {
    const sizesOf = (size: ChosenSize) => {
      const collage = collageFrom({ ...startingChoices, size }, 1);
      return (["quick-share", "smaller-print"] as const).map((choice) => Object.values(pictureSize(collage, pictureScales[choice](collage.canvas))));
    };
    expect(sizesOf("70 × 100 cm")).toEqual([[1792, 2560], [4134, 5906]]);
    expect(sizesOf({ width: 10_000, height: 10_000, unit: "px" })).toEqual([[2560, 2560], [5000, 5000]]);
    expect(sizesOf({ width: 300, height: 10_000, unit: "px" })).toEqual([[77, 2560], [150, 5000]]);
  });

  it("has no smaller print where the picture for messages has as many pixels", () => {
    for (const size of ["A4 print", "A3 print", "Photo 3:2", "Square"] as const) expect(pictureScales["smaller-print"](canvasOf(size))).toBe(1);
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

it("half of the print is for paper of half the size, as sharp as the whole one", () => {
  for (const [size, purpose, note] of [
    ["70 × 100 cm", "For a smaller print, 35 × 50 cm", "Prints 35 × 50 cm at 300 dpi, enough to look sharp up close."],
    [{ width: 32, height: 24, unit: "in" }, "For a smaller print, 16 × 12 in", "Prints 16 × 12 in at 300 dpi, enough to look sharp up close."],
    [{ width: 10_000, height: 8000, unit: "px" }, "Smaller print", ""],
  ] as const) {
    const collage = collageFrom({ ...startingChoices, size }, 1);
    const scale = pictureScales["smaller-print"](collage.canvas);
    expect(purposeOf(size, "smaller-print", scale)).toBe(purpose);
    expect(printNote(collage, scale, size, 0, false, paperScaleOf("smaller-print", scale))).toBe(note);
    expect(pictureDpi(collage, scale, sheetOf(size), paperScaleOf("smaller-print", scale))).toBe(300);
  }
  // The one for messages is the same poster with fewer pixels.
  expect(paperScaleOf("quick-share", 0.31)).toBe(1);
});

it("offers each size once, and one to post when full quality is for zooming in", () => {
  const offered = (size: ChosenSize, zoomScale?: number) => (Object.keys(pictureScales) as (keyof typeof pictureScales)[]).filter((choice) => isOffered(choice, canvasOf(size), zoomScale));
  expect(offered("Photo 3:2")).toEqual(["quick-share", "full-quality", "large-print"]);
  expect(offered("70 × 100 cm")).toEqual(["quick-share", "smaller-print", "full-quality"]);
  expect(offered({ width: 300, height: 900, unit: "px" })).toEqual(["full-quality", "large-print"]);
  expect(offered("Photo 3:2", 1.5)).toEqual(["quick-share", "smaller-print", "full-quality", "large-print"]);
  expect(offered("Photo 3:2", 2.3)).toEqual(["quick-share", "smaller-print", "full-quality"]);
  expect(purposeOf("Photo 3:2", "smaller-print", 1)).toBe("Smaller, to post");
  expect(purposeOf("Photo 3:2", "full-quality", 2.3)).toBe("Full quality, to zoom in on every photo");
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
    expect(printNote(collageOf("Photo 3:2"), 2, "Photo 3:2", 0)).toBe("Prints well up to A4.");
    expect(printNote(collageOf("Photo 3:2"), 1, "Photo 3:2", 0)).toBe("Prints well up to 13\u00a0×\u00a018\u00a0cm.");
    expect(printNote(collageOf("Story 9:16"), 1, "Story 9:16", 0)).toBe(""); // Not even 10 × 15.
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
