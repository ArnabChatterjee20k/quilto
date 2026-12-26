import { expect, test } from "vitest";
import { adjustmentAmounts, adjustPixels, matchTo, middleLight, noAdjustments, oklabFromSrgb, photoFilters, photoLight } from "@quilto/engine";
import type { FaceBox, PhotoAdjustments, PhotoLight } from "@quilto/engine";

const WIDTH = 48, HEIGHT = 36;
type Color = readonly [number, number, number];

/** Greys from `dark` to `light` in this light, with a square of skin when `skin` is given. */
function photo(dark: number, light: number, cast: Color = [1, 1, 1], skin?: Color): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
  for (let i = 0; i < WIDTH * HEIGHT; i++) {
    const [x, y] = [i % WIDTH, Math.floor(i / WIDTH)];
    const isSkin = skin && x >= 16 && x < 32 && y >= 10 && y < 26;
    const color = isSkin ? skin : [0, 1, 2].map(() => dark + ((light - dark) * x) / (WIDTH - 1));
    pixels.set([...color.map((value, channel) => value * cast[channel]!), 255], i * 4);
  }
  return pixels;
}

const face: FaceBox = { x: 1 / 3, y: 10 / 36, width: 1 / 3, height: 16 / 36 };
const measured = (pixels: Uint8ClampedArray, faces: readonly FaceBox[] = []) => photoLight(pixels, WIDTH, HEIGHT, faces);
const skins: readonly Color[] = [[236, 196, 172], [198, 146, 116], [122, 80, 58], [74, 48, 36]];

function matched(pixels: Uint8ClampedArray, light: PhotoLight, aim: PhotoLight, strength = 1, filter?: PhotoAdjustments): Uint8ClampedArray {
  const changed = new Uint8ClampedArray(pixels), amounts = adjustmentAmounts(filter, undefined, { ...matchTo(light, aim), strength });
  if (amounts) adjustPixels(changed, WIDTH, 0, 0, amounts);
  return changed;
}

const lab = (color: ArrayLike<number>, at = 0) => oklabFromSrgb(color[at]! / 255, color[at + 1]! / 255, color[at + 2]! / 255);
const IN_FACE = (18 * WIDTH + 24) * 4;

test("photos in other light come closer to each other, more with more strength", () => {
  const photos = [photo(10, 150), photo(60, 250), photo(30, 200, [1, 0.9, 0.7]), photo(30, 200, [0.8, 0.95, 1])];
  const lights = photos.map((pixels) => measured(pixels)), aim = middleLight(lights)!;
  const apart = (strength: number) => {
    const after = photos.map((pixels, i) => measured(matched(pixels, lights[i]!, aim, strength)));
    const widest = (valueOf: (light: PhotoLight) => number) => Math.max(...after.map(valueOf)) - Math.min(...after.map(valueOf));
    return [widest(({ lights }) => lights[2]!), widest(({ castB }) => castB)] as const;
  };
  const [none, half, all] = [apart(0), apart(0.5), apart(1)];
  for (const i of [0, 1] as const) {
    expect(half[i]).toBeLessThan(none[i] * 0.85);
    expect(all[i]).toBeLessThan(none[i] * 0.65);
  }
});

test("without strength nothing changes, and the photo that others come closer to stays as it is", () => {
  const light = measured(photo(10, 150)), other = measured(photo(60, 250));
  expect(adjustmentAmounts(undefined, undefined, { ...matchTo(light, other), strength: 0 })).toBeUndefined();
  const itself = matchTo(light, light);
  expect([itself.warmth, itself.tint, ...itself.curve]).toEqual([0, 0, 0, 0, 0, 0].map((value) => expect.closeTo(value, 5)));
});

test("black and white takes no color", () => {
  const grey = photo(20, 180), warm = measured(photo(60, 240, [1, 0.85, 0.6]));
  const { warmth, tint } = matchTo(measured(grey), warm);
  expect([warmth, tint].map(Math.abs)).toEqual([0, 0]);
});

test("a night stays a night", () => {
  const night = photo(8, 70, [0.7, 0.8, 1]), light = measured(night);
  expect(light.night).toBe(1);
  const after = measured(matched(night, light, measured(photo(60, 250))));
  expect(after.lights[2]! - light.lights[2]!).toBeLessThan(0.05);
});

