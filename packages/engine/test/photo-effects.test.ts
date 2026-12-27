import { describe, expect, it } from "vitest";
import { addEffect, changePhoto, effectOf, noAdjustments, parsePhotoAdjustments, photoEffects, SOFT_SIDE, softCopyOf } from "../src/index.ts";
import type { PhotoAdjustments, PhotoEffect, PhotoEffectKind, PhotoPlace } from "../src/index.ts";
import { partOfAllowedTime } from "./timing.ts";

const withEffect = (effect: PhotoEffectKind | "none", effectStrength = 70): PhotoAdjustments => ({ ...noAdjustments, effect, effectStrength });
const [width, height] = [180, 120];
const place: PhotoPlace = { middleX: 90, middleY: 60, halfWidth: 90, halfHeight: 60, turn: [1, 0], speckPx: 0.3 };
const even = (color: readonly number[] = [120, 110, 100], w = width, h = height) => Uint8ClampedArray.from({ length: w * h * 4 }, (_, i) => (i % 4 === 3 ? 255 : color[i % 4]!));
const around = { soft: softCopyOf({ width: 4, height: 1, pixels: Uint8Array.of(10, 10, 10, 255, 10, 10, 10, 255, 250, 240, 200, 255, 250, 240, 200, 255) }), part: [0, 0, 1, 1] } as const;
function drawn(kind: PhotoEffectKind, changes: Partial<PhotoEffect> = {}, where = place, color?: readonly number[]): Uint8ClampedArray {
  const pixels = even(color);
  addEffect(pixels, width, 0, 0, { kind, strength: 0.7, seed: 5, ...changes }, where, around);
  return pixels;
}
const apart = (one: ArrayLike<number>, other: ArrayLike<number>) => Array.from(one).reduce((most, value, i) => Math.max(most, Math.abs(value - other[i]!)), 0);

