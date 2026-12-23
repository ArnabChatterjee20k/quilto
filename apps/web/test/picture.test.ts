import { describe, expect, it } from "vitest";
import { canvasSizes } from "../src/collage-choices.ts";
import { pictureDpi, pictureScales } from "../src/picture.ts";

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

describe("pictureDpi", () => {
  it("keeps print sizes the same on paper, and marks the rest as 300", () => {
    expect([0.5, 1, 2].map((scale) => pictureDpi("A4 print", scale))).toEqual([150, 300, 600]);
    expect(pictureDpi("Post 4:5", 2)).toBe(300);
  });
});
