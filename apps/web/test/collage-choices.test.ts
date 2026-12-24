import { describe, expect, it } from "vitest";
import { placePhotos } from "@quilto/engine";
import type { Background, Layout } from "@quilto/engine";
import { patternChoices, suggestedChoices } from "../src/background-choices.ts";
import { canvasSizes, collageFrom, gapFor, mostSpacing, photosInPlaces, photosSwapped, startingChoices, withoutPhotos } from "../src/collage-choices.ts";
import type { CollageChoices } from "../src/collage-choices.ts";

const layouts: Layout[] = [
  { kind: "grid", columns: "auto" }, { kind: "justified", rows: "auto" }, { kind: "masonry", columns: "auto" }, { kind: "mosaic", seed: 3 },
];

describe("collageFrom", () => {
  it("looks the same at every size: lengths follow the canvas width", () => {
    for (const [size, canvas] of Object.entries(canvasSizes)) {
      const collage = collageFrom({ ...startingChoices, size, gap: 10, corners: 20 }, 4);
      expect(collage.canvas).toEqual(canvas);
      expect(collage.margin / canvas.width).toBeCloseTo(0.056);
      expect(collage.gap / canvas.width).toBeCloseTo(0.01);
      expect(collage.cornerRadius / canvas.width).toBeCloseTo(0.02);
    }
  });

  it("passes the background on, with a pattern's spacing in canvas pixels", () => {
    const { background } = suggestedChoices[0]!;
    expect(collageFrom({ ...startingChoices, background }, 1).background).toBe(background);
    const pattern = { ...patternChoices[0]!.background, spacing: 50 } as Background;
    expect(collageFrom({ ...startingChoices, size: "Square", background: pattern }, 1).background).toEqual({ ...pattern, spacing: 108 });
  });

  it("leaves most of the canvas to the photos, however many there are and whatever is chosen", () => {
    for (const size of Object.keys(canvasSizes))
      for (const layout of layouts)
        for (const count of [1, 2, 24, 40, 1000]) {
          const choices = { ...startingChoices, size, layout, gap: 50, margin: 56 };
          const collage = collageFrom(choices, count);
          const photos = Array.from({ length: count }, (_, i) => ({ id: `${i}`, width: [4000, 3000, 1500][i % 3]!, height: [3000, 4000, 1500][i % 3]! }));
          const placements = placePhotos(photos, collage);
          let covered = 0;
          for (let i = 0; i < placements.length; i += 4) covered += placements[i + 2]! * placements[i + 3]!;
          const inside = (collage.canvas.width - collage.margin * 2) * (collage.canvas.height - collage.margin * 2);
          expect(covered / inside, `${size} ${layout.kind} ${count}`).toBeGreaterThan(0.4);
        }
  });
});

it("mostSpacing allows the whole range with few photos", () => {
  expect(mostSpacing(startingChoices, 12)).toEqual({ gap: 50, corners: 80 });
  expect(mostSpacing(startingChoices, 1000).gap).toBeLessThan(10);
});

describe("gapFor", () => {
  it("starts smaller with many photos, with room to go both ways", () => {
    expect([1, 24, 40, 300, 1000].map((count) => gapFor(startingChoices, count))).toEqual([14, 14, 11, 4, 2]);
    for (const count of [24, 40, 300, 1000]) {
      expect(gapFor(startingChoices, count)).toBeGreaterThan(1);
      expect(gapFor(startingChoices, count)).toBeLessThan(mostSpacing(startingChoices, count).gap / 2);
    }
  });

  it("keeps a chosen space when photos are added, within the limit", () => {
    const chosen = { ...startingChoices, gap: 6 };
    expect([1, 24, 1000].map((count) => gapFor(chosen, count))).toEqual([6, 6, 6]);
    expect(gapFor({ ...startingChoices, gap: 40 }, 1000)).toBe(mostSpacing(startingChoices, 1000).gap);
  });
});

