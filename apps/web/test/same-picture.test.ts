import { expect, test } from "vitest";
import { comparedPicture, isSamePicture } from "../src/same-picture.ts";

type Rgb = readonly [number, number, number];
/** Somebody far away. The place is where the feet are, and the size is all of them, in pixels. */
interface Person {
  readonly x: number;
  readonly y: number;
  readonly size: number;
  readonly coat: Rgb;
  readonly hair: Rgb;
}
interface Camera {
  readonly dx?: number;
  readonly dy?: number;
  readonly brighter?: number;
  /** Averages of so many pixels to each side. */
  readonly blur?: number;
}

const [WIDTH, HEIGHT] = [256, 170];
const anna: Person = { x: 150, y: 140, size: 24, coat: [180, 40, 45], hair: [60, 40, 30] };
const ben: Person = { x: 72, y: 150, size: 40, coat: [40, 70, 130], hair: [210, 180, 120] };

/** A house with windows under a sky, with people before it. */
function photoOf(people: readonly Person[], { dx = 0, dy = 0, brighter = 1, blur = 0 }: Camera = {}) {
  const colorAt = (x: number, y: number): Rgb => {
    for (const { x: middle, y: feet, size, coat, hair } of people) {
      const [u, v] = [(x - middle) / size, (feet - y) / size];
      if (v > 0 && v < 0.85 && Math.abs(u) < 0.16) return v < 0.4 ? [45, 45, 60] : coat;
      if (u ** 2 + (v - 0.92) ** 2 < 0.09 ** 2) return v > 0.93 ? hair : [225, 185, 160];
    }
    if (y < 40 + x / 12) return [150 + y, 185 + y / 2, 235];
    if (y > 145) return [105 + (x % 7) * 3, 110, 95];
    return x % 32 > 9 && x % 32 < 21 && y % 30 > 6 && y % 30 < 22 ? [60, 75, 90] : [200 - x / 8, 170 - x / 8, 135];
  };
  const data = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
  for (let y = 0; y < HEIGHT; y++) for (let x = 0; x < WIDTH; x++) {
    const sum = [0, 0, 0];
    for (let v = -blur; v <= blur; v++) for (let u = -blur; u <= blur; u++) colorAt(x + dx + u, y + dy + v).forEach((value, i) => (sum[i]! += value));
    data.set([...sum.map((value) => (value / (2 * blur + 1) ** 2) * brighter), 255], (y * WIDTH + x) * 4);
  }
  return comparedPicture({ data, width: WIDTH, height: HEIGHT });
}
const isSame = async (one: readonly Person[], other: readonly Person[], camera?: Camera) => isSamePicture(photoOf(one), photoOf(other, camera));

test("the same scene with the camera moved, in other light or a little out of focus is the same", async () => {
  expect(await isSame([anna, ben], [anna, ben])).toBe(true);
  expect(await isSame([anna, ben], [{ ...anna, x: 151 }, { ...ben, x: 71 }], { dx: 7, dy: -4 })).toBe(true);
  for (const brighter of [0.8, 1.2]) expect(await isSame([anna, ben], [anna, ben], { brighter }), String(brighter)).toBe(true); // The sky gets too bright.
  expect(await isSame([anna, ben], [anna, ben], { blur: 1, dx: 2 })).toBe(true);
  expect(await isSame([anna, ben], [anna, ben], { blur: 5, dx: 3 })).toBe(true); // Clearly out of focus, which is why one of them can go.
  expect(await isSame([], [], { dx: -5, brighter: 0.9 })).toBe(true);
});

test("somebody else far away, whose face nobody could find, makes it another picture", async () => {
  const clara: Person = { ...anna, coat: [225, 220, 210], hair: [220, 190, 120] };
  for (const camera of [{}, { dx: 6, dy: 3 }, { brighter: 1.15 }, { blur: 1 }, { blur: 4 }]) {
    expect(await isSame([anna], [clara], camera), JSON.stringify(camera)).toBe(false);
    expect(await isSame([ben, anna], [ben, clara], camera), JSON.stringify(camera)).toBe(false);
  }
  expect(await isSame([anna, ben], [anna])).toBe(false);
  expect(await isSame([anna], [anna, ben])).toBe(false);
});

test("who was compared by the face may move a little more, but not become somebody else", async () => {
  const near = { ...ben, x: 120, y: 200, size: 150 }, face = { x: 105 / WIDTH, y: 48 / HEIGHT, width: 30 / WIDTH, height: 28 / HEIGHT };
  const warmer = { ...near, coat: [46, 74, 124] as const };
  expect(await isSamePicture(photoOf([near]), photoOf([warmer]))).toBe(false);
  expect(await isSamePicture(photoOf([near]), photoOf([warmer]), [face])).toBe(true);
  expect(await isSamePicture(photoOf([near]), photoOf([{ ...near, coat: [180, 40, 45] }]), [face])).toBe(false);
});

test("another picture, a black one and a tiny one say no or yes, and never fail", async () => {
  const plain = (width: number, height: number, value: number) => comparedPicture({ width, height, data: new Uint8ClampedArray(width * height * 4).fill(value) });
  expect(await isSamePicture(photoOf([anna]), plain(WIDTH, HEIGHT, 120))).toBe(false);
  expect(await isSamePicture(plain(WIDTH, HEIGHT, 0), plain(WIDTH, HEIGHT, 0))).toBe(true);
  for (const [width, height] of [[1, 1], [3, 256], [256, 2]] as const) expect(typeof await isSamePicture(plain(width, height, 90), plain(width, height, 90))).toBe("boolean");
});
