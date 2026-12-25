import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { adjustmentAmounts, adjustPixels, grainLevels, isSame, noAdjustments, parsePhotoAdjustments, photoFilters, speckSize } from "../src/index.ts";
import type { PhotoAdjustments, PhotoPlace } from "../src/index.ts";
import { oklabFromSrgb } from "../src/oklab.ts";
import { partOfAllowedTime } from "./timing.ts";

type Rgb = readonly [number, number, number];
const changed = (changes: Partial<PhotoAdjustments>): PhotoAdjustments => ({ ...noAdjustments, ...changes });
/** One column for each color, averaged over its pixels, so that rounding by place shows parts of a step. */
function allAdjusted(colors: readonly Rgb[], changes: Partial<PhotoAdjustments>, rows = 256): Rgb[] {
  const pixels = Uint8ClampedArray.from({ length: colors.length * rows * 4 }, (_, i) => (i % 4 === 3 ? 255 : colors[(i >> 2) % colors.length]![i % 4]!));
  adjustPixels(pixels, colors.length, 0, 0, adjustmentAmounts(changed(changes))!);
  return colors.map((_, column) => {
    const sum: [number, number, number] = [0, 0, 0];
    for (let row = 0; row < rows; row++) for (const channel of [0, 1, 2] as const) sum[channel] += pixels[(row * colors.length + column) * 4 + channel]! / rows;
    return sum;
  });
}
const adjusted = (color: Rgb, changes: Partial<PhotoAdjustments>): Rgb => allAdjusted([color], changes, 4096)[0]!;
const labOf = ([red, green, blue]: Rgb) => {
  const [lightness, a, b] = oklabFromSrgb(red / 255, green / 255, blue / 255);
  return { lightness, chroma: Math.hypot(a, b), hue: (Math.atan2(b, a) * 180) / Math.PI };
};
const extremes: Partial<PhotoAdjustments>[] = (["brightness", "contrast", "highlights", "shadows", "saturation", "warmth", "tint"] as const).flatMap((name) => [{ [name]: 100 }, { [name]: -100 }]);

describe("parsePhotoAdjustments", () => {
  it("keeps what was saved, and lets a bad value cost only itself", () => {
    for (const { adjustments } of photoFilters) expect(parsePhotoAdjustments(JSON.parse(JSON.stringify(adjustments)))).toEqual(adjustments);
    expect(parsePhotoAdjustments({ brightness: 20, contrast: "40", saturation: NaN, warmth: null, fade: -5, extra: 1 })).toEqual(changed({ brightness: 20 }));
    expect(parsePhotoAdjustments({ vignette: -9, grain: 300 })).toEqual(changed({ grain: 100 }));
    expect(parsePhotoAdjustments({ strength: -5, tint: -300, highlightWarmth: "9" })).toEqual(changed({ strength: 0, tint: -100 }));
    expect(parsePhotoAdjustments({ brightness: 1e9, contrast: -Infinity, fade: 200 })).toEqual(changed({ brightness: 100, contrast: -100, fade: 100 }));
    expect(parsePhotoAdjustments({ warmth: 10, get contrast() { throw new Error("no"); } })).toEqual(changed({ warmth: 10 }));
    expect(parsePhotoAdjustments({})).toEqual(noAdjustments);
    for (const value of [null, undefined, 5, "warm", [], () => 1]) expect(parsePhotoAdjustments(value)).toBeUndefined();
  });
});

describe("adjustmentAmounts", () => {
  it("lets a photo's own values replace the collage's, and is nothing when nothing changes", () => {
    const collage = changed({ warmth: 50, contrast: 20 });
    const none = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    expect(adjustmentAmounts(collage)).toEqual([0.5, 0, 0.2, 0, 0, ...none]);
    expect(adjustmentAmounts(collage, changed({ fade: 100 }))).toEqual([0, 0, 0, 0, 1, ...none]);
    expect(adjustmentAmounts(collage, noAdjustments)).toBeUndefined();
    expect(adjustmentAmounts(undefined)).toBeUndefined();
    expect(adjustmentAmounts(changed({ warmth: NaN }))).toBeUndefined();
    expect(adjustmentAmounts(changed({ warmth: 900, fade: -50 }))).toEqual([1, 0, 0, 0, 0, ...none]);
  });

  it("takes as much of everything as the strength says", () => {
    const { adjustments } = photoFilters.find(({ id }) => id === "nightfall")!;
    const all = adjustmentAmounts(adjustments)!;
    adjustmentAmounts({ ...adjustments, strength: 40 })!.forEach((amount, i) => expect(amount).toBeCloseTo(all[i]! * 0.4, 9));
    for (const strength of [0, -20, NaN]) expect(adjustmentAmounts({ ...adjustments, strength })).toBeUndefined();
    expect(adjustmentAmounts({ ...adjustments, strength: 500 })).toEqual(all);
  });
});

