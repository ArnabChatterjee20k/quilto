import { describe, expect, it } from "vitest";
import { adjustmentAmounts, adjustPixels, noAdjustments, parsePhotoAdjustments, photoLooks } from "../src/index.ts";
import type { PhotoAdjustments } from "../src/index.ts";
import { oklabFromSrgb } from "../src/oklab.ts";
import { partOfAllowedTime } from "./timing.ts";

type Rgb = readonly [number, number, number];
const changed = (changes: Partial<PhotoAdjustments>): PhotoAdjustments => ({ ...noAdjustments, ...changes });
/** Averaged over 64 x 64 pixels, so that rounding by place shows parts of a step. */
function adjusted(color: Rgb, changes: Partial<PhotoAdjustments>): Rgb {
  const pixels = Uint8ClampedArray.from({ length: 64 * 64 * 4 }, (_, i) => [...color, 255][i % 4]!);
  adjustPixels(pixels, 64, 0, 0, adjustmentAmounts(changed(changes))!);
  return [0, 1, 2].map((channel) => pixels.reduce((sum, value, i) => sum + (i % 4 === channel ? value : 0), 0) / 4096) as unknown as Rgb;
}
const labOf = ([red, green, blue]: Rgb) => {
  const [lightness, a, b] = oklabFromSrgb(red / 255, green / 255, blue / 255);
  return { lightness, chroma: Math.hypot(a, b), hue: (Math.atan2(b, a) * 180) / Math.PI };
};
const extremes: Partial<PhotoAdjustments>[] = (["brightness", "contrast", "saturation", "warmth"] as const).flatMap((name) => [{ [name]: 100 }, { [name]: -100 }]);

describe("parsePhotoAdjustments", () => {
  it("keeps what was saved, and lets a bad value cost only itself", () => {
    for (const { adjustments } of photoLooks) expect(parsePhotoAdjustments(JSON.parse(JSON.stringify(adjustments)))).toEqual(adjustments);
    expect(parsePhotoAdjustments({ brightness: 20, contrast: "40", saturation: NaN, warmth: null, fade: -5, extra: 1 })).toEqual(changed({ brightness: 20 }));
    expect(parsePhotoAdjustments({ brightness: 1e9, contrast: -Infinity, fade: 200 })).toEqual(changed({ brightness: 100, contrast: -100, fade: 100 }));
    expect(parsePhotoAdjustments({ warmth: 10, get contrast() { throw new Error("no"); } })).toEqual(changed({ warmth: 10 }));
    expect(parsePhotoAdjustments({})).toEqual(noAdjustments);
    for (const value of [null, undefined, 5, "warm", [], () => 1]) expect(parsePhotoAdjustments(value)).toBeUndefined();
  });
});

describe("adjustmentAmounts", () => {
  it("lets a photo's own values replace the collage's, and is nothing when nothing changes", () => {
    const collage = changed({ warmth: 50, contrast: 20 });
    expect(adjustmentAmounts(collage)).toEqual([0.5, 0, 0.2, 0, 0]);
    expect(adjustmentAmounts(collage, changed({ fade: 100 }))).toEqual([0, 0, 0, 0, 1]);
    expect(adjustmentAmounts(collage, noAdjustments)).toBeUndefined();
    expect(adjustmentAmounts(undefined)).toBeUndefined();
    expect(adjustmentAmounts(changed({ warmth: NaN }))).toBeUndefined();
    expect(adjustmentAmounts(changed({ warmth: 900, fade: -50 }))).toEqual([1, 0, 0, 0, 0]);
  });
});