describe("photosSwapped", () => {
  const choices = { ...startingChoices, photoIds: ["a", "b", "c", "d"] };
  const photos = choices.photoIds.map((id, i) => ({ id, width: 100 * (i + 1), height: 100 }));

  it("trades two places and keeps the rest", () => {
    expect(photosSwapped(choices, photos, "a", "c")).toEqual({ photoIds: ["c", "b", "a", "d"], placeShapes: { a: 3, c: 1 } });
  });

  it("keeps a locked photo where it is, whichever way it is swapped", () => {
    const locked = { ...choices, lockedPhotoIds: ["c"] };
    expect(photosSwapped(locked, photos, "a", "c")).toEqual({ photoIds: locked.photoIds, placeShapes: {} });
    expect(photosSwapped(locked, photos, "c", "a")).toEqual({ photoIds: locked.photoIds, placeShapes: {} });
  });

  it("goes on from earlier swaps, and forgets a photo that is back in its place", () => {
    let now: CollageChoices = choices;
    const swap = (first: string, second: string) => {
      const inOrder = now.photoIds.map((id) => photos.find((photo) => photo.id === id)!);
      now = { ...now, ...photosSwapped(now, photosInPlaces(inOrder, now), first, second) };
    };
    swap("a", "b");
    swap("a", "d");
    expect(now).toMatchObject({ photoIds: ["b", "d", "c", "a"], placeShapes: { b: 1, d: 2, a: 4 } });
    swap("a", "d");
    swap("a", "b");
    expect(now).toEqual(choices);
  });

  it("stays when a photo is removed, except for that photo", () => {
    const swapped = { ...choices, ...photosSwapped(choices, photos, "a", "c") };
    expect(withoutPhotos(swapped, new Set(["b"])).placeShapes).toEqual({ a: 3, c: 1 });
    expect(withoutPhotos(swapped, new Set(["a"])).placeShapes).toEqual({ c: 1 });
  });
});

describe("withoutPhotos", () => {
  const without = (photoIds: string, lockedPhotoIds: string, gone: string) =>
    withoutPhotos({ ...startingChoices, photoIds: [...photoIds], lockedPhotoIds: [...lockedPhotoIds] }, new Set(gone)).photoIds.join("");

  it("closes the holes around locked photos", () => {
    expect(without("abcdef", "", "b")).toBe("acdef");
    expect(without("abcdef", "d", "b")).toBe("acedf");
    expect(without("abcdef", "ad", "bc")).toBe("aefd");
  });

  it("moves a locked photo only when its place no longer exists, to the nearest one", () => {
    expect(without("abcdef", "f", "b")).toBe("acdef");
    expect(without("abcdef", "ef", "ab")).toBe("cdef");
    expect(without("abcdef", "abcdef", "c")).toBe("abdef");
  });

  it("keeps every place that still exists, whatever is locked and removed", () => {
    const photoIds = Array.from({ length: 12 }, (_, i) => `${i}`);
    for (let round = 0; round < 500; round++) {
      const some = (part: number) => photoIds.filter((_, i) => Math.abs(Math.sin(round * 7919 + i * 104729 + part * 1000)) < part);
      const [lockedPhotoIds, gone] = [some(0.3), new Set(some(0.5))];
      const left = withoutPhotos({ ...startingChoices, photoIds, lockedPhotoIds }, gone);
      expect(left.photoIds.toSorted()).toEqual(photoIds.filter((id) => !gone.has(id)).toSorted());
      expect(left.lockedPhotoIds).toEqual(lockedPhotoIds.filter((id) => !gone.has(id)));
      const locked = left.lockedPhotoIds;
      const unlocked = (ids: readonly string[]) => ids.filter((id) => !gone.has(id) && !locked.includes(id));
      expect(unlocked(left.photoIds)).toEqual(unlocked(photoIds));
      // Those that fit keep their place. The rest are packed at the end.
      const packed = locked.map((id, i) => Math.min(Number(id), left.photoIds.length - (locked.length - i)));
      expect(locked.map((id) => left.photoIds.indexOf(id))).toEqual(packed);
    }
  });
});