describe("photoFilters", () => {
  it("have their own names and usable values", () => {
    expect(new Set(photoFilters.map(({ id }) => id)).size).toBe(photoFilters.length);
    expect(new Set(photoFilters.map(({ name }) => name)).size).toBe(photoFilters.length);
    for (const { adjustments } of photoFilters) expect(adjustmentAmounts(adjustments)).toBeDefined();
    expect(photoFilters.length).toBeGreaterThanOrEqual(20);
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
    crisp: { light: [0.55, 1.10], color: [0.29, 0.60] },
    soft: { light: [1.02, 1.32], color: [0.74, 0.98] },
    honey: { light: [0.98, 1.13], color: [1.37, 1.83] },
    "late-sun": { light: [0.81, 1.00], color: [1.22, 1.78] },
    clay: { light: [0.95, 1.08], color: [0.61, 0.88] },
    frost: { light: [1.01, 1.20], color: [0.25, 0.66] },
    lagoon: { light: [0.75, 1.02], color: [0.57, 0.85] },
    dawn: { light: [1.00, 1.18], color: [0.82, 0.96] },
    album: { light: [0.98, 1.55], color: [0.44, 0.81] },
    matinee: { light: [0.87, 1.01], color: [0.48, 1.08] },
    postcard: { light: [1.01, 1.48], color: [0.94, 1.26] },
    pencil: { light: [1.02, 1.21] },
    ink: { light: [0.52, 1.08] },
    sepia: { light: [0.99, 1.10] },
    moonlight: { light: [0.82, 1.04] },
    poster: { light: [0.78, 1.18], color: [1.14, 1.59] },
    jungle: { light: [0.67, 1.01], color: [0.76, 1.25] },
    nightfall: { light: [0.64, 1.01], color: [0.66, 1.05] },
  };

  it("keep dark and light skin believable, also in dim light", () => {
    const skin: Rgb[] = [[30, 21, 17], [52, 36, 28], [60, 46, 40], [96, 65, 52], [130, 92, 67], [161, 126, 84], [198, 134, 105], [215, 180, 150], [240, 200, 178]];
    expect(Object.keys(skinLimits).sort()).toEqual(photoFilters.map(({ id }) => id).sort());
    for (const { id, adjustments } of photoFilters) {
      const { light, color } = skinLimits[id]!;
      for (const tone of skin) {
        const [before, after] = [labOf(tone), labOf(adjusted(tone, adjustments))];
        expect(after.lightness / before.lightness, `${id} ${tone}`).toBeGreaterThan(light[0]);
        expect(after.lightness / before.lightness, `${id} ${tone}`).toBeLessThan(light[1]);
        if (!color) continue;
        expect(after.chroma / before.chroma, `${id} ${tone}`).toBeGreaterThan(color[0]);
        expect(after.chroma / before.chroma, `${id} ${tone}`).toBeLessThan(color[1]);
        // How far it goes toward pink, green or blue. A turn of the hue shows less, the less color there is.
        const turn = after.hue - before.hue;
        expect(after.chroma * Math.abs(Math.sin((turn * Math.PI) / 180)), `${id} ${tone}`).toBeLessThan(0.0125);
        if (after.chroma > 0.03) expect(Math.abs(turn), `${id} ${tone}`).toBeLessThan(15);
      }
    }
  });

  it("keep the hue of every skin, from very light to very dark, in the light and in the shade", () => {
    // The ten tones of the Monk scale.
    const scale = ["f6ede4", "f3e7db", "f7ead0", "eadaba", "d7bd96", "a07e56", "825c43", "604134", "3a312a", "292420"].map((hex) => [0, 2, 4].map((at) => parseInt(hex.slice(at, at + 2), 16)) as unknown as Rgb);
    // A third of the light.
    const shaded = scale.map((tone) => tone.map((value) => Math.round(255 * (((value / 255) ** 2.2 * 0.3) ** (1 / 2.2)))) as unknown as Rgb);
    // Very light skin has hardly more color than a wall, and in the shade nothing tells it from a grey one. So it takes on more there.
    const most = [...[0.026, 0.026, 0.036, 0.044, 0.032, 0.015, 0.015, 0.015, 0.015, 0.015], ...[0.075, 0.075, 0.08, 0.07, 0.037, 0.015, 0.015, 0.015, 0.015, 0.015]];
    for (const { id, adjustments } of photoFilters) {
      if (adjustments.saturation === -100) continue;
      const tones = [...scale, ...shaded].map(labOf);
      for (const [i, after] of allAdjusted([...scale, ...shaded], adjustments, 1024).map(labOf).entries()) {
        const turn = ((after.hue - tones[i]!.hue) * Math.PI) / 180;
        expect(after.chroma * Math.hypot(Math.sin(turn), Math.min(0, Math.cos(turn))), `${id}, tone ${(i % 10) + 1}${i > 9 ? " in the shade" : ""}`).toBeLessThan(most[i]!);
      }
      // Whoever is darker stays darker.
      const lights = allAdjusted(scale, adjustments, 1024).map((tone) => labOf(tone).lightness);
      for (let i = 4; i < 10; i++) expect(lights[i]!, `${id}, tone ${i + 1}`).toBeLessThan(lights[i - 1]! - 0.02);
    }
  });

  it("leave the noise in grey walls, shade and clouds about as weak as it was", () => {
    const greys: Rgb[] = [[40, 40, 40], [80, 80, 80], [90, 90, 91], [128, 128, 128], [180, 180, 180], [220, 220, 220], [200, 192, 180], [150, 144, 135], [170, 172, 175], [45, 42, 40], [60, 58, 60], [72, 74, 75], [190, 196, 205], [225, 228, 232]];
    const count = 4000;
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const noise = () => Math.sqrt(-2 * Math.log(random())) * Math.cos(2 * Math.PI * random());
    /** How far the colors lie around their middle. */
    const colorNoise = (pixels: Uint8ClampedArray) => {
      let [sumA, sumB, squares] = [0, 0, 0];
      for (let i = 0; i < pixels.length; i += 4) {
        const [, a, b] = oklabFromSrgb(pixels[i]! / 255, pixels[i + 1]! / 255, pixels[i + 2]! / 255);
        sumA += a;
        sumB += b;
        squares += a * a + b * b;
      }
      return Math.sqrt(squares / count - (sumA / count) ** 2 - (sumB / count) ** 2);
    };
    for (const strength of [1, 2]) for (const grey of greys) {
      const photo = Uint8ClampedArray.from({ length: count * 4 }, (_, i) => (i % 4 === 3 ? 255 : grey[i % 4]! + strength * noise()));
      const before = colorNoise(photo);
      for (const { id, adjustments } of photoFilters) {
        const pixels = new Uint8ClampedArray(photo);
        adjustPixels(pixels, 100, 0, 0, adjustmentAmounts(adjustments)!);
        expect(colorNoise(pixels) / before, `${id} on ${grey} with noise of ${strength}`).toBeLessThan(id === "poster" ? 1.65 : 1.5); // Poster makes all colors stronger.
      }
    }
  });

  it("can be told apart when they are small, but for the six oldest, which stay as they were", () => {
    // About what is in photos: skin, sky, clouds, leaves, wood, red cloth, dark clothes, and greys. The outer ones are nearer to the corners.
    const colors: Rgb[] = [[230, 235, 240], [150, 185, 225], [205, 200, 195], [60, 80, 45], [215, 170, 145], [150, 105, 80], [120, 120, 125], [165, 60, 45], [40, 45, 60], [90, 75, 60], [25, 25, 28], [240, 240, 238]];
    const oldest = ["original", "bright", "warm", "cool", "vivid", "faded", "black-and-white"];
    const seen = [{ id: "original", adjustments: noAdjustments }, ...photoFilters].map(({ id, adjustments }) => {
      const pixels = Uint8ClampedArray.from({ length: 48 * 48 * 4 }, (_, i) => (i % 4 === 3 ? 255 : colors[(((i >> 2) % 48 >> 2) * 5 + ((i >> 2) / 48 >> 2) * 7) % 12]![i % 4]!));
      const amounts = adjustmentAmounts(adjustments);
      if (amounts) adjustPixels(pixels, 48, 0, 0, amounts, { middleX: 24, middleY: 24, halfWidth: 24, halfHeight: 24, turn: [1, 0], speckPx: 0.04 });
      return { id, colors: Array.from({ length: 48 * 48 }, (_, i) => oklabFromSrgb(pixels[i * 4]! / 255, pixels[i * 4 + 1]! / 255, pixels[i * 4 + 2]! / 255)) };
    });
    for (const [i, one] of seen.entries()) for (const other of seen.slice(0, i)) {
      if (oldest.includes(one.id) && oldest.includes(other.id)) continue;
      const apart = one.colors.reduce((sum, color, at) => sum + Math.hypot(...color.map((value, channel) => value - other.colors[at]![channel]!)), 0) / one.colors.length;
      expect(apart, `${one.id} and ${other.id}`).toBeGreaterThan(0.03);
    }
  });

  it("keep lemons yellow and sunsets smooth", () => {
    const yellows: Rgb[] = [[250, 220, 20], [255, 240, 60], [255, 225, 0], [245, 225, 20], [250, 230, 20], [255, 250, 120], [255, 170, 30]];
    for (const { id, adjustments } of photoFilters) {
      if (adjustments.saturation < 0) continue; // They are meant to lose color.
      for (const color of yellows) expect(labOf(adjusted(color, adjustments)).chroma / labOf(color).chroma, `${id} ${color}`).toBeGreaterThan(0.9);
    }
    const ramps: ((part: number) => Rgb)[] = [(part) => [150 + 105 * part, 110 + 135 * part, 10 + 60 * part], (part) => [120 + 135 * part, 40 + 190 * part, 60 + 40 * part]];
    const apart = (one: Rgb, other: Rgb) => {
      const [first, second] = [one, other].map(([red, green, blue]) => oklabFromSrgb(red / 255, green / 255, blue / 255)) as [Rgb, Rgb];
      return Math.hypot(first[0] - second[0], first[1] - second[1], first[2] - second[2]);
    };
    for (const { id, adjustments } of photoFilters) for (const ramp of ramps) {
      const before = Array.from({ length: 33 }, (_, i) => ramp(i / 32));
      const after = before.map((color) => adjusted(color, adjustments));
      for (let i = 1; i < before.length; i++) expect(apart(after[i]!, after[i - 1]!) / apart(before[i]!, before[i - 1]!), `${id} ${before[i]}`).toBeLessThan(1.6);
    }
  });
});

const allGreys = Array.from({ length: 256 }, (_, i): Rgb => [i, i, i]);

describe("adjustPixels", () => {
  it("shows every collage that was kept before there were more filters as it was", () => {
    // From the version before. Never change these.
    const before: [PhotoAdjustments | object, string][] = [
      [{ brightness: 30, contrast: 5, saturation: 8, warmth: 0, fade: 0 }, "170cdf77fce3edc2"],
      [{ brightness: 8, contrast: 5, saturation: 0, warmth: 28, fade: 0 }, "36b98f705f4d1515"],
      [{ brightness: 5, contrast: 10, saturation: 0, warmth: -25, fade: 0 }, "1102f0e3d917b8d3"],
      [{ brightness: 22, contrast: 30, saturation: 30, warmth: 0, fade: 0 }, "e9d0c0e53ab1855f"],
      [{ brightness: 0, contrast: -5, saturation: -20, warmth: 15, fade: 65 }, "2cbe220bebacb31c"],
      [{ brightness: 17, contrast: 25, saturation: -100, warmth: 0, fade: 0 }, "f005b1c3eb904ec5"],
      [{ brightness: -40, contrast: 90, saturation: 60, warmth: -50, fade: 20 }, "17eb869d442358ac"],
    ];
    for (const [kept, expected] of before) {
      const pixels = Uint8ClampedArray.from({ length: 128 * 512 * 4 }, (_, i) => (Math.imul(i, 2654435761) >>> 13) & 255);
      adjustPixels(pixels, 128, 3, 5, adjustmentAmounts(parsePhotoAdjustments(kept))!);
      expect(createHash("sha256").update(pixels).digest("hex").slice(0, 16), JSON.stringify(kept)).toBe(expected);
    }
    // They still show which look they have.
    expect(before.slice(0, 6).map(([kept]) => photoFilters.find(({ adjustments }) => isSame(adjustments, parsePhotoAdjustments(kept)))?.id)).toEqual(["bright", "warm", "cool", "vivid", "faded", "black-and-white"]);
  });

  it("keeps neighboring colors neighbors on the screen, also next to black", () => {
    const farthest = (one: Rgb, other: Rgb) => Math.max(...one.map((value, channel) => Math.abs(value - other[channel]!)));
    // One channel next to 0 can move by more without anybody seeing it.
    const apartInLab = (one: Rgb, other: Rgb) => {
      const [from, to] = [one, other].map(([red, green, blue]) => oklabFromSrgb(red / 255, green / 255, blue / 255));
      return Math.hypot(...from!.map((value, i) => value - to![i]!));
    };
    const dark = Array.from({ length: 1000 }, (_, i): Rgb => [i % 10, Math.floor(i / 10) % 10, Math.floor(i / 100)]);
    const others = Array.from({ length: 1000 }, (_, i): Rgb => [(i * 97) % 255, (i * 193 + 20) % 255, i % 3 ? (i * 59) % 255 : i % 20]);
    const yellows = Array.from({ length: 1000 }, (_, i): Rgb => [225 + (i % 30), 215 + (i % 40), i % 25]);
    const nearlyGrey = Array.from({ length: 1000 }, (_, i): Rgb => [20 + 2.2 * (i % 100) + i / 50, 20 + 2.2 * (i % 100) + i / 100, 20 + 2.2 * (i % 100)].map(Math.round) as unknown as Rgb);
    for (const { id, adjustments } of [...photoFilters, ...[10, 25, 50, 100].map((fade) => ({ id: `fade ${fade}`, adjustments: changed({ fade }) }))]) {
      const greys = allAdjusted(allGreys, adjustments);
      for (let i = 1; i < 256; i++) expect(farthest(greys[i]!, greys[i - 1]!), `${id}, grey ${i}`).toBeLessThan(2.6);
      for (const colors of [dark, others, yellows, nearlyGrey]) {
        const from = allAdjusted(colors, adjustments, 64);
        for (const channel of [0, 1, 2]) {
          const to = allAdjusted(colors.map((color) => color.map((value, at) => value + (at === channel ? 1 : 0)) as unknown as Rgb), adjustments, 64);
          for (let i = 0; i < colors.length; i++) expect(colors === dark ? farthest(from[i]!, to[i]!) / 4.3 : apartInLab(from[i]!, to[i]!) / 0.0075, `${id}, ${colors[i]} and one more in ${channel}`).toBeLessThan(1);
        }
      }
    }
  }, 60_000); // It adjusts 8 million pixels, which takes over 5 s on a busy machine.

  it("fits what the screen can't show without a change of hue, as cutting it off would do", () => {
    const tones: Rgb[] = [[240, 200, 178], [250, 214, 190], [255, 200, 160], [120, 200, 255]];
    for (const tone of tones) for (const changes of [{ brightness: 100 }, { brightness: 100, contrast: 60 }, { brightness: 80, saturation: 100 }])
      expect(Math.abs(labOf(adjusted(tone, changes)).hue - labOf(tone).hue), `${tone} ${JSON.stringify(changes)}`).toBeLessThan(2);
    // And what is too colorful loses color.
    for (const tone of [[102, 0, 51], [0, 153, 102], [0, 102, 51]] as const)
      expect(Math.abs(labOf(adjusted(tone, { saturation: 100 })).hue - labOf(tone).hue), `${tone}`).toBeLessThan(2);
  });

  it("keeps black, white and the order of greys, and never makes a step much larger", () => {
    for (const changes of [...extremes, { fade: 100 }, { brightness: 100, contrast: -100 }, { brightness: -100, contrast: -100 }, { brightness: 100, contrast: 100 }, { brightness: -100, contrast: 100, fade: 50 }, ...photoFilters.map((look) => look.adjustments)]) {
      const greys = allAdjusted(allGreys, changes).map((grey) => labOf(grey).lightness);
      for (let i = 1; i < 256; i++) {
        const [from, to] = [labOf([i - 1, i - 1, i - 1]).lightness, labOf([i, i, i]).lightness];
        expect(greys[i]! - greys[i - 1]!, `${JSON.stringify(changes)} at ${i}`).toBeGreaterThan(-0.001);
        if (i > 8) expect((greys[i]! - greys[i - 1]!) / (to - from), `${JSON.stringify(changes)} at ${i}`).toBeLessThan(Object.keys(changes).length === 1 ? 1.8 : 3);
      }
      if (changes.fade) continue;
      expect(adjusted([0, 0, 0], changes)).toEqual([0, 0, 0]);
      // Under a warmer or cooler light white has a tint, and otherwise none.
      if (changes.warmth || changes.tint) expect(labOf(adjusted([255, 255, 255], changes)).lightness).toBeGreaterThan(0.88);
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
    const lightOf = (grey: number, changes: Partial<PhotoAdjustments>) => labOf(adjusted([grey, grey, grey], changes)).lightness - labOf([grey, grey, grey]).lightness;
    expect(lightOf(210, { highlights: -100 })).toBeLessThan(-0.06);
    expect(Math.abs(lightOf(50, { highlights: -100 }))).toBeLessThan(0.02);
    expect(lightOf(50, { shadows: 100 })).toBeGreaterThan(0.06);
    expect(Math.abs(lightOf(230, { shadows: 100 }))).toBeLessThan(0.01);
    const [pink, green] = [100, -100].map((tint) => adjusted([128, 128, 128], { tint })) as [Rgb, Rgb];
    expect(Math.min(pink[0], pink[2])).toBeGreaterThan(pink[1] + 8);
    expect(green[1]).toBeGreaterThan(Math.max(green[0], green[2]) + 8);
    // Black and white with a color for the shade and another for the light. Black and white themselves have none.
    const toned = { saturation: -100, shadowWarmth: -80, highlightWarmth: 80 };
    const [shade, bright] = [adjusted([60, 60, 60], toned), adjusted([200, 200, 200], toned)];
    expect(shade[2]).toBeGreaterThan(shade[0] + 8);
    expect(bright[0]).toBeGreaterThan(bright[2] + 8);
    for (const end of [0, 255]) expect(adjusted([end, end, end], toned).map(Math.round)).toEqual([end, end, end]);
    // Deep blues darken a sky and no skin.
    expect(labOf(adjusted([110, 160, 220], { deepBlues: 100 })).lightness).toBeLessThan(labOf([110, 160, 220]).lightness - 0.06);
    expect(labOf(adjusted(color, { deepBlues: 100, fade: 0.001 })).lightness).toBeCloseTo(before.lightness, 2);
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

  const placed = (changes: Partial<PhotoPlace> = {}): PhotoPlace => ({ middleX: 50, middleY: 40, halfWidth: 50, halfHeight: 40, turn: [1, 0], speckPx: 0.7, ...changes });
  const greyWith = (changes: Partial<PhotoAdjustments>, place: PhotoPlace | undefined, [width, height] = [100, 80], [left, top] = [0, 0], grey = 140) => {
    const pixels = new Uint8ClampedArray(width * height * 4).fill(255).map((value, i) => (i % 4 === 3 ? value : grey));
    adjustPixels(pixels, width, left, top, adjustmentAmounts(changed(changes))!, place);
    return { pixels, at: (x: number, y: number) => pixels[((y - top) * width + x - left) * 4]! };
  };
  const deviation = (values: number[]) => Math.sqrt(values.reduce((sum, value) => sum + (value - values.reduce((all, one) => all + one) / values.length) ** 2, 0) / values.length);

  it("darkens toward the corners of the photo, also of a turned one", () => {
    const { at } = greyWith({ vignette: 100 }, placed());
    expect(Math.abs(at(50, 40) - 140)).toBeLessThanOrEqual(1);
    expect(at(1, 1)).toBeLessThan(60);
    expect(at(1, 40)).toBeGreaterThan(105);
    for (const [x, y] of [[98, 1], [1, 78], [98, 78]] as const) expect(Math.abs(at(x, y) - at(1, 1))).toBeLessThanOrEqual(2);
    // A quarter turn: what was along its width is now down.
    const turned = greyWith({ vignette: 100 }, placed({ middleX: 40, middleY: 50, turn: [0, 1] }), [80, 100]);
    for (const [x, y] of [[3, 5], [30, 70], [96, 20]] as const) expect(Math.abs(turned.at(79 - y, x) - at(x, y))).toBeLessThanOrEqual(1);
    // Slanted: its own corner is dark, and the place where the corner would be without a turn isn't as dark.
    const [cos, sin] = [Math.cos(0.5), Math.sin(0.5)];
    const slanted = greyWith({ vignette: 100 }, placed({ middleX: 70, middleY: 70, turn: [cos, sin] }), [140, 140]);
    const corner = (x: number, y: number) => slanted.at(Math.round(70 + x * cos - y * sin), Math.round(70 + x * sin + y * cos));
    for (const [x, y] of [[-48, -38], [48, -38], [48, 38]] as const) expect(Math.abs(corner(x, y) - corner(-48, 38))).toBeLessThanOrEqual(6);
    expect(corner(-48, -38)).toBeLessThan(65);
    expect(corner(0, -39)).toBeGreaterThan(105);
    expect(greyWith({ vignette: 100, warmth: 1 }, undefined).at(1, 1)).toBeGreaterThan(135);
  });

  it("puts grain on what is neither black nor white, the same in parts and at every size", () => {
    const greys = ({ pixels }: { pixels: Uint8ClampedArray }) => Array.from({ length: pixels.length / 4 }, (_, i) => pixels[i * 4]!);
    const grain = greyWith({ grain: 100 }, placed());
    expect(deviation(greys(grain))).toBeGreaterThan(8);
    expect(Math.abs(greys(grain).reduce((sum, value) => sum + value) / 8000 - 140)).toBeLessThan(2);
    for (let i = 0; i < grain.pixels.length; i += 4) expect(Math.max(...grain.pixels.slice(i, i + 3)) - Math.min(...grain.pixels.slice(i, i + 3))).toBeLessThanOrEqual(1);
    for (const grey of [0, 255]) expect(deviation(greys(greyWith({ grain: 100 }, placed(), undefined, undefined, grey)))).toBeLessThan(0.01);
    const part = greyWith({ grain: 100, vignette: 60 }, placed(), [40, 30], [35, 25]), whole = greyWith({ grain: 100, vignette: 60 }, placed());
    for (let y = 25; y < 55; y++) for (let x = 35; x < 75; x++) expect(part.at(x, y)).toBe(whole.at(x, y));
    // Twice and four times as large, each speck is as much larger. Averaged back, the same picture is there.
    const small = greyWith({ grain: 100 }, placed({ speckPx: 2, halfWidth: 200, halfHeight: 200 }), [60, 40]);
    for (const times of [2, 4]) {
      const large = greyWith({ grain: 100 }, placed({ speckPx: 2 * times, halfWidth: 200 * times, halfHeight: 200 * times }), [60 * times, 40 * times]);
      const apart = Array.from({ length: 2400 }, (_, i) => {
        let sum = 0;
        for (let y = 0; y < times; y++) for (let x = 0; x < times; x++) sum += large.at((i % 60) * times + x, Math.floor(i / 60) * times + y);
        return Math.abs(sum / times ** 2 - small.at(i % 60, Math.floor(i / 60)));
      });
      expect(apart.reduce((sum, value) => sum + value) / 2400).toBeLessThan(2.5);
    }
    // None on a small photo, where it would hide what is in it.
    expect(deviation(greys(greyWith({ grain: 100 }, placed({ halfHeight: 15, speckPx: 1 }))))).toBeLessThan(0.01);
    // Shown small, it evens out instead of getting coarser, and never jumps.
    const strengths = Array.from({ length: 41 }, (_, i) => {
      const [, , part, next] = grainLevels(2 ** (-i / 10));
      return Math.hypot(part, next);
    });
    for (let i = 1; i < strengths.length; i++) expect(strengths[i]! / strengths[i - 1]!).toBeCloseTo(2 ** -0.1, 5);
    expect(deviation(greys(greyWith({ grain: 100 }, placed({ speckPx: 0.25 }))))).toBeLessThan(5);
  });

  it("gives a collage one size of specks, however large its canvas is", () => {
    expect(speckSize({ width: 1080, height: 1920 }) / 1920).toBeCloseTo(speckSize({ width: 6000, height: 4000 }) / 6000, 9);
  });

  it("is fast", () => {
    const pixels = Uint8ClampedArray.from({ length: 250_000 * 4 }, (_, i) => (i * 31) % 256);
    const amounts = adjustmentAmounts(photoFilters.find(({ id }) => id === "nightfall")!.adjustments)!;
    expect(partOfAllowedTime(50, 6, () => adjustPixels(pixels, 500, 0, 0, amounts, placed({ speckPx: 0.8 })))).toBeLessThan(1);
  });
});
