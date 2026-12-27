import { isDeepStrictEqual } from "node:util";
import { describe, expect, it } from "vitest";
import { collagePresets, cornerRadiusOf, outlineOf, gradientPresets, lookOf, meshPresets, parseBackground, parsePhotoStyle, photoArea, photoGradient, photoMesh, placeLayout, placePhotos, presetGroups, presetsIn, presetsInAll, presetsInOrder, shuffledLook, shuffledPhotos, spacesOf } from "../src/index.ts";
import { comingYear, planks } from "../src/collage-presets.ts";
import type { CollageLook, KeptParts, Photo, PhotoColor, PhotosToSuit, Random } from "../src/index.ts";
import { randomFrom } from "./random.ts";

const colors: PhotoColor[] = [{ color: [0.8, 0.3, 0.2, 1], share: 0.7 }, { color: [0.1, 0.3, 0.6, 1], share: 0.3 }];
const photos = (count: number, from = colors): PhotosToSuit => ({ ids: Array.from({ length: count }, (_, i) => `photo-${i}`), colors: from });
const everyKeep: KeptParts[] = [false, true].flatMap((layout) => [false, true].map((background) => ({ layout, background })));

describe("collagePresets", () => {
  it("have their own id, name and look", () => {
    expect(collagePresets.length).toBeGreaterThanOrEqual(12);
    for (const part of [(i: number) => collagePresets[i]!.id, (i: number) => collagePresets[i]!.name, (i: number) => JSON.stringify(lookOf(collagePresets[i]!, photos(24)))])
      expect(new Set(collagePresets.map((_, i) => part(i))).size).toBe(collagePresets.length);
  });

  it("are each shown once, and differ from the ones beside them in layout and background, also when only a group shows", () => {
    const dropped = ["photo-pile"]; // Only for kept collages.
    expect(presetsInOrder.map((preset) => preset?.id).sort()).toEqual(collagePresets.map(({ id }) => id).filter((id) => !dropped.includes(id)).sort());
    expect(presetsInOrder[0]!.id).toBe("gallery"); // The look a collage starts with.
    const alike: string[] = [];
    for (const shown of [presetsInOrder, presetsInAll, ...presetGroups.map(presetsIn)]) shown.reduce((before, preset) => {
      // Those on a surface all lie as prints, and differ in what they lie on.
      if (before.layout.kind === preset.layout.kind && !(before.group === "On a surface" && preset.group === "On a surface")) alike.push(`${before.name} and ${preset.name} have one layout`);
      const [one, other] = [before.background, preset.background];
      if (typeof one === "string" || typeof other === "string" ? one === other : JSON.stringify(one) === JSON.stringify(other)
        || (one.kind === "solid" && other.kind === "solid" && one.color.every((channel, i) => Math.abs(channel - other.color[i]!) < 0.08))) alike.push(`${before.name} and ${preset.name} have one background`);
      return preset;
    });
    expect(alike).toEqual([]);
    // Most people see only these.
    const first = presetsInAll.slice(0, 12);
    expect(new Set(first.map(({ layout }) => layout.kind)).size).toBeGreaterThanOrEqual(7);
    for (const group of presetGroups) expect(first.some((preset) => preset.group === group), group).toBe(true);
  });

  it("are all under All, except those that have a better one of their kind there", () => {
    const left = presetsInOrder.filter((preset) => !presetsInAll.includes(preset)).map(({ id }) => id);
    expect(left).toEqual([
      "pastel-name", "wrapping-paper", "dark-walnut", "quiet", "starry-night", "blue-denim", "cutting-mat", "bed-linen", "gold-initials",
      "checkerboard", "terrazzo-floor", "in-the-grass", "sherbet", "bare-concrete", "backdrop", "picnic", "deckchair", "matinee",
    ]);
    for (const id of left) expect(presetGroups.some((group) => presetsIn(group).some((preset) => preset.id === id)), id).toBe(true);
    expect(presetsInAll).toEqual(presetsInOrder.filter((preset) => presetsInAll.includes(preset)));
  });

  it("show the occasions that people need most often first, and all of each group", () => {
    const occasions = presetsIn("Occasions").map(({ id }) => id);
    const places = ["birthday", "love", "wedding", "baby", "graduation", "diwali", "new-year"].map((id) => occasions.indexOf(id));
    expect(places[0]).toBe(0);
    expect(places).toEqual(places.toSorted((one, other) => one - other));
    expect(new Set(occasions.slice(0, places[3]! + 1))).toEqual(new Set(["birthday", "sweetheart", "love", "love-notes", "wedding", "anniversary", "our-day", "baby"]));
    expect(presetGroups.flatMap((group) => presetsIn(group)).map(({ id }) => id).sort()).toEqual(presetsInOrder.map(({ id }) => id).sort());
  });

  it("start with the nineteen that were there first, and have at least four in each group", () => {
    expect(collagePresets.slice(0, 19).map(({ id }) => id)).toEqual(["gallery", "snapshots", "classic", "daydream", "spotlight", "blush", "edge-to-edge", "prints", "centerpiece", "sunshine", "aurora", "photo-pile", "beehive", "pebbles", "exhibition", "backdrop", "darkroom", "picnic", "deckchair"]);
    for (const group of presetGroups) expect(collagePresets.filter((preset) => preset.group === group).length, group).toBeGreaterThanOrEqual(4);
  });

  it("stay within what the sliders can set, with backgrounds that can be saved", () => {
    for (const preset of collagePresets) {
      for (const count of [0, 1, 24, 1000, 100_000]) {
        const { gap, margin, corners, background, photoStyle } = lookOf(preset, photos(count));
        for (const [length, most] of [[gap, 50], [margin, 140], [corners, 80]] as const) {
          expect(Number.isInteger(length) && length >= 0 && length <= most, `${preset.id} with ${count} photos: ${length}`).toBe(true);
        }
        expect(parseBackground(background)).toEqual({ ok: true, background });
        expect(parsePhotoStyle(photoStyle)).toEqual({ ok: true, photoStyle });
      }
    }
  });

  it("tighten with many photos, but never lose a gap", () => {
    for (const preset of collagePresets) {
      const few = lookOf(preset, photos(24));
      const many = lookOf(preset, photos(1000));
      expect(few).toMatchObject({ gap: preset.gap, corners: preset.corners });
      expect(few.margin).toBe(preset.margin);
      expect(many.gap === 0).toBe(few.gap <= 3); // A gap like a line is none between small photos.
      expect(many.gap).toBeLessThanOrEqual(Math.max(1, Math.round(few.gap * Math.sqrt(24 / 1000))));
      expect(many.margin).toBeLessThanOrEqual(few.margin);
      expect(many.margin === 0).toBe(few.margin === 0);
    }
  });

  it("leave about a quarter of the canvas empty at most with 40 photos or more, also on a wide one", () => {
    const shapes = [[4, 3], [3, 2], [3, 4], [2, 3], [4, 3], [16, 9], [9, 16], [1, 1]] as const;
    /** Rows of hexagons and circles can't always fill the shape, less so with one middle, and circles leave hollows between them. */
    const allowed: Partial<Record<CollageLook["layout"]["kind"], number>> = { honeycomb: 0.14, circles: 0.28 };
    for (const [canvas, most] of [[{ width: 3000, height: 2000 }, 0.275], [{ width: 3000, height: 1500 }, 0.34], [{ width: 1080, height: 1920 }, 0.25]] as const)
      for (const count of [40, 100, 200, 1000])
        for (const preset of collagePresets.filter(({ layout }) => layout.kind !== "scatter" && layout.kind !== "shape")) { // Scattered photos overlap and always cover the inside. A shape is meant to leave some empty.
          const { layout, gap, margin, corners } = lookOf(preset, photos(count));
          const pixels = (length: number) => (length * canvas.width) / 1000;
          const collage = { canvas, layout, gap: pixels(gap), margin: pixels(margin), cornerRadius: pixels(corners * Math.sqrt(24 / count)), background: [0, 0, 0, 1] as const };
          const mixed = Array.from({ length: count }, (_, i) => ({ id: `${i}`, width: shapes[(i * 5 + (i >> 3)) % 8]![0], height: shapes[(i * 5 + (i >> 3)) % 8]![1] }));
          const { placements } = placeLayout(mixed, collage);
          let covered = 0;
          for (let i = 0; i < placements.length; i += 4) {
            const [width, height] = [placements[i + 2]!, placements[i + 3]!];
            covered += outlineOf(collage) === "hexagon" ? width * height * 0.75 : width * height - (4 - Math.PI) * Math.min(cornerRadiusOf(collage), width / 2, height / 2) ** 2;
          }
          expect(1 - covered / (canvas.width * canvas.height), `${preset.name}, ${count} photos, ${canvas.width}x${canvas.height}`).toBeLessThan(most + (allowed[layout.kind] ?? 0));
        }
  });

  it("Big number shows one digit with few photos, and two with many or none", () => {
    const exampleWith = (count: number, isWide = false) => (lookOf(collagePresets.find(({ id }) => id === "big-number")!, { ...photos(count), isWide }).layout as { example?: string }).example;
    expect([0, 1, 23, 24, 200].map((count) => exampleWith(count))).toEqual([undefined, "7", "7", undefined, undefined]);
    expect([0, 1, 7, 8, 23, 24, 200].map((count) => exampleWith(count, true))).toEqual([undefined, "7", "7", "77", "77", undefined, undefined]);
  });

  it("have their spaces for all photos, also while only some are read", () => {
    expect(lookOf(collagePresets[0]!, { ...photos(3), count: 200 })).toEqual(lookOf(collagePresets[0]!, photos(200)));
  });

  it("get tighter step by step from 24 photos on", () => {
    for (const preset of collagePresets) {
      const margins = Array.from({ length: 60 }, (_, count) => spacesOf(preset, count).margin);
      expect(margins.slice(0, 25)).toEqual(Array(25).fill(preset.margin));
      margins.forEach((margin, count) => count > 0 && expect(margins[count - 1]! - margin, `${preset.name} with ${count} photos`).toBeGreaterThanOrEqual(0));
      expect(Math.max(...margins.map((margin, count) => (margins[count - 1] ?? margin) - margin))).toBeLessThan(9);
    }
  });

  it("take their background from the photos where they say so, and do without photos", () => {
    const backgroundOf = (id: string, count: number, from: PhotoColor[]) => lookOf(collagePresets.find((preset) => preset.id === id)!, photos(count, from)).background;
    expect(backgroundOf("centerpiece", 5, colors)).toEqual(photoMesh(colors));
    expect(backgroundOf("daydream", 5, colors)).toMatchObject({ kind: "photo", photoId: "photo-0" });
    expect(backgroundOf("daydream", 0, [])).toEqual(photoGradient([]));
  });

  it("differ from each other in at least two things that show, next to the colors, or lie on another surface", () => {
    const step = (value: number, limits: number[]) => limits.filter((limit) => value > limit).length;
    const traits = ({ layout, gap, margin, corners, photoStyle, background }: CollageLook) =>
      [(photoStyle.frame?.kind === "border" && photoStyle.frame.edge ? "wide edge" : photoStyle.frame?.kind) ?? (photoStyle.shadow ? "shadow" : "bare"), Boolean(photoStyle.frame && photoStyle.shadow), layout.kind === "shape" ? layout.form : layout.kind === "grid" && layout.strips ? "strips" : layout.kind, step(gap, [0, 4, 9, 20]), step(margin, [0, 45, 70, 105]), step(corners, [0, 10, 35]), background.kind === "linear-gradient" || background.kind === "mesh" ? "soft colors" : background.kind === "surface" ? background.surface : background.kind];
    const looks = collagePresets.map((preset) => ({ name: preset.name, traits: traits(lookOf(preset, photos(12))), group: preset.group }));
    looks.forEach((one, i) => looks.slice(i + 1).forEach((other) => {
      const differing = one.traits.filter((trait, k) => trait !== other.traits[k]).length;
      expect(differing, `${one.name} and ${other.name}`).toBeGreaterThanOrEqual(one.group === "On a surface" && other.group === one.group ? 1 : 2);
    }));
  });

  it("have a large photo that is clearly larger also with four photos", () => {
    // The earlier ones stay as they are, because people know them.
    const newer = collagePresets.slice(collagePresets.findIndex(({ id }) => id === "birthday"));
    for (const [width, height] of [[3, 4], [4, 3]] as const) {
      const four: Photo[] = Array.from({ length: 4 }, (_, i) => ({ id: `photo-${i}`, width, height }));
      const arranged = newer.map((preset) => {
        const { layout, gap, margin } = lookOf(preset, photos(4));
        const placements = placePhotos(four, { canvas: { width: 2400, height: 1600 }, layout, gap: gap * 2.4, margin: margin * 2.4, cornerRadius: 0, background: [0, 0, 0, 1] });
        const areas = four.map((_, i) => placements[i * 4 + 2]! * placements[i * 4 + 3]!);
        return { name: preset.name, layout, parts: areas.map((area) => area / areas.reduce((sum, each) => sum + each)) };
      });
      for (const { name, layout, parts } of arranged) if (layout.kind === "feature") expect(parts[0]! / Math.max(...parts.slice(1)), name).toBeGreaterThan(1.6);
    }
  });

  it("show most of the height of the few upright photos among wide ones, except where all have one shape or fill one together", () => {
    const canvas = { width: 2400, height: 1600 };
    const shapes = [[4, 3], [3, 2], [4, 3], [2, 3]] as const;
    /** Of the upright photos, on average. */
    const heightShown = (count: number, { layout, gap, margin }: Pick<CollageLook, "layout" | "gap" | "margin">) => {
      const mixed: Photo[] = Array.from({ length: count }, (_, i) => ({ id: `photo-${i}`, width: shapes[i % 4]![0], height: shapes[i % 4]![1] }));
      const placements = placePhotos(mixed, { canvas, layout, gap: gap * 2.4, margin: margin * 2.4, cornerRadius: 0, background: [0, 0, 0, 1] });
      const shown = mixed.flatMap(({ width, height }, i) => (width < height ? [Math.min(1, (width / height) * (placements[i * 4 + 3]! / placements[i * 4 + 2]!))] : []));
      return shown.reduce((sum, part) => sum + part) / shown.length;
    };
    for (const count of [12, 24]) {
      for (const preset of collagePresets.filter(({ layout: { kind } }) => kind !== "grid" && kind !== "circles" && kind !== "shape")) expect(heightShown(count, lookOf(preset, photos(count))), `${preset.name}, ${count} photos`).toBeGreaterThan(0.75);
      expect(heightShown(count, { layout: { kind: "grid", columns: "auto" }, gap: 14, margin: 56 })).toBeLessThan(0.7);
    }
  });

  it("never cover much of the upper part of a photo, where faces are", () => {
    const shapes = [[4, 3], [2, 3], [3, 2], [3, 4], [1, 1]] as const;
    for (const canvas of [{ width: 2400, height: 1600 }, { width: 1500, height: 1500 }, { width: 1080, height: 1920 }]) {
      for (const count of [3, 12, 40]) {
        const some: Photo[] = Array.from({ length: count }, (_, i) => ({ id: `photo-${i}`, width: shapes[i % 5]![0], height: shapes[i % 5]![1] }));
        for (const { id, layout, gap, margin, photoStyle: { frame } } of collagePresets) {
          const px = canvas.width / 1000;
          const { placements, angles } = placeLayout(some, { canvas, layout, gap: gap * px, margin: margin * px, cornerRadius: 0, background: [0, 0, 0, 1] });
          const tiles = some.map((_, i) => [...placements.subarray(i * 4, i * 4 + 4), (angles[i]! * Math.PI) / 180] as [number, number, number, number, number]);
          some.forEach((_, i) => {
            const [x, y, width, height, angle] = tiles[i]!;
            const area = photoArea(width, height, 0, frame && { ...frame, width: frame.width * px }, "rectangle");
            let covered = 0;
            for (let step = 0; step < 100; step++) {
              // The middle of the width, from a tenth to a half of the height.
              const [left, top] = [area.x + area.width * (0.25 + (step % 10) / 18) - width / 2, area.y + area.height * (0.1 + Math.floor(step / 10) / 22.5) - height / 2];
              const at = { x: x + width / 2 + left * Math.cos(angle) - top * Math.sin(angle), y: y + height / 2 + left * Math.sin(angle) + top * Math.cos(angle) };
              covered += +some.some((_, other) => {
                if (other <= i) return false;
                const [ox, oy, ow, oh, turn] = tiles[other]!;
                const [dx, dy] = [at.x - ox - ow / 2, at.y - oy - oh / 2];
                return Math.abs(dx * Math.cos(turn) + dy * Math.sin(turn)) < ow / 2 && Math.abs(dy * Math.cos(turn) - dx * Math.sin(turn)) < oh / 2;
              });
            }
            expect(covered, `${id}, photo ${i} of ${count} on ${canvas.width} x ${canvas.height}`).toBeLessThanOrEqual(5);
          });
        }
      }
    }
  });
});