describe("photoLooks", () => {
  it("have their own names and usable values", () => {
    expect(new Set(photoLooks.map(({ id }) => id)).size).toBe(photoLooks.length);
    expect(new Set(photoLooks.map(({ name }) => name)).size).toBe(photoLooks.length);
    for (const { adjustments } of photoLooks) expect(adjustmentAmounts(adjustments)).toBeDefined();
  });

  // For each look: how light and how colorful skin gets, as a share of what it was. Close to what the looks do, so that
  // a stronger one has to be looked at with real faces first.
  const skinLimits: Record<string, { light: [number, number]; color?: [number, number] }> = {
    bright: { light: [1.02, 1.12], color: [1.03, 1.16] },
    warm: { light: [1, 1.03], color: [1.1, 1.28] },
    cool: { light: [0.97, 1.03], color: [0.78, 0.94] },
    vivid: { light: [0.95, 1.08], color: [1.07, 1.21] },
    faded: { light: [0.98, 1.62], color: [0.69, 0.78] },
    "black-and-white": { light: [0.95, 1.06] },
  };

  it("keep dark and light skin believable, also in dim light", () => {
    const skin: Rgb[] = [[30, 21, 17], [52, 36, 28], [60, 46, 40], [96, 65, 52], [130, 92, 67], [161, 126, 84], [198, 134, 105], [215, 180, 150], [240, 200, 178]];
    expect(Object.keys(skinLimits)).toEqual(photoLooks.map(({ id }) => id));
    for (const { id, adjustments } of photoLooks) {
      const { light, color } = skinLimits[id]!;
      for (const tone of skin) {
        const [before, after] = [labOf(tone), labOf(adjusted(tone, adjustments))];
        expect(after.lightness / before.lightness, `${id} ${tone}`).toBeGreaterThan(light[0]);
        expect(after.lightness / before.lightness, `${id} ${tone}`).toBeLessThan(light[1]);
        if (!color) continue;
        expect(after.chroma / before.chroma, `${id} ${tone}`).toBeGreaterThan(color[0]);
        expect(after.chroma / before.chroma, `${id} ${tone}`).toBeLessThan(color[1]);
        expect(Math.abs(after.hue - before.hue), `${id} ${tone}`).toBeLessThan(7);
      }
    }
  });

  it("keep lemons yellow and sunsets smooth", () => {
    const yellows: Rgb[] = [[250, 220, 20], [255, 240, 60], [255, 225, 0], [245, 225, 20], [250, 230, 20], [255, 250, 120], [255, 170, 30]];
    for (const { id, adjustments } of photoLooks) {
      if (id === "black-and-white" || id === "faded") continue; // They are meant to lose color.
      for (const color of yellows) expect(labOf(adjusted(color, adjustments)).chroma / labOf(color).chroma, `${id} ${color}`).toBeGreaterThan(0.9);
    }
    const ramps: ((part: number) => Rgb)[] = [(part) => [150 + 105 * part, 110 + 135 * part, 10 + 60 * part], (part) => [120 + 135 * part, 40 + 190 * part, 60 + 40 * part]];
    const apart = (one: Rgb, other: Rgb) => {
      const [first, second] = [one, other].map(([red, green, blue]) => oklabFromSrgb(red / 255, green / 255, blue / 255)) as [Rgb, Rgb];
      return Math.hypot(first[0] - second[0], first[1] - second[1], first[2] - second[2]);
    };
    for (const { id, adjustments } of photoLooks) for (const ramp of ramps) {
      const before = Array.from({ length: 33 }, (_, i) => ramp(i / 32));
      const after = before.map((color) => adjusted(color, adjustments));
      for (let i = 1; i < before.length; i++) expect(apart(after[i]!, after[i - 1]!) / apart(before[i]!, before[i - 1]!), `${id} ${before[i]}`).toBeLessThan(1.6);
    }
  });
});

