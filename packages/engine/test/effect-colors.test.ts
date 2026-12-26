import { describe, expect, it } from "vitest";
import { addEffect, effectColorCounts, effectOf, noAdjustments, parsePhotoAdjustments, photoEffects, softCopyOf } from "../src/index.ts";
import type { Color, PhotoAdjustments, PhotoEffectKind } from "../src/index.ts";
import { oklabFromSrgb } from "../src/oklab.ts";

const withColors = (effect: PhotoEffectKind, ...effectColors: Color[]): PhotoAdjustments => ({ ...noAdjustments, effect, effectStrength: 100, effectColors });
const tonesOf = (effect: PhotoEffectKind, ...colors: Color[]) => effectOf(withColors(effect, ...colors), undefined, "photo-1")!.tones!;
const colorful = photoEffects.flatMap(({ id }) => (effectColorCounts[id] ? [id] : []));
const lightnessOf = ([red, green, blue]: readonly number[]) => oklabFromSrgb(red!, green!, blue!)[0];
const [BLUE, RED, WHITE, BLACK, GREY]: Color[] = [[0.18, 0.48, 1, 1], [1, 0, 0, 1], [1, 1, 1, 1], [0, 0, 0, 1], [0.5, 0.5, 0.5, 1]];
const steps = [0, 0.25, 0.5, 0.75, 1], all: Color[] = steps.flatMap((red) => steps.flatMap((green) => steps.map((blue): Color => [red, green, blue, 1])));

describe("the colors of an effect", () => {
  it("are only there for effects whose color can be chosen, and once somebody chose", () => {
    expect(colorful.sort()).toEqual(["dots", "glow", "pink-light", "soft-lights", "two-colors", "warm-light"]);
    for (const { id } of photoEffects) expect(effectOf({ ...noAdjustments, effect: id }, undefined, "photo-1")).not.toHaveProperty("tones");
    for (const id of ["rainbow", "leaves", "old-paper", "dust"] as const) expect(effectOf(withColors(id, BLUE!, RED!), undefined, "photo-1")!.tones).toBeUndefined();
  });

  it("are kept as chosen, and left out when they can't be used", () => {
    for (const id of colorful) {
      const chosen = withColors(id, ...[BLUE!, RED!].slice(0, effectColorCounts[id]));
      expect(parsePhotoAdjustments(JSON.parse(JSON.stringify(chosen)))).toEqual(chosen);
    }
    const cyclic: unknown[] = [];
    cyclic.push(cyclic);
    for (const effectColors of [null, "blue", 7, {}, [], [BLUE, RED], [[1, 0]], [[2, 0, 0, 1]], [[-1, 0, 0, 1]], [["1", 0, 0, 1]], [[NaN, 0, 0, 1]], [null], cyclic, { length: 1 }])
      expect(parsePhotoAdjustments({ effect: "pink-light", effectColors })).toEqual({ ...noAdjustments, effect: "pink-light" });
    for (const effect of ["none", "leaves", "fireworks"]) expect(parsePhotoAdjustments({ effect, effectColors: [BLUE] })).not.toHaveProperty("effectColors");
    expect(parsePhotoAdjustments({ effect: "two-colors", effectColors: [BLUE] })).not.toHaveProperty("effectColors");
  });

  it("become tones that the graphics card can take exactly", () => {
    for (const id of colorful) for (const color of all) for (const part of tonesOf(id, color, WHITE!).flat()) {
      expect(part).toBeGreaterThanOrEqual(0);
      expect(part).toBeLessThanOrEqual(1);
      expect(Math.round(part * 255) / 255).toBe(part);
    }
  });

  it("look like light, also dark ones", () => {
    for (const color of [...all, BLACK!, GREY!]) for (const id of ["pink-light", "warm-light"] as const) {
      const [, middle, soft] = tonesOf(id, color);
      expect(lightnessOf(middle), `${color}`).toBeGreaterThan(0.5);
      expect(lightnessOf(soft), `${color}`).toBeGreaterThan(lightnessOf(middle) - 0.01);
    }
  });

  it("make blue light clearly blue", () => {
    const [red, green, blue] = tonesOf("pink-light", BLUE!)[1];
    expect(blue - red).toBeGreaterThan(0.5);
    expect(blue - green).toBeGreaterThan(0.3);
  });

  it("keep dark and light apart, whatever two are chosen, so that no photo is flat", () => {
    for (const dark of all.filter((_, i) => i % 4 === 0)) for (const light of all.filter((_, i) => i % 3 === 0)) {
      const tones = tonesOf("two-colors", dark, light).map(lightnessOf);
      expect(tones[2]! - tones[0]!, `${dark} and ${light}`).toBeGreaterThan(0.45);
      expect(tones[1]).toBeGreaterThan(tones[0]!);
      expect(tones[1]).toBeLessThan(tones[2]!);
    }
  });

  it("change little when the chosen color does, so that dragging is smooth", () => {
    const around = Array.from({ length: 720 }, (_, i): Color => [0, 2, 4].map((k) => Math.min(1, Math.max(0, Math.abs(((i / 120 + k) % 6) - 3) - 1))).concat(1) as unknown as Color);
    for (const id of colorful) around.forEach((color, i) => {
      const [one, other] = [tonesOf(id, color, GREY!), tonesOf(id, around[(i + 1) % around.length]!, GREY!)];
      const step = Math.max(...one.map((tone, k) => Math.hypot(...oklabFromSrgb(...tone).map((part, j) => part - oklabFromSrgb(...other[k]!)[j]!))));
      expect(step, `${id} after ${color}`).toBeLessThan(0.03); // One that is 0.02 away can just be seen side by side.
    });
  });

  it("show in the photo", () => {
    const [width, height] = [90, 60], place = { middleX: 45, middleY: 30, halfWidth: 45, halfHeight: 30, turn: [1, 0] as const, speckPx: 0.3 };
    const around = { soft: softCopyOf({ width: 2, height: 1, pixels: Uint8Array.of(10, 10, 10, 255, 250, 240, 200, 255) }), part: [0, 0, 1, 1] } as const;
    const colorOf = (id: PhotoEffectKind, color: Color) => {
      const pixels = Uint8ClampedArray.from({ length: width * height * 4 }, (_, i) => (i % 4 === 3 ? 255 : 110));
      addEffect(pixels, width, 0, 0, effectOf(withColors(id, color, WHITE!), undefined, "photo-1")!, place, around);
      return [0, 1, 2].map((channel) => pixels.reduce((sum, value, i) => sum + (i % 4 === channel ? value : 0), 0) / (width * height));
    };
    for (const id of colorful) {
      const [blue, red] = [colorOf(id, BLUE!), colorOf(id, RED!)];
      expect(blue[2]! - red[2]!, id).toBeGreaterThan(2);
      expect(red[0]! - blue[0]!, id).toBeGreaterThan(2);
    }
  });
});