describe("the preset Classic", () => {
  it("puts nine photos of any shape on a square canvas in equal squares, and is one of the first three", () => {
    const { layout, gap, margin } = collagePresets.slice(0, 3).find(({ id }) => id === "classic")!;
    const nine: Photo[] = Array.from({ length: 9 }, (_, i) => ({ id: `photo-${i}`, width: 200 + (i % 3) * 150, height: 300 }));
    const placements = placePhotos(nine, { canvas: { width: 1000, height: 1000 }, layout, gap, margin, cornerRadius: 0, background: [1, 1, 1, 1] });
    const sides = [...placements].filter((_, i) => i % 4 > 1);
    for (const side of sides) expect(side).toBeCloseTo((1000 - 2 * gap) / 3, 2);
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
      for (let i = 0, look = lookOf(preset, photos(count)); i < 25; i++) {
        const next = shuffledLook(look, photos(count), keep, random);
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
        const visible = ({ margin, corners, photoStyle, background }: CollageLook) => JSON.stringify([margin, corners, photoStyle, background]);
        expect(visible(after)).not.toBe(visible(before));
      });
    }
  });

  it("gives one to three photos another margin, other corners or another style, because they are in the same places in every layout", () => {
    for (const count of [1, 2, 3]) {
      for (const preset of collagePresets) {
        for (let seed = 1; seed <= 40; seed++) {
          const before: CollageLook = { ...lookOf(preset, photos(count)), layout: { kind: "grid", columns: 2 } };
          const { margin, corners, photoStyle } = shuffledLook(before, photos(count), { layout: false, background: false }, randomFrom(seed));
          expect([margin, corners, photoStyle]).not.toEqual([before.margin, before.corners, before.photoStyle]);
        }
      }
    }
  });

  it("takes another background, and never one that is brighter than the photos", () => {
    const plain = ({ background }: CollageLook) => JSON.stringify({ ...background, grain: 0 });
    const tooBright = [...gradientPresets, ...meshPresets].filter(({ id }) => id === "electric" || id === "limeade").map(({ background }) => JSON.stringify({ ...background, grain: 0 }));
    expect(tooBright).toHaveLength(2);
    const own = collagePresets.filter(({ suits }) => suits.length === 0).map((preset) => plain(lookOf(preset, photos(24))));
    for (const keepLayout of [false, true]) {
      shuffles(24, { layout: keepLayout, background: false }, (before, after) => {
        expect(tooBright).not.toContain(plain(after));
        if (!own.includes(plain(after))) expect(plain(after)).not.toBe(plain(before));
      });
    }
  });

  it("reaches every kind of layout that a preset has, except a shape, which says something", () => {
    const seen = new Set<string>();
    shuffles(24, { layout: false, background: false }, (_, { layout }) => seen.add(layout.kind));
    for (const { layout } of collagePresets) if (layout.kind !== "shape") expect(seen).toContain(layout.kind);
    expect(seen).not.toContain("shape");
    expect(seen).toContain("grid");
  });

  it("takes the large photo in the corner and in the middle for two looks", () => {
    const spotlight = collagePresets.find(({ id }) => id === "spotlight")!;
    const from = lookOf(spotlight, photos(24));
    const places = new Set<string>();
    for (let seed = 1; seed <= 3000; seed++) {
      const { layout, margin, photoStyle } = shuffledLook(from, photos(24), { layout: false, background: false }, randomFrom(seed * 7919));
      if (layout.kind === "feature" && margin === from.margin && photoStyle === from.photoStyle) places.add(layout.at);
    }
    expect([...places]).toEqual(["center"]); // The corner would be what is there already.
  });

  it("changes a mosaic of one to three photos", () => {
    for (const count of [1, 2, 3]) {
      const mosaic: CollageLook = { layout: { kind: "mosaic", seed: 3 }, gap: 14, margin: 56, corners: 0, spacesFrom: null, cornersFrom: null, photoStyle: {}, background: { kind: "solid", color: [1, 1, 1, 1], grain: 0 } };
      for (let seed = 1; seed <= 40; seed++) {
        const { margin, corners, photoStyle, background } = shuffledLook(mosaic, photos(count), { layout: false, background: false }, randomFrom(seed));
        expect({ margin, corners, photoStyle, background }).not.toEqual({ margin: 56, corners: 0, photoStyle: {}, background: mosaic.background });
      }
    }
  });

  it("only puts patterns where little of them shows between the photos", () => {
    shuffles(24, { layout: false, background: false }, (_, { background, gap, margin }) => {
      if (background.kind === "pattern" && background !== planks) expect([gap <= 3, margin >= 80]).toEqual([true, true]);
    });
  });

  it("keeps such a pattern only with looks that suit it", () => {
    const picnic = collagePresets.find(({ id }) => id === "picnic")!;
    for (let seed = 1; seed <= 100; seed++) {
      const { gap, margin } = shuffledLook(lookOf(picnic, photos(24)), photos(24), { layout: false, background: true }, randomFrom(seed));
      expect([gap <= 3, margin >= 80]).toEqual([true, true]);
    }
  });

  it("arranges a mosaic differently every time", () => {
    const seeds: number[] = [];
    shuffles(24, { layout: false, background: false }, (_, { layout }) => {
      if (layout.kind === "mosaic") seeds.push(layout.seed);
    });
    expect(new Set(seeds).size).toBeGreaterThan(seeds.length * 0.9);
  });

  it("also chooses Honeycomb and Circles, now and then", () => {
    const kinds = new Map<string, number>();
    shuffles(24, { layout: false, background: false }, (_, { layout }) => kinds.set(layout.kind, (kinds.get(layout.kind) ?? 0) + 1));
    const all = [...kinds.values()].reduce((sum, count) => sum + count);
    for (const kind of ["honeycomb", "circles"]) {
      expect(kinds.get(kind)! / all, kind).toBeGreaterThan(0.02);
      expect(kinds.get(kind)! / all, kind).toBeLessThan(0.12);
    }
  });

  it("doesn't round the corners of photos that touch when it keeps the layout", () => {
    const touching: CollageLook = { ...lookOf(collagePresets[0]!, photos(24)), gap: 0 };
    for (let seed = 1; seed <= 40; seed++) expect(shuffledLook(touching, photos(24), { layout: true, background: false }, randomFrom(seed)).corners).toBe(0);
  });

  it("never brings only a wider edge that nothing but a shape shows", () => {
    const byId = (id: string) => lookOf(collagePresets.find((preset) => preset.id === id)!, photos(1));
    const [spotlight, brightStar] = [byId("spotlight"), byId("bright-star")];
    const withoutEdge = ({ corners, photoStyle }: CollageLook) => ({ corners, ...photoStyle, frame: { ...photoStyle.frame, edge: undefined } });
    expect(withoutEdge(brightStar)).toEqual(withoutEdge(spotlight));
    const alike = (current: CollageLook) => Array.from({ length: 300 }, (_, i) => shuffledLook(current, photos(1), { layout: true, background: true }, () => i / 300))
      .filter((next) => isDeepStrictEqual(withoutEdge(next), withoutEdge(current)));
    expect(alike(spotlight)).toEqual([]);
    expect(alike({ ...brightStar, layout: spotlight.layout })).toEqual([]);
    expect(alike({ ...spotlight, layout: brightStar.layout })).not.toEqual([]); // There it shows.
  });

  it("never goes from tape to a print in circles, which have no room for tape", () => {
    const tape: CollageLook = { ...lookOf(collagePresets[0]!, photos(1)), layout: { kind: "circles" }, photoStyle: { frame: { kind: "tape", width: 11, color: [1, 0, 0, 1] }, shadow: { strength: 0.35, softness: 14, distance: 4 } } };
    const framesFrom = (look: CollageLook) => Array.from({ length: 300 }, (_, i) => shuffledLook(look, photos(1), { layout: true, background: true }, () => i / 300).photoStyle.frame);
    const isTheSamePaper = (frame: CollageLook["photoStyle"]["frame"]) => (frame?.kind === "print" || frame?.kind === "tape") && frame.width === 11;
    expect(framesFrom(tape).filter(isTheSamePaper)).toEqual([]);
    expect(framesFrom({ ...tape, layout: { kind: "justified", rows: "auto" } }).some(isTheSamePaper)).toBe(true);
  });

  it("copes with a background of the person's own and with the smallest and largest random numbers", () => {
    const own: CollageLook = { ...lookOf(collagePresets[0]!, photos(5)), background: { kind: "photo", photoId: "photo-1", blur: 0.4, color: [0, 0, 0, 1], grain: 0 } };
    for (const keep of everyKeep) {
      for (const value of [0, 1 - 2 ** -53]) {
        const look = shuffledLook(own, photos(5, []), keep, () => value);
        expect(look.background).toBeDefined();
        if (keep.background) expect(look.background).toBe(own.background);
      }
    }
  });

  it("never brings the look that is there already, also after the collage was read again", () => {
    for (const preset of collagePresets) {
      const look = lookOf(preset, photos(24));
      const [style, background] = [parsePhotoStyle(JSON.parse(JSON.stringify(look.photoStyle))), parseBackground(JSON.parse(JSON.stringify(look.background)))];
      if (!style.ok || !background.ok) throw new Error(preset.id);
      const again: CollageLook = { ...look, photoStyle: style.photoStyle, background: background.background };
      for (const keep of everyKeep) {
        for (let seed = 1; seed <= 60; seed++) expect(shuffledLook(again, photos(24), keep, randomFrom(seed)), `${preset.id} ${JSON.stringify(keep)}`).not.toEqual(again);
      }
    }
  });

  it("keeps the size of the large photo that a preset has", () => {
    const sizes = new Set<number | undefined>();
    shuffles(24, { layout: false, background: false }, (_, { layout }) => layout.kind === "feature" && sizes.add(layout.size));
    for (const { layout } of collagePresets) if (layout.kind === "feature") expect(sizes).toContain(layout.size);
  });

  it("only draws large photos, none smaller than usual, while the person's own ones must stay large", () => {
    for (const background of [false, true])
      for (const count of [1, 3, 24, 300])
        shuffles(count, { layout: false, background, large: true }, (before, { layout, background: behind, margin, corners, photoStyle }) => {
          expect(layout.kind === "feature" && (layout.size ?? 0) >= 0, JSON.stringify(layout)).toBe(true);
          if (background) expect(behind).toBe(before.background);
          expect([layout, margin, corners, photoStyle]).not.toEqual([before.layout, before.margin, before.corners, before.photoStyle]);
        });
    const own: CollageLook = { ...lookOf(collagePresets[0]!, photos(24)), background: planks }; // Which none of them suits.
    for (const value of [0, 0.5, 1 - 2 ** -53]) expect(shuffledLook(own, photos(24), { layout: false, background: true, large: true }, () => value).layout.kind).toBe("feature");
    expect(shuffledLook(own, photos(24), { layout: true, background: false, large: true }, () => 0.5).layout).toBe(own.layout);
  });

  it("puts the large photo in the corner or in the middle, and changes that also when nothing else can", () => {
    const large = collagePresets.filter(({ layout }) => layout.kind === "feature");
    for (const preset of large) {
      const places = { corner: 0, center: 0, spread: 0 };
      const look = lookOf(preset, photos(24));
      for (let seed = 1; seed <= 400; seed++) {
        const next = shuffledLook(look, photos(24), { layout: false, background: false }, randomFrom(seed));
        if (next.layout.kind !== "feature") continue;
        places[next.layout.at]++;
        if (next.margin === look.margin) expect(next.layout).not.toEqual(look.layout);
      }
      expect(Math.min(places.corner, places.center)).toBeGreaterThan(5);
    }
  });

  it("never rounds corners in Scatter when it keeps the layout, but still changes the look", () => {
    for (const background of [false, true]) {
      let look = lookOf(collagePresets.find(({ layout }) => layout.kind === "scatter")!, photos(24));
      for (let seed = 1; seed <= 60; seed++) {
        const next = shuffledLook(look, photos(24), { layout: true, background }, randomFrom(seed));
        expect([next.layout, next.corners]).toEqual([look.layout, 0]);
        expect(next.photoStyle).not.toEqual(look.photoStyle);
        look = next;
      }
    }
  });

  it("goes on from a background that is the only one of its kind", () => {
    for (let seed = 1; seed <= 300; seed++) {
      const { background } = shuffledLook({ ...lookOf(collagePresets[0]!, photos(24)), background: planks }, photos(24), { layout: false, background: false }, randomFrom(seed));
      expect(background).toBeDefined();
      expect(background).not.toBe(planks);
    }
  });
});

it("gives New Year the year that people get ready for", () => {
  expect(comingYear(new Date(2026, 11, 26))).toBe("2027");
  expect(comingYear(new Date(2027, 0, 1))).toBe("2027");
  expect(comingYear(new Date(2027, 5, 30))).toBe("2027");
  expect(comingYear(new Date(2027, 6, 1))).toBe("2028");
});