describe("adjustPixels", () => {
  it("keeps black, white and the order of greys, and never makes a step much larger", () => {
    for (const changes of [...extremes, { fade: 100 }, { brightness: 100, contrast: -100 }, { brightness: -100, contrast: -100 }, { brightness: 100, contrast: 100 }, { brightness: -100, contrast: 100, fade: 50 }, ...photoLooks.map((look) => look.adjustments)]) {
      // One column for each grey, averaged from top to bottom.
      const pixels = Uint8ClampedArray.from({ length: 256 * 256 * 4 }, (_, i) => (i % 4 === 3 ? 255 : (i >> 2) % 256));
      adjustPixels(pixels, 256, 0, 0, adjustmentAmounts(changed(changes))!);
      const greys = Array.from({ length: 256 }, (_, column) => {
        const sum = [0, 0, 0];
        for (let row = 0; row < 256; row++) for (let channel = 0; channel < 3; channel++) sum[channel]! += pixels[(row * 256 + column) * 4 + channel]!;
        return labOf(sum.map((value) => value / 256) as unknown as Rgb).lightness;
      });
      for (let i = 1; i < 256; i++) {
        const [from, to] = [labOf([i - 1, i - 1, i - 1]).lightness, labOf([i, i, i]).lightness];
        expect(greys[i]! - greys[i - 1]!, `${JSON.stringify(changes)} at ${i}`).toBeGreaterThan(-0.001);
        if (i > 8) expect((greys[i]! - greys[i - 1]!) / (to - from), `${JSON.stringify(changes)} at ${i}`).toBeLessThan(Object.keys(changes).length === 1 ? 1.8 : 3);
      }
      if (changes.fade) continue;
      expect(adjusted([0, 0, 0], changes)).toEqual([0, 0, 0]);
      // Under a warmer or cooler light white has a tint, and otherwise none.
      if (changes.warmth) expect(labOf(adjusted([255, 255, 255], changes)).lightness).toBeGreaterThan(0.9);
      else expect(Math.min(...adjusted([255, 255, 255], changes))).toBeGreaterThan(254.9);
    }
  });

  it("does what each value says", () => {
    const color: Rgb = [150, 110, 90];
    const before = labOf(color);
    expect(labOf(adjusted(color, { brightness: 50 })).lightness).toBeGreaterThan(before.lightness + 0.03);
    expect(labOf(adjusted(color, { brightness: -50 })).lightness).toBeLessThan(before.lightness - 0.03);
    expect(labOf(adjusted(color, { saturation: 50 })).chroma).toBeGreaterThan(before.chroma * 1.1);
    expect(labOf(adjusted([40, 40, 40], { fade: 100 })).lightness).toBeGreaterThan(labOf([40, 40, 40]).lightness + 0.1);
    const [dark, light] = [labOf(adjusted([60, 60, 60], { contrast: 80 })).lightness, labOf(adjusted([190, 190, 190], { contrast: 80 })).lightness];
    expect(light - dark).toBeGreaterThan(labOf([190, 190, 190]).lightness - labOf([60, 60, 60]).lightness + 0.05);
    const [red, , blue] = adjusted([128, 128, 128], { warmth: 60 });
    expect(red).toBeGreaterThan(blue + 10);
    const [coolRed, , coolBlue] = adjusted([128, 128, 128], { warmth: -60 });
    expect(coolBlue).toBeGreaterThan(coolRed + 10);
    // Warmth goes along the line between blue and yellow-orange, not to green or pink.
    expect(labOf([red, adjusted([128, 128, 128], { warmth: 60 })[1], blue]).hue).toBeGreaterThan(68);
    expect(labOf([red, adjusted([128, 128, 128], { warmth: 60 })[1], blue]).hue).toBeLessThan(76);
    // Pale colors gain most.
    const gain = (from: Rgb) => labOf(adjusted(from, { saturation: 60 })).chroma / labOf(from).chroma - 1;
    expect(gain([110, 60, 170])).toBeLessThan(gain([125, 110, 140]) * 0.75);
    // More light on a color doesn't change its hue.
    for (const brightness of [-100, -40, 40]) expect(Math.abs(labOf(adjusted(color, { brightness })).hue - before.hue)).toBeLessThan(1.5);
  });

  it("makes every color grey in black and white", () => {
    const pixels = Uint8ClampedArray.from({ length: 4096 * 4 }, (_, i) => (i % 4 === 3 ? 255 : (i * 7919) % 256));
    adjustPixels(pixels, 64, 3, 5, adjustmentAmounts(changed({ saturation: -100, contrast: 25 }))!);
    for (let i = 0; i < pixels.length; i += 4) expect(new Set(pixels.slice(i, i + 3)).size).toBe(1);
  });

  it("rounds by place, so a smooth sky keeps its colors between the steps", () => {
    // Slowly from one blue to the next. Without rounding by place each stretch would have one color.
    const means = Array.from({ length: 12 }, (_, i) => adjusted([100 + i, 150 + i, 210], { contrast: -60, brightness: 10 })[0]);
    const parts = means.map((mean) => Math.abs(mean - Math.round(mean)));
    expect(Math.max(...parts)).toBeGreaterThan(0.25);
    for (let i = 1; i < means.length; i++) expect(means[i]! - means[i - 1]!).toBeGreaterThan(0.3);
  });

  it("does a picture in parts as in one piece, and keeps opacity", () => {
    const amounts = adjustmentAmounts(changed({ warmth: 40, brightness: 20, saturation: 60 }))!;
    const whole = Uint8ClampedArray.from({ length: 40 * 30 * 4 }, (_, i) => (i * 31) % 256);
    const [before, lower] = [whole.slice(), whole.slice(40 * 13 * 4)];
    adjustPixels(whole, 40, 7, 100, amounts);
    adjustPixels(lower, 40, 7, 113, amounts);
    expect(lower).toEqual(whole.slice(40 * 13 * 4));
    for (let i = 3; i < whole.length; i += 4) expect(whole[i]).toBe(before[i]);
  });

  it("is fast", () => {
    const pixels = Uint8ClampedArray.from({ length: 250_000 * 4 }, (_, i) => (i * 31) % 256);
    const amounts = adjustmentAmounts(photoLooks[3]!.adjustments)!;
    expect(partOfAllowedTime(50, 6, () => adjustPixels(pixels, 500, 0, 0, amounts))).toBeLessThan(1);
  });
});
