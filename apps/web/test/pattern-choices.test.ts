import { expect, it } from "vitest";
import { colorCountOf, gradientPresets, meshPresets, patternLimits, topPatterns } from "@quilto/engine";
import type { Background, ImageBackground, Thumbnail } from "@quilto/engine";
import { colorOf, colorsOf, contrast, solid } from "../src/background-choices.ts";
import { findSamplesWith, patternColors, patternFrom, patternName, startingPattern } from "../src/pattern-choices.ts";

const canvas = { width: 2400, height: 1600 };
const image: ImageBackground = { kind: "image", imageId: "image-0", fit: "cover", blur: 0.3, color: [1, 1, 1, 1], grain: 0 };
/** Black along the edges and white in the middle, or the other way round. */
const framed = (edge: number): Thumbnail => {
  const pixels = new Uint8ClampedArray(24 * 24 * 4);
  for (let y = 0; y < 24; y++) for (let x = 0; x < 24; x++) pixels.set([...Array(3).fill(Math.min(x, y, 23 - x, 23 - y) < 4 ? edge : 255 - edge), 255], (y * 24 + x) * 4);
  return { width: 24, height: 24, pixels };
};

it("every pattern has a name, starts strong enough to be seen, and stays within the limits at any size", () => {
  expect(new Set(topPatterns.map(patternName)).size).toBe(topPatterns.length);
  for (const pattern of topPatterns) for (const size of [0.4, 1, 3]) for (const width of [600, 12_000]) {
    const { spacing, strength, colors } = patternFrom({ ...startingPattern(pattern, null), size }, solid("#ffffff"), { width, height: width });
    expect(spacing).toBeGreaterThanOrEqual(patternLimits.minSpacing);
    expect(spacing).toBeLessThanOrEqual(patternLimits.maxSpacing);
    expect(strength).toBeGreaterThanOrEqual(0.4);
    expect(colors).toHaveLength(colorCountOf(pattern));
  }
});

it("the size goes by the width of the canvas, not by its height, so that a larger picture shows the same pattern", () => {
  const spacingOn = (width: number, height: number, size = 1) => patternFrom({ ...startingPattern("hearts", null), size }, solid("#ffffff"), { width, height }).spacing;
  expect(spacingOn(1000, 1500)).toBe(180);
  expect(spacingOn(1000, 500)).toBe(180);
  expect(spacingOn(2000, 1500)).toBe(360);
  expect(spacingOn(1000, 1500, 2)).toBe(360);
});

it("another pattern keeps the person's colors, size and turn", () => {
  const before = { ...startingPattern("hearts", null), colors: ["#ff0000"], size: 2, angle: 40 };
  expect(startingPattern("graffiti", before)).toMatchObject({ pattern: "graffiti", colors: ["#ff0000", "#ff0000", "#ff0000"], size: 2, angle: 40 });
  expect(startingPattern("stars", { ...before, colors: ["#ff0000", "#00ff00", "#0000ff"] }).colors).toEqual(["#ff0000"]);
});

it("Auto can be seen on every offered background and on plain colors", () => {
  const backgrounds: Background[] = [...gradientPresets, ...meshPresets].map(({ background }) => background).concat(["#ffffff", "#000000", "#808080", "#d02020", "#f5d90a", "#2050d0"].map(solid));
  for (const background of backgrounds) for (const pattern of topPatterns) {
    const drawn = patternColors({ pattern, colors: "auto" }, background).map(colorOf);
    const behind = colorsOf(background);
    // The first color is seen on most of it.
    const seen = behind.filter((color) => contrast(drawn[0]!, color) >= 1.5 || Math.hypot(...[0, 1, 2].map((i) => drawn[0]![i]! - color[i]!)) > 0.35).length;
    expect(seen / behind.length, `${pattern} on ${JSON.stringify(background).slice(0, 200)}`).toBeGreaterThanOrEqual(0.5);
  }
});

it("Auto follows the edges of a picture, where the pattern is seen", () => {
  const lightness = (sample: Thumbnail) => {
    findSamplesWith(() => sample);
    return colorOf(patternColors({ pattern: "hearts", colors: "auto" }, image)[0]!)[1];
  };
  expect(lightness(framed(0))).toBeGreaterThan(0.8);
  expect(lightness(framed(255))).toBeLessThan(0.45);
  // A pale sky above dark trees: white would be seen only over the trees.
  const sky: Thumbnail = { width: 24, height: 24, pixels: new Uint8ClampedArray(24 * 24 * 4) };
  for (let i = 0; i < 24 * 24; i++) sky.pixels.set(i < 24 * 17 ? [178, 200, 222, 255] : [30, 45, 32, 255], i * 4);
  expect(lightness(sky)).toBeLessThan(0.4);
  findSamplesWith(() => undefined);
});
