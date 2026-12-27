import { expect, test } from "vitest";
import { exposureOf, isBlurry, sharpnessOf } from "../src/index.ts";
import type { Thumbnail } from "../src/index.ts";
import { randomFrom } from "./random.ts";

const [WIDTH, HEIGHT] = [256, 192];
const pictureOf = (valueAt: (x: number, y: number) => number, [width, height] = [WIDTH, HEIGHT]): Thumbnail => {
  const pixels = new Uint8ClampedArray(width * height * 4).fill(255);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) for (let i = 0; i < 3; i++) pixels[(y * width + x) * 4 + i] = valueAt(x, y);
  return { width, height, pixels };
};

/** Round things of many sizes and shades. */
function scene(seed: number): (x: number, y: number) => number {
  const random = randomFrom(seed * 7919);
  const things = Array.from({ length: 50 }, (_, i) => ({ x: random() * WIDTH, y: random() * HEIGHT, radius: 70 / Math.sqrt(i + 1), light: 20 + random() * 210 }));
  const lights = Float32Array.from({ length: WIDTH * HEIGHT }, (_, i) => things.findLast((thing) => Math.hypot(thing.x - (i % WIDTH), thing.y - Math.floor(i / WIDTH)) < thing.radius)?.light ?? 120);
  const within = (at: number, length: number) => Math.max(0, Math.min(length - 1, at));
  return (x, y) => lights[within(y, HEIGHT) * WIDTH + within(x, WIDTH)]!;
}

/** As when the lens or the hand moved: the average of what is up to so far away. */
const softened = (valueAt: (x: number, y: number) => number, across: number, down: number) => (x: number, y: number) => {
  let sum = 0;
  for (let dy = -down; dy <= down; dy++) for (let dx = -across; dx <= across; dx++) sum += valueAt(x + dx, y + dy);
  return sum / ((across * 2 + 1) * (down * 2 + 1));
};

test("tells sharp photos from ones that are out of focus or shaken", () => {
  for (const seed of [1, 2, 3, 4]) {
    const sharp = scene(seed), noise = randomFrom(seed);
    expect(isBlurry(sharpnessOf(pictureOf(sharp))), `${seed}`).toBe(false);
    expect(isBlurry(sharpnessOf(pictureOf(softened(sharp, 3, 3)))), `${seed} out of focus`).toBe(true);
    expect(isBlurry(sharpnessOf(pictureOf(softened(sharp, 3, 0)))), `${seed} shaken`).toBe(true);
    expect(isBlurry(sharpnessOf(pictureOf((x, y) => softened(sharp, 3, 3)(x, y) + noise() * 14))), `${seed} with noise`).toBe(true);
  }
});

test("one sharp thing before a soft background is sharp", () => {
  const [sharp, soft] = [scene(5), softened(scene(6), 6, 6)];
  expect(isBlurry(sharpnessOf(pictureOf((x, y) => (Math.hypot(x - 128, y - 96) < 45 ? sharp(x, y) : soft(x, y)))))).toBe(false);
});

test("a sky, a wall and a tiny picture aren't blurry, and something without any edge is", () => {
  expect(sharpnessOf(pictureOf((_, y) => 150 + y / 4))).toBeUndefined();
  expect(sharpnessOf(pictureOf(() => 90))).toBeUndefined();
  expect(sharpnessOf(pictureOf(() => 90, [1, 1]))).toBeUndefined();
  expect(sharpnessOf(pictureOf((x) => x * 40, [6, 5]))).toBeUndefined();
  expect(sharpnessOf(pictureOf((x, y) => 128 + 100 * Math.sin(x / 40) * Math.cos(y / 40)))).toBe(0);
});

test("a dark room is very dark, and a city at night isn't", () => {
  const random = randomFrom(3);
  expect(exposureOf(pictureOf(() => random() * 18, [48, 36])).isVeryDark).toBe(true);
  expect(exposureOf(pictureOf(() => (random() < 0.06 ? 220 : 8), [48, 36])).isVeryDark).toBe(false);
  expect(exposureOf(pictureOf(() => 60, [48, 36])).isVeryDark).toBe(false);
  expect(exposureOf(pictureOf((x) => (x < 12 ? 255 : 100), [48, 36]))).toMatchObject({ isVeryDark: false, white: 0.25 });
  expect(exposureOf({ width: 0, height: 0, pixels: new Uint8ClampedArray() })).toMatchObject({ isVeryDark: false, white: 0 });
  expect(exposureOf({ width: 1, height: 1, pixels: new Uint8ClampedArray(4) })).toMatchObject({ isVeryDark: false, white: 0 }); // Clear.
});

test("of the same thing, the photo with good light and contrast has the most", () => {
  const random = randomFrom(5), values = Array.from({ length: 48 * 36 }, () => 30 + random() * 195);
  const lightOf = (change: (value: number) => number) => exposureOf(pictureOf((x, y) => change(values[y * 48 + x]!), [48, 36])).light;
  const good = lightOf((value) => value);
  expect(good).toBeGreaterThan(lightOf((value) => 130 + value * 0.45)); // Washed out.
  expect(good).toBeGreaterThan(lightOf((value) => value * 0.75));
  expect(good).toBeGreaterThan(lightOf((value) => value * 1.6));
  expect(good).toBeLessThanOrEqual(1);
});
