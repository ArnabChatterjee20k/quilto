import { describe, expect, it } from "vitest";
import { collagePresets, lookOf, parseBackground, photoGradient, photoMesh, shuffledLook, shuffledPhotos } from "../src/index.ts";
import type { CollageLook, KeptParts, PhotoColor, Random } from "../src/index.ts";

const colors: PhotoColor[] = [{ color: [0.8, 0.3, 0.2, 1], share: 0.7 }, { color: [0.1, 0.3, 0.6, 1], share: 0.3 }];
const everyKeep: KeptParts[] = [false, true].flatMap((layout) => [false, true].map((background) => ({ layout, background })));

/** Repeatable, and different for every seed. */
function randomFrom(seed: number): Random {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

describe("collagePresets", () => {
  it("have their own id, name and look", () => {
    expect(collagePresets.length).toBeGreaterThanOrEqual(20);
    for (const part of [(i: number) => collagePresets[i]!.id, (i: number) => collagePresets[i]!.name, (i: number) => JSON.stringify(lookOf(collagePresets[i]!, 24, colors))])
      expect(new Set(collagePresets.map((_, i) => part(i))).size).toBe(collagePresets.length);
  });

  it("stay within what the sliders can set, with backgrounds that can be saved", () => {
    for (const preset of collagePresets) {
      for (const count of [0, 1, 24, 1000, 1e9, Infinity]) {
        const { gap, margin, corners, background } = lookOf(preset, count, colors);
        for (const [length, most] of [[gap, 50], [margin, 140], [corners, 80]] as const) {
          expect(Number.isInteger(length) && length >= 0 && length <= most, `${preset.id} with ${count} photos: ${length}`).toBe(true);
        }
        expect(parseBackground(background)).toEqual({ ok: true, background });
      }
    }
  });

  it("tighten with many photos, but never lose a gap or a rounded corner", () => {
    for (const preset of collagePresets) {
      const few = lookOf(preset, 24, colors);
      const many = lookOf(preset, 1000, colors);
      expect(few).toMatchObject({ gap: preset.gap, corners: preset.corners });
      for (const length of ["gap", "corners"] as const) {
        expect(many[length]).toBeLessThanOrEqual(few[length]);
        expect(many[length] > 0).toBe(few[length] > 0);
      }
    }
  });

  it("take colors from the photos where they say so, and do without photos", () => {
    const backgroundOf = (id: string, from: PhotoColor[]) => lookOf(collagePresets.find((preset) => preset.id === id)!, 5, from).background;
    expect(backgroundOf("matched", colors)).toEqual(photoGradient(colors));
    expect(backgroundOf("color-mix", colors)).toEqual(photoMesh(colors));
    expect(backgroundOf("matched", [])).toEqual(photoGradient([]));
  });
});

describe("shuffledPhotos", () => {
  it("keeps every photo, locked ones in place, and always changes the order when it can", () => {
    for (let count = 0; count <= 9; count++) {
      const ids = Array.from({ length: count }, (_, i) => `photo-${i}`);
      for (let seed = 1; seed <= 30; seed++) {
        const locked = ids.filter((_, i) => (seed >> i % 5) & 1);
        const shuffled = shuffledPhotos(ids, [...locked, "gone"], randomFrom(seed));
        expect([...shuffled].sort()).toEqual([...ids].sort());
        for (const id of locked) expect(shuffled.indexOf(id)).toBe(ids.indexOf(id));
        if (count - locked.length > 1) expect(shuffled).not.toEqual(ids);
      }
    }
  });

  it("copes with the smallest and the largest random numbers", () => {
    for (const value of [0, 1 - 2 ** -53]) expect([...shuffledPhotos(["a", "b", "c"], [], () => value)].sort()).toEqual(["a", "b", "c"]);
  });
});

describe("shuffledLook", () => {
  /** Shuffles again and again, starting from each preset. */
  function shuffles(count: number, keep: KeptParts, check: (before: CollageLook, after: CollageLook) => void): void {
    for (const preset of collagePresets) {
      const random = randomFrom(count * 97 + collagePresets.indexOf(preset) + 1);
      for (let i = 0, look = lookOf(preset, count, colors); i < 25; i++) {
        const next = shuffledLook(look, count, colors, keep, random);
        check(look, next);
        look = next;
      }
    }
  }

  it("keeps what it is told to keep", () => {
    for (const keep of everyKeep) {
      for (const count of [1, 3, 24, 1000]) {
        shuffles(count, keep, (before, after) => {
          if (keep.layout) expect([after.layout, after.gap, after.margin]).toEqual([before.layout, before.gap, before.margin]);
          if (keep.background) expect(after.background).toBe(before.background);
        });
      }
    }
  });

  it("shows something new every time, also with one photo, where no layout or order can", () => {
    for (const keep of everyKeep) {
      shuffles(1, keep, (before, after) => {
        const visible = ({ margin, corners, background }: CollageLook) => JSON.stringify([margin, corners, background]);
        expect(visible(after)).not.toBe(visible(before));
      });
    }
  });

  it("changes a mosaic of one to three photos", () => {
    for (const count of [1, 2, 3]) {
      const mosaic: CollageLook = { layout: { kind: "mosaic", seed: 3 }, gap: 14, margin: 56, corners: 0, background: { kind: "solid", color: [1, 1, 1, 1], grain: 0 } };
      for (let seed = 1; seed <= 40; seed++) {
        const { margin, corners, background } = shuffledLook(mosaic, count, colors, { layout: false, background: false }, randomFrom(seed));
        expect({ margin, corners, background }).not.toEqual({ margin: 56, corners: 0, background: mosaic.background });
      }
    }
  });

  it("only puts patterns where little of them shows between the photos", () => {
    shuffles(24, { layout: false, background: false }, (_, { background, gap, margin }) => {
      if (background.kind === "pattern") expect([gap, margin >= 80]).toEqual([0, true]);
    });
  });

  it("doesn't round the corners of photos that touch when it keeps the layout", () => {
    const touching: CollageLook = { ...lookOf(collagePresets[0]!, 24, colors), gap: 0 };
    for (let seed = 1; seed <= 40; seed++) expect(shuffledLook(touching, 24, colors, { layout: true, background: false }, randomFrom(seed)).corners).toBe(0);
  });

  it("copes with a background of the person's own and with the smallest and largest random numbers", () => {
    const own: CollageLook = { ...lookOf(collagePresets[0]!, 5, colors), background: { kind: "photo", photoId: "photo-1", blur: 0.4, color: [0, 0, 0, 1], grain: 0 } };
    for (const keep of everyKeep) {
      for (const value of [0, 1 - 2 ** -53]) {
        const look = shuffledLook(own, 5, [], keep, () => value);
        expect(look.background).toBeDefined();
        if (keep.background) expect(look.background).toBe(own.background);
      }
    }
  });
});