describe("effects of photos", () => {
  it("are kept with the colors, and one from a newer Quilto shows nothing", () => {
    expect(parsePhotoAdjustments(JSON.parse(JSON.stringify(withEffect("leaves", 40))))).toEqual(withEffect("leaves", 40));
    expect(parsePhotoAdjustments({ effect: "fireworks", effectStrength: 900 })).toEqual(withEffect("none", 100));
    expect(parsePhotoAdjustments({ effect: 3, warmth: 10 })).toEqual({ ...noAdjustments, warmth: 10 });
  });

  it("are the photo's own or those of the collage, and cost nothing without one", () => {
    expect(effectOf(withEffect("dust"), undefined, "photo-1")).toMatchObject({ kind: "dust", strength: 0.7 });
    expect(effectOf(withEffect("dust"), withEffect("glow", 30), "photo-1")).toMatchObject({ kind: "glow", strength: 0.3 });
    for (const own of [noAdjustments, withEffect("glow", 0)]) expect(effectOf(withEffect("dust"), own, "photo-1")).toBeUndefined();
    expect(effectOf(undefined, undefined, "photo-1")).toBeUndefined();
  });

  it("fall differently on each photo, and always in the same way on one", () => {
    const seeds = Array.from({ length: 50 }, (_, i) => effectOf(withEffect("leaves"), undefined, `photo-${i}`)!.seed);
    expect(new Set(seeds).size).toBeGreaterThan(45);
    expect(seeds.every((seed) => Number.isInteger(seed) && seed >= 0 && seed < 4096)).toBe(true);
    // Fixed, or a kept collage would look different in the next version.
    expect(seeds.slice(0, 3)).toMatchInlineSnapshot(`
      [
        2311,
        4009,
        2509,
      ]
    `);
    for (const kind of ["warm-light", "pink-light", "leaves", "dust", "old-paper", "rainbow", "soft-lights"] as const) {
      expect(Math.max(...[6, 7, 8].map((seed) => apart(drawn(kind), drawn(kind, { seed })))), kind).toBeGreaterThan(12);
      expect(drawn(kind)).toEqual(drawn(kind));
    }
  });

  it("change a photo so that it shows, less with less strength", () => {
    for (const { id } of photoEffects) {
      const [little, much] = [drawn(id, { strength: 0.1 }), drawn(id, { strength: 1 })];
      expect(apart(much, even()), id).toBeGreaterThan(20);
      expect(apart(little, even()), id).toBeLessThan(apart(much, even()) * 0.25 + 1);
    }
  });

  it("are the same when a picture is done in parts", () => {
    const turned = { ...place, turn: [Math.cos(0.4), Math.sin(0.4)] as const, middleX: 71.3, speckPx: 0.8 };
    for (const { id: kind } of photoEffects) for (const where of [place, turned]) {
      const whole = drawn(kind, {}, where), effect = { kind, strength: 0.7, seed: 5 };
      for (const [left, top, partWidth, rows] of [[0, 0, width, 7], [0, 7, width, 40], [53, 47, 60, 33]] as const) {
        const part = even(undefined, partWidth, rows);
        addEffect(part, partWidth, left, top, effect, where, around);
        for (let row = 0; row < rows; row++) {
          const from = ((top + row) * width + left) * 4;
          expect(apart(part.subarray(row * partWidth * 4, (row + 1) * partWidth * 4), whole.subarray(from, from + partWidth * 4)), `${kind} from ${left},${top}`).toBe(0);
        }
      }
    }
  });

  it("look the same at another size of the same collage", () => {
    const [largeWidth, largeHeight] = [width * 3, height * 3];
    for (const { id: kind } of photoEffects) {
      const large = even(undefined, largeWidth, largeHeight);
      addEffect(large, largeWidth, 0, 0, { kind, strength: 0.7, seed: 5 }, { ...place, middleX: 270, middleY: 180, halfWidth: 270, halfHeight: 180, speckPx: 0.9 }, around);
      const small = drawn(kind);
      let sum = 0;
      // Blocks of 10 pixels, because fine lines are thinner on a large picture.
      for (let y = 0; y < height; y += 10) for (let x = 0; x < width; x += 10) for (let c = 0; c < 3; c++) {
        const mean = (pixels: Uint8ClampedArray, side: number, w: number, times: number) => {
          let total = 0;
          for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) total += pixels[((y * times + j) * w + x * times + i) * 4 + c]!;
          return total / side ** 2;
        };
        sum += Math.abs(mean(small, 10, width, 1) - mean(large, 30, largeWidth, 3));
      }
      expect(sum / (12 * 18 * 3), kind).toBeLessThan(1.5);
    }
  });

  it("leave less dust on a photo that is small in the collage", () => {
    const dusty = (speckPx: number) => {
      const plain = [120, 110, 100].map((value, c) => value * (1 - 0.7 * (1 - [0.88, 0.87, 0.855][c]!)) + 0.7 * 255 * [0.075, 0.07, 0.065][c]!);
      let count = 0;
      for (let seed = 0; seed < 30; seed++) drawn("dust", { seed }, { ...place, speckPx }).forEach((value, i) => i % 4 === 0 && value > plain[0]! + 25 && count++);
      return count;
    };
    expect(dusty(1.2)).toBeLessThan(dusty(0.1) * 0.35);
    expect(dusty(1.2)).toBeGreaterThan(0);
  });

  it("keep dark skin as easy to tell apart as light skin", () => {
    const lightness = (color: ArrayLike<number>) => 0.299 * color[0]! + 0.587 * color[1]! + 0.114 * color[2]!;
    const middle = (kind: PhotoEffectKind, color: readonly number[]) => {
      let sum = 0;
      for (let seed = 0; seed < 6; seed++) {
        const pixels = drawn(kind, { seed }, place, color);
        for (let y = 48; y < 72; y++) for (let x = 78; x < 102; x++) sum += lightness(pixels.subarray((y * width + x) * 4)) / (24 * 24 * 6);
      }
      return sum;
    };
    for (const { id } of photoEffects) for (const [shade, lit] of [[[62, 38, 28], [112, 74, 56]], [[176, 128, 104], [232, 190, 166]]] as const) {
      const kept = (middle(id, lit) - middle(id, shade)) / (lightness(lit) - lightness(shade));
      expect(kept, `${id}, ${shade}`).toBeGreaterThan(0.55);
    }
  });

  it("glow only around what is bright, and keep clear pixels clear", () => {
    const pixels = drawn("glow");
    const at = (x: number) => pixels[(60 * width + x) * 4]!;
    expect(at(150)).toBeGreaterThan(at(20) + 50);
    const clear = new Uint8ClampedArray(16);
    addEffect(clear, 4, 0, 0, { kind: "old-paper", strength: 1, seed: 1 }, place);
    expect([...clear]).toEqual(Array(16).fill(0));
  });

  it("blur a photo to few colors", () => {
    const soft = softCopyOf({ width: 48, height: 36, pixels: even([200, 100, 50], 48, 36) });
    expect(soft).toHaveLength(SOFT_SIDE ** 2 * 4);
    expect(apart(soft, even([200, 100, 50], SOFT_SIDE, SOFT_SIDE))).toBeLessThanOrEqual(1);
  });

  it("come after the colors, but a glow before them", () => {
    const amounts = [0, 0, 0, -1, ...Array(12).fill(0)] as never;
    const isGrey = (kind: PhotoEffectKind) => {
      const pixels = even();
      changePhoto(pixels, width, 0, 0, { amounts, effect: { kind, strength: 1, seed: 5 }, around }, place);
      return pixels.every((value, i) => i % 4 === 3 || Math.abs(value - pixels[i - (i % 4)]!) < 3);
    };
    expect(isGrey("glow")).toBe(true);
    expect(isGrey("warm-light")).toBe(false);
  });

  it("are fast", () => {
    const pixels = even([90, 120, 150], 500, 500), large = { ...place, middleX: 250, middleY: 250, halfWidth: 2000, halfHeight: 1500, speckPx: 3 };
    for (const { id: kind } of photoEffects) expect(partOfAllowedTime(40, 6, () => addEffect(pixels, 500, 0, 0, { kind, strength: 0.7, seed: 5 }, large, around)), kind).toBeLessThan(1);
  });
});