test.each(skins)("skin of %i, %i, %i keeps its lightness and gets no further from natural, with any filter", (...skin) => {
  const pixels = photo(60, 190, [1, 1, 1], skin), light = measured(pixels, [face]);
  const shade = lab(pixels, IN_FACE)[0];
  for (const aim of [measured(photo(0, 90, [0.7, 0.9, 1])), measured(photo(120, 255, [1, 0.85, 0.6]))])
    expect(Math.abs(lab(matched(pixels, light, aim), IN_FACE)[0] - shade)).toBeLessThan(0.05);
  /** The angle from the hue of skin in even light, in what shows. */
  const off = (color: Uint8ClampedArray) => {
    const [, a, b] = lab(color, IN_FACE);
    return Math.abs(Math.atan2(b, a) - 0.9);
  };
  const warm = measured(photo(60, 190, [1, 0.8, 0.5]));
  for (const { adjustments } of photoFilters.filter(({ group }) => group === "warm")) {
    const alone = new Uint8ClampedArray(pixels);
    adjustPixels(alone, WIDTH, 0, 0, adjustmentAmounts(adjustments)!);
    expect(off(matched(pixels, light, warm, 1, adjustments))).toBeLessThan(off(alone) + 0.05);
  }
});

test("a portrait with too little light gets lighter by what is missing, and dark skin in enough light doesn't", () => {
  const other = measured(photo(60, 240), []);
  for (const skin of skins) {
    const lit = photo(60, 240, [1, 1, 1], skin), dark = lit.map((value, i) => (i % 4 === 3 ? value : value * 0.5));
    const [before, enough] = [dark, lit].map((pixels) => lab(pixels, IN_FACE)[0]) as [number, number];
    const after = lab(matched(dark, measured(dark, [face]), other), IN_FACE)[0];
    expect((after - before) / (enough - before)).toBeGreaterThan(0.3); // Up to enough light, not to as much as there could be.
    expect(after).toBeLessThan(enough + 0.02);
    expect(Math.abs(lab(matched(lit, measured(lit, [face]), other), IN_FACE)[0] - enough)).toBeLessThan(0.03);
    // Among photos that are as dark, it stays with them.
    expect(lab(matched(dark, measured(dark, [face]), measured(dark)), IN_FACE)[0]).toBeLessThan(before + 0.03);
  }
});

test("white stays white, and the noise in the dark stays there", () => {
  const white = photo(200, 255), dark = photo(20, 150);
  const paler = matched(white, measured(white), measured(dark));
  expect(lab(paler, (WIDTH - 1) * 4)[0]).toBeGreaterThan(0.95);
  expect(lab(paler, (WIDTH / 2) * 4)[0]).toBeGreaterThan(lab(white, (WIDTH / 2) * 4)[0] - 0.14);
  const { curve: [brightness, contrast, highlights, shadows] } = matchTo(measured(dark), measured(white));
  const lifted = new Uint8ClampedArray([9, 9, 9, 255]);
  adjustPixels(lifted, 1, 0, 0, adjustmentAmounts({ ...noAdjustments, brightness: brightness * 100, contrast: contrast * 100, highlights: highlights * 100, shadows: shadows * 100 })!);
  expect(lab(lifted)[0] / lab([9, 9, 9])[0]).toBeLessThan(1.6);
});

test("a wall or snow that is white all over stays nearly as white beside darker photos", () => {
  const dark = measured(photo(20, 150));
  for (const lightness of [250, 237]) {
    const white = photo(lightness - 4, lightness + 4), after = matched(white, measured(white), dark);
    const averageOf = (pixels: Uint8ClampedArray) => pixels.reduce((sum, value, i) => (i % 4 === 1 ? sum + value : sum), 0) / (WIDTH * HEIGHT);
    expect(averageOf(white) - averageOf(after), `${lightness}`).toBeLessThan(12);
  }
});

test("contrast rises less than it falls", () => {
  const flat = photo(100, 150), hard = photo(5, 250);
  const contrast = (pixels: Uint8ClampedArray) => (({ lights }) => lights[4]! - lights[0]!)(measured(pixels));
  const between = contrast(hard) - contrast(flat);
  expect(contrast(matched(flat, measured(flat), measured(hard))) - contrast(flat)).toBeLessThan(between * 0.55);
  expect(contrast(hard) - contrast(matched(hard, measured(hard), measured(flat)))).toBeGreaterThan(between * 0.25);
});

test("empty and clear photos give numbers", () => {
  for (const light of [photoLight(new Uint8ClampedArray(0), 0, 0), measured(new Uint8ClampedArray(WIDTH * HEIGHT * 4)), measured(photo(0, 0)), measured(photo(255, 255))]) {
    const { warmth, tint, curve } = matchTo(light, measured(photo(20, 200)));
    expect([warmth, tint, ...curve].every(Number.isFinite)).toBe(true);
  }
  expect(middleLight([])).toBeUndefined();
});
