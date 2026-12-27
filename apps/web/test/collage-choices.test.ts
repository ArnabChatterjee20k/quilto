import { describe, expect, it } from "vitest";
import { arrangementOf, collagePresets, lookOf, noAdjustments, placeLayout, placePhotos, shuffledLook, spacesOf } from "@quilto/engine";
import type { Background, Layout } from "@quilto/engine";
import { patternChoices, suggestedChoices } from "../src/background-choices.ts";
import { canvasSizes, collageFrom, cornersChoice, cornersFor, drawnLayout, gapFor, mostSpacing, photoMadeLarge, photoMadeSmall, photoReplaced, photosInPlaces, photosSwapped, placesAllAnew, sizeForPhoto, startingChoices, withCaption, withCaptionSide, withCrop, withoutPhotos, withSpacesFor } from "../src/collage-choices.ts";
import type { CollageChoices } from "../src/collage-choices.ts";

const layouts: Layout[] = [
  { kind: "grid", columns: "auto" }, { kind: "justified", rows: "auto" }, { kind: "masonry", columns: "auto" }, { kind: "mosaic", seed: 3 },
];

describe("the size for a single photo", () => {
  it("is the nearest of a few, upright or wide as the photo is", () => {
    const sizes = [[800, 1200], [3000, 4000], [1080, 1920], [1000, 1000], [1000, 1080], [4000, 3000], [6000, 4000], [1920, 1080], [2600, 1000], [1000, 2000], [1000, 1880], [9000, 1000]] as const;
    expect(sizes.map(([width, height]) => sizeForPhoto({ width, height }))).toEqual(["Photo 2:3", "Post 4:5", "Photo 2:3", "Square", "Square", "Post 5:4", "Photo 3:2", "Photo 3:2", "Banner 2:1", "Banner 1:2", "Story 9:16", "Banner 2:1"]);
  });

  it("shows at least 80% of any usual photo, also with the usual padding", () => {
    for (const [width, height] of [[2, 3], [3, 4], [4, 5], [1, 1], [5, 4], [4, 3], [3, 2], [9, 16], [16, 9], [2, 1], [1, 2]] as const) {
      const photo = { id: "photo-0", width: width * 100, height: height * 100 };
      const [, , shownWidth, shownHeight] = placePhotos([photo], collageFrom({ ...startingChoices, photoIds: [photo.id], size: sizeForPhoto(photo) }, 1)) as unknown as [number, number, number, number];
      const ratio = (shownWidth * height) / (shownHeight * width);
      expect(Math.min(ratio, 1 / ratio), `${width}:${height}`).toBeGreaterThan(0.8);
    }
  });
});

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

it("draws no wider margin than a low canvas has room for, and keeps the chosen one", () => {
  const low = { ...startingChoices, margin: 140, size: { width: 4000, height: 1000, unit: "px" } } as const;
  expect(collageFrom(low, 1).margin).toBe(280);
  expect(collageFrom({ ...low, size: "Banner 2:1" }, 1).margin).toBe(420);
});

it("mostSpacing allows the whole range with few photos", () => {
  expect(mostSpacing(startingChoices, 12)).toEqual({ margin: 140, gap: 50, corners: 80 });
  expect(mostSpacing(startingChoices, 1000).gap).toBeLessThan(10);
});

describe("cornersFor", () => {
  it("looks alike with many photos, and comes back with few", () => {
    const chosen = { ...startingChoices, size: "Post 4:5", corners: cornersChoice(25, 24) };
    expect([0, 1, 24, 100, 1000].map((count) => cornersFor(chosen, count))).toEqual([25, 25, 25, 12, 4]);
  });

  it("draws exactly what was chosen for the current photos", () => {
    for (const count of [1, 24, 25, 40, 333, 1000])
      for (let corners = 0; corners <= mostSpacing(startingChoices, count).corners; corners++)
        expect(cornersFor({ ...startingChoices, corners: cornersChoice(corners, count) }, count)).toBe(corners);
  });
});

it("the spacing of presets shrinks once for the number of photos", () => {
  for (const preset of collagePresets) {
    for (const count of [12, 100, 1000]) {
      const smaller = Math.min(1, Math.sqrt(24 / count));
      const choices = { ...startingChoices, ...lookOf(preset, { ids: Array<string>(count).fill(""), colors: [] }) };
      const { canvas, gap, cornerRadius } = collageFrom(choices, count);
      const drawn = [gap, cornerRadius].map((length) => Math.round((length / canvas.width) * 1000));
      const once = [choices.gap, choices.corners === 0 ? 0 : Math.max(1, Math.round(choices.corners * smaller))];
      expect(drawn, `${preset.name} with ${count} photos`).toEqual(once);
    }
  }
});

it("shadows and frames look the same at every canvas size", () => {
  const photoStyle = { shadow: { strength: 0.4, softness: 30, distance: 8 }, frame: { kind: "paper", width: 10 } } as const;
  for (const size of ["Post 4:5", "A3 print"]) {
    const { canvas, photoStyle: drawn } = collageFrom({ ...startingChoices, size, photoStyle }, 12);
    const pixels = (thousandths: number) => (thousandths * canvas.width) / 1000;
    expect(drawn).toEqual({ shadow: { strength: 0.4, softness: pixels(30), distance: pixels(8) }, frame: { kind: "paper", width: pixels(10) } });
  }
  expect(collageFrom(startingChoices, 12).photoStyle).toEqual({});
});

describe("gapFor", () => {
  it("starts smaller with many photos, with room to go both ways", () => {
    expect([1, 24, 40, 300, 1000].map((count) => gapFor(startingChoices, count))).toEqual([14, 14, 6, 2, 1]);
    for (const count of [24, 40, 300, 1000]) {
      expect(gapFor(startingChoices, count)).toBeLessThan(mostSpacing(startingChoices, count).gap / 2);
    }
  });

  it("keeps a chosen space when photos are added, within the limit", () => {
    const chosen = { ...startingChoices, gap: 6 };
    expect([1, 24, 1000].map((count) => gapFor(chosen, count))).toEqual([6, 6, 6]);
    expect(gapFor({ ...startingChoices, gap: 40 }, 1000)).toBe(mostSpacing(startingChoices, 1000).gap);
  });
});

describe("withSpacesFor", () => {
  const ids = (count: number) => Array.from({ length: count }, (_, i) => `${i}`);
  const looks = collagePresets.map((preset) => ({ preset, choices: { ...startingChoices, ...lookOf(preset, { ids: ids(12), colors: [] }), photoIds: ids(12) } }));

  it("gives a preset the spaces it has with that many photos, and back", () => {
    for (const { preset, choices } of looks) {
      for (const count of [40, 200, 1000]) {
        const more = withSpacesFor(choices, ids(count));
        expect(more, preset.name).toEqual({ ...choices, photoIds: ids(count), ...spacesOf(preset, count) });
        expect(withSpacesFor(more, ids(12)), preset.name).toEqual(choices);
      }
    }
  });

  it("does so for the first photos, and when all of them are gone", () => {
    const many = withSpacesFor(startingChoices, ids(200));
    expect(many).toMatchObject({ gap: "auto", margin: spacesOf(collagePresets[0]!, 200).margin });
    expect(many.margin).toBeLessThan(startingChoices.margin);
    expect(withSpacesFor(many, [])).toEqual(startingChoices);
  });

  it("never changes what the person chose, whatever the numbers are", () => {
    for (const { choices } of looks)
      for (let value = 0; value <= 140; value++) {
        const spaces = { gap: value % 51, margin: value, spacesFrom: null };
        for (const count of [5, 100, 1000]) expect(withSpacesFor({ ...choices, ...spaces }, ids(count))).toMatchObject(spaces);
        const corners = { corners: value % 81, cornersFrom: null };
        expect(withSpacesFor({ ...choices, ...corners }, ids(200))).toMatchObject(corners);
      }
  });

  it("gives the same spaces back after more photos, also in another layout", () => {
    for (const { choices, preset } of looks)
      for (const layout of layouts) {
        const other = { ...choices, layout };
        expect(withSpacesFor(withSpacesFor(other, ids(40)), ids(12)), preset.name).toEqual(other);
      }
  });

  it("gives every look from Shuffle the spaces it has with that many photos", () => {
    const seen = new Set<string | null>();
    const from = looks[0]!.choices;
    for (let i = 0; i < 400; i++) {
      const value = (n: number) => (i * 0.6180339887 + n * 0.7548776662) % 1;
      let n = 0;
      const shuffled = { ...from, ...shuffledLook({ ...from, gap: 14 }, { ids: ids(12), colors: [] }, { layout: false, background: false }, () => value(n++)) };
      const arrangement = arrangementOf(shuffled.spacesFrom)!;
      seen.add(shuffled.spacesFrom);
      expect(withSpacesFor(shuffled, ids(200))).toMatchObject(spacesOf(arrangement, 200));
    }
    expect(seen).toContain("circles");
    expect(seen.size).toBeGreaterThan(collagePresets.filter(({ layout }) => layout.kind !== "shape").length - 2);
  });

  it("doesn't round photos that touch when more are added after Shuffle kept the layout", () => {
    const picnic = looks.find(({ preset }) => preset.id === "picnic")!.choices;
    for (let i = 0; i < 40; i++) {
      const look = shuffledLook({ ...picnic, gap: 0 }, { ids: ids(12), colors: [] }, { layout: true, background: false }, () => i / 40);
      expect(look).toMatchObject({ gap: 0, margin: picnic.margin, spacesFrom: "picnic" });
      expect(withSpacesFor({ ...picnic, ...look }, ids(200)).corners).toBe(0);
    }
  });
});

describe("photoMadeLarge", () => {
  const choices: CollageChoices = { ...startingChoices, photoIds: ["a", "b", "c", "d"], layout: { kind: "feature", at: "corner" } };

  it("trades the places, and forgets only which ones these two took before", () => {
    expect(photoMadeLarge(choices, "c", [])).toEqual({ photoIds: ["c", "b", "a", "d"], placesTaken: {}, replacedShapes: {}, largePhotoIds: ["c"] });
    expect(photoMadeLarge(choices, "d", ["a"])).toEqual({ photoIds: ["a", "d", "c", "b"], placesTaken: {}, replacedShapes: {}, largePhotoIds: ["a", "d"] });
    const chained = { ...choices, placesTaken: { a: "b", b: "c", c: "a" } };
    expect(photoMadeLarge(chained, "c", []).placesTaken).toEqual({ b: "c" });
    expect(withoutPhotos({ ...chained, ...photoMadeLarge(chained, "c", []) }, new Set(["c"])).placesTaken).toEqual({});
  });

  it("moves locked photos only by the one place that it needs", () => {
    const order = (lockedPhotoIds: string[], id: string, large: string[]) => photoMadeLarge({ ...choices, photoIds: [..."abcdef"], lockedPhotoIds }, id, large).photoIds.join("");
    expect(order(["b"], "e", ["a"])).toBe("aebdcf");
    expect(order(["b", "c"], "f", ["a"])).toBe("afbced");
    expect(order(["b", "c"], "d", ["a"])).toBe("adbcef");
    expect(order(["a"], "c", [])).toBe("cabdef");
  });

  it("makes small what was large, right behind the others", () => {
    const large = { ...choices, photoIds: [..."abcdef"], largePhotoIds: [..."abc"] };
    expect(photoMadeSmall(large, "a", [..."abc"])).toEqual({ photoIds: [..."bcadef"], largePhotoIds: ["b", "c"] });
    expect(photoMadeSmall(large, "c", [..."abc"])).toEqual({ photoIds: large.photoIds, largePhotoIds: ["a", "b"] });
  });

  it("keeps the others large when photos are swapped, replaced or removed", () => {
    const large: CollageChoices = { ...choices, photoIds: [..."abcdefghijkl"], largePhotoIds: [..."abc"], lockedPhotoIds: ["c", "e"] };
    const countOf = (now: CollageChoices) => (drawnLayout(now) as { large?: number }).large;
    expect(countOf(large)).toBe(3);
    const swapped = { ...large, ...photosSwapped(large, "b", "k") };
    expect([swapped.photoIds.slice(0, 3), countOf(swapped)]).toEqual([["a", "k", "c"], 3]);
    const replaced = photoReplaced(large, "b", "new", 1);
    expect([replaced.photoIds.slice(0, 3), countOf(replaced)]).toEqual([["a", "new", "c"], 3]);
    const without = (...ids: string[]) => withoutPhotos(large, new Set(ids));
    expect([without("a").photoIds.join(""), countOf(without("a"))]).toEqual(["bcdfeghijkl", 2]); // c is locked third.
    expect([without("d").photoIds.join(""), countOf(without("d"))]).toEqual(["abcfeghijkl", 3]);
    expect([without("a", "b").photoIds[0], countOf(without("a", "b"))]).toEqual(["c", undefined]);
    expect([without("a", "b", "c").largePhotoIds, countOf(without("a", "b", "c"))]).toEqual([[], undefined]);
    expect(drawnLayout({ ...large, layout: { kind: "grid", columns: 3 } })).toEqual({ kind: "grid", columns: 3 });
  });

  it("shows nearly all of a portrait among wide photos, also when it was swapped before", () => {
    const photos = Array.from({ length: 12 }, (_, i) => ({ id: `${i}`, width: i === 7 ? 200 : 300, height: i === 7 ? 300 : 200 }));
    const byId = new Map(photos.map((photo) => [photo.id, photo]));
    const start = { ...choices, photoIds: photos.map(({ id }) => id) };
    for (const now of [start, { ...start, ...photosSwapped(start, "7", "3") }])
      for (const at of ["corner", "center"] as const) {
        const after = { ...now, layout: { kind: "feature", at } as const, ...photoMadeLarge(now, "7", []) };
        const { photoIds, placements } = placeLayout(photosInPlaces(after.photoIds.map((id) => byId.get(id)!), after), collageFrom(after, 12));
        expect(photoIds[0]).toBe("7");
        const shape = placements[2]! / placements[3]! / (200 / 300);
        expect(Math.min(shape, 1 / shape)).toBeGreaterThan(0.85); // The part of it that shows.
      }
  });
});

it("places are all new with another layout or after a Shuffle, not when a few photos move or the look changes", () => {
  const grid: CollageChoices = { ...startingChoices, photoIds: [..."123456"], layout: { kind: "grid", columns: "auto" } };
  const freeform = { ...grid, isFreeform: true };
  const mosaic: CollageChoices = { ...grid, layout: { kind: "mosaic", seed: 3 } };
  for (const [after, before] of [[mosaic, grid], [grid, freeform], [mosaic, freeform], [{ ...grid, photoIds: [..."361524"] }, grid]] as const)
    expect(placesAllAnew(after, before)).toBe(true);
  for (const after of [
    { ...grid, gap: 3, layout: { ...grid.layout } }, { ...grid, ...photosSwapped(grid, "1", "5") }, { ...grid, ...photoMadeLarge(grid, "4", []) },
    { ...grid, photoIds: [..."12346"] }, { ...grid, photoIds: [..."1234567"] }, freeform,
  ]) expect(placesAllAnew(after, grid)).toBe(false);
  expect(placesAllAnew({ ...freeform, arrangement: null, gap: 2 }, freeform)).toBe(false);
});

describe("photosSwapped", () => {
  const choices: CollageChoices = { ...startingChoices, photoIds: ["a", "b", "c", "d"] };
  const swap = (now: CollageChoices, first: string, second: string) => ({ ...now, ...photosSwapped(now, first, second) });
  const remove = (now: CollageChoices, ...ids: string[]) => withoutPhotos(now, new Set(ids));

  it("trades two places and keeps the rest", () => {
    expect(photosSwapped(choices, "a", "c")).toEqual({ photoIds: ["c", "b", "a", "d"], placesTaken: { a: "c", c: "a" }, largePhotoIds: [] });
  });

  it("ends the hold on the large photo when that is swapped, but not for other swaps or when it is locked", () => {
    const large = { ...choices, largePhotoIds: ["a"] };
    expect(swap(large, "a", "c").largePhotoIds).toEqual([]);
    expect(swap(large, "c", "a").largePhotoIds).toEqual([]);
    expect(swap(large, "b", "c").largePhotoIds).toEqual(["a"]);
    expect(swap({ ...large, lockedPhotoIds: ["a"] }, "a", "c").largePhotoIds).toEqual(["a"]);
  });

  it("keeps a locked photo where it is, whichever way it is swapped", () => {
    const locked = { ...choices, lockedPhotoIds: ["c"] };
    expect(swap(locked, "a", "c")).toEqual(locked);
    expect(swap(locked, "c", "a")).toEqual(locked);
  });

  it("goes on from earlier swaps, and forgets a photo that is back in its place", () => {
    const twice = swap(swap(choices, "a", "b"), "a", "d");
    expect(twice).toMatchObject({ photoIds: ["b", "d", "c", "a"], placesTaken: { b: "a", d: "b", a: "d" } });
    expect(swap(swap(twice, "a", "d"), "a", "b")).toEqual(choices);
  });

  it("lets a photo have its own place again when the one it was swapped with is removed", () => {
    expect(remove(swap(choices, "a", "b"), "b")).toEqual(remove(choices, "b"));
    const swapped = swap(choices, "a", "c");
    expect(remove(swapped, "c")).toEqual({ ...choices, photoIds: ["b", "a", "d"] });
    expect(remove(swapped, "a", "c").placesTaken).toEqual({});
    expect(remove(swapped, "b").placesTaken).toEqual({ a: "c", c: "a" });
  });

  it("hands places on when one of several swapped photos is removed", () => {
    const twice = swap(swap(choices, "a", "b"), "a", "d"); // b in a's place, d in b's, a in d's.
    expect(remove(twice, "b").placesTaken).toEqual({ d: "a", a: "d" });
    expect(remove(twice, "b", "d").placesTaken).toEqual({});
  });

  it("copes with places that don't match up", () => {
    const placesTaken = { a: "b", b: "c", c: "b", d: "gone" };
    expect(remove({ ...choices, placesTaken }, "b", "c").placesTaken).toEqual({ d: "gone" });
  });
});

describe("photoReplaced", () => {
  const photos = [["a", 3, 2], ["b", 2, 3], ["c", 1, 1], ["d", 16, 9], ["new", 1, 4]].map(([id, width, height]) => ({ id, width, height }) as { id: string; width: number; height: number });
  const choices: CollageChoices = {
    ...startingChoices, photoIds: ["a", "b", "c", "d"], lockedPhotoIds: ["b", "d"], largePhotoIds: ["a", "b"], crops: { b: { zoom: 2 }, c: { zoom: 3 } },
    arrangement: { width: 100, height: 100, tiles: ["d", "b", "a", "c"].map((photoId, i) => ({ photoId, x: i, y: i, width: 10 + i, height: 9, angle: i, locked: false })) },
  };
  const placedIn = (from: CollageChoices, layout: Layout) => {
    const shown = from.photoIds.map((id) => photos.find((photo) => photo.id === id)!);
    const collage = collageFrom({ ...from, layout }, shown.length);
    return placeLayout(photosInPlaces(shown, from), collage).placements;
  };

  it("gives the new photo everything but the crop", () => {
    const { arrangement, ...after } = photoReplaced(choices, "b", "new", 2 / 3);
    const { arrangement: before, ...rest } = choices;
    expect(after).toEqual({ ...rest, photoIds: ["a", "new", "c", "d"], lockedPhotoIds: ["new", "d"], largePhotoIds: ["a", "new"], crops: { c: { zoom: 3 } }, replacedShapes: { new: 2 / 3 } });
    expect(arrangement).toEqual({ ...before, tiles: before!.tiles.map((tile) => (tile.photoId === "b" ? { ...tile, photoId: "new" } : tile)) });
  });

  it("doesn't give the new photo the other one's own colors", () => {
    const ownAdjustments = { b: { ...noAdjustments, fade: 20 }, c: noAdjustments };
    expect(photoReplaced({ ...choices, ownAdjustments }, "b", "new", 1).ownAdjustments).toEqual({ c: noAdjustments });
  });

  it("asks again about people who are cut off once photos are removed or replaced, but not when one is lost", () => {
    const fine = { ...choices, isMissingFine: true };
    expect(photoReplaced(fine, "b", "new", 1).isMissingFine).toBe(false);
    expect(withoutPhotos(fine, new Set(["b"])).isMissingFine).toBe(false);
    expect(withoutPhotos(fine, new Set(["b"]), "lost").isMissingFine).toBe(true);
  });

  it("matches the photos to the middle of all once the one they matched is gone", () => {
    const matched = { ...choices, matching: { strength: 60, photoId: "b" } };
    for (const after of [photoReplaced(matched, "b", "new", 1), withoutPhotos(matched, new Set(["b"]))]) expect(after.matching).toEqual({ strength: 60, photoId: null });
    for (const after of [photoReplaced(matched, "c", "new", 1), withoutPhotos(matched, new Set(["c"]))]) expect(after.matching).toBe(matched.matching);
  });

  it("takes away the room around photos once fewer are there, or another one is alone there", () => {
    const layout = { kind: "grid", columns: "auto" } as const, fit = { photos: 2, shape: 1.5, width: 0.8, height: 1 };
    const two = { ...choices, photoIds: ["a", "b"], lockedPhotoIds: [], largePhotoIds: [], layout: { ...layout, fit } };
    expect(withoutPhotos(two, new Set(["b"])).layout).toEqual(layout);
    expect(withoutPhotos({ ...two, photoIds: ["a", "b", "c"] }, new Set(["c"])).layout).toBe(two.layout); // There are as many again.
    expect(photoReplaced(two, "b", "new", 1).layout).toBe(two.layout);
    expect(photoReplaced({ ...two, photoIds: ["a"], layout: { ...layout, fit: { ...fit, photos: 1 } } }, "a", "new", 1).layout).toEqual(layout);
  });

  it("doesn't give the new photo the other one's caption, which names somebody else", () => {
    const captions = { b: { words: "Grandma" }, c: { words: "Mia" } };
    expect(photoReplaced({ ...choices, captions }, "b", "new", 1).captions).toEqual({ c: { words: "Mia" } });
  });

  it("puts the new photo behind the collage too if the other one was there, blurred as before", () => {
    const behind = (photoId: string) => ({ kind: "photo", photoId, blur: 30, dim: 10, grain: 0 }) as unknown as Background;
    expect(photoReplaced({ ...choices, background: behind("b") }, "b", "new", 1).background).toEqual(behind("new"));
    const other = behind("a");
    expect(photoReplaced({ ...choices, background: other }, "b", "new", 1).background).toBe(other);
  });

  it("moves no photo in any layout, also among swapped ones and when the new one is replaced or swapped", () => {
    const swapped = { ...choices, lockedPhotoIds: [], ...photosSwapped({ ...choices, lockedPhotoIds: [] }, "a", "b") };
    for (const before of [choices, swapped])
      for (const goneId of ["a", "b", "c", "d"])
        for (const layout of [...layouts, { kind: "feature", at: "corner" }, { kind: "scatter" }] as Layout[]) {
          const gone = photos.find(({ id }) => id === goneId)!;
          const once = photoReplaced(before, goneId, "new", gone.width / gone.height);
          expect(placedIn(once, layout), `${goneId} in ${layout.kind}`).toEqual(placedIn(before, layout));
          const twice = photoReplaced(once, "new", goneId, 1 / 4); // The place has kept its own shape.
          expect(placedIn(twice, layout)).toEqual(placedIn(before, layout));
          const other = before.photoIds.find((id) => id !== goneId)!;
          const swap = (choices: CollageChoices, first: string) => ({ ...choices, ...photosSwapped({ ...choices, lockedPhotoIds: [] }, first, other) });
          expect(placedIn(swap(once, "new"), layout)).toEqual(placedIn(swap(before, goneId), layout));
        }
  });

  it("leaves the shape to the new photo when the other one's isn't known, and forgets it with the photo", () => {
    expect(photoReplaced(choices, "b", "new", undefined).replacedShapes).toEqual({});
    const after = photoReplaced(choices, "c", "new", 1);
    expect(withoutPhotos(after, new Set(["new"])).replacedShapes).toEqual({});
    expect(withoutPhotos(after, new Set(["a"])).replacedShapes).toBe(after.replacedShapes);
    expect(photoMadeLarge(after, "new", []).replacedShapes).toEqual({});
  });
});

describe("photosInPlaces", () => {
  const photos = ["a", "b", "c"].map((id, i) => ({ id, width: 100 * (i + 1), height: 100, crop: { zoom: 2 + i } }));

  it("gives a swapped photo the shape of its place and keeps everything else about it", () => {
    const swapped = photosInPlaces(photos, { ...startingChoices, placesTaken: { a: "c", c: "a" } });
    expect(swapped).toEqual([{ ...photos[0], placeShape: 3 }, photos[1], { ...photos[2], placeShape: 1 }]);
  });

  it("gives the same list back when none was swapped, and leaves out a place whose photo can't be read", () => {
    expect(photosInPlaces(photos, startingChoices)).toBe(photos);
    expect(photosInPlaces(photos, { ...startingChoices, placesTaken: { a: "gone" } })).toEqual(photos);
  });
});

describe("withCrop", () => {
  const crops = { a: { zoom: 2, x: 0.3, y: 0.4 }, b: { zoom: 3 } };

  it("changes one photo's crop and keeps the others", () => {
    expect(withCrop(crops, "a", { zoom: 4 })).toEqual({ a: { zoom: 4 }, b: { zoom: 3 } });
    expect(withCrop(crops, "c", { zoom: 2 })).toEqual({ ...crops, c: { zoom: 2 } });
    expect(withCrop(crops, "b", undefined)).toEqual({ a: crops.a });
    expect(crops).toEqual({ a: { zoom: 2, x: 0.3, y: 0.4 }, b: { zoom: 3 } });
  });

  it("returns the same crops when nothing changes, so a click is no undo step", () => {
    expect(withCrop(crops, "a", { ...crops.a })).toBe(crops);
    expect(withCrop(crops, "c", undefined)).toBe(crops);
  });
});

describe("captions", () => {
  const captions = { a: { words: "Grandma" }, c: { words: "Mia" } };
  const from: CollageChoices = { ...startingChoices, photoIds: ["a", "b", "c", "d"], captions };

  it("are one tidy line, and an empty one is none", () => {
    expect(withCaption(captions, "b", " Uncle\nBob ")).toEqual({ ...captions, b: { words: "Uncle Bob" } });
    expect(withCaption(captions, "a", " ")).toEqual({ c: { words: "Mia" } });
  });

  it("are the same when nothing changes, so typing a word and taking it back is no undo step", () => {
    expect(withCaption(captions, "a", "Grandma ")).toBe(captions);
    expect(withCaption(captions, "b", "")).toBe(captions);
  });

  it("keep the side that was chosen for them while their words change, and lose it with their last word", () => {
    const onTop = withCaptionSide(captions, "a", "top");
    expect(onTop).toEqual({ ...captions, a: { words: "Grandma", side: "top" } });
    expect(withCaption(onTop, "a", "Mia").a).toEqual({ words: "Mia", side: "top" });
    expect(withCaption(withCaption(onTop, "a", ""), "a", "Mia").a).toEqual({ words: "Mia" });
    expect(withCaptionSide(onTop, "a", undefined)).toEqual(captions);
    expect(withCaptionSide(onTop, "a", "top")).toBe(onTop);
    expect(withCaptionSide(captions, "b", "top")).toBe(captions);
  });

  it("stay with their photos through a swap and a photo made large", () => {
    expect({ ...from, ...photosSwapped(from, "a", "c") }.captions).toBe(captions);
    expect({ ...from, ...photoMadeLarge(from, "c", []) }.captions).toBe(captions);
  });

  it("go with their photos", () => {
    expect(withoutPhotos(from, new Set(["a"])).captions).toEqual({ c: { words: "Mia" } });
    expect(withoutPhotos(from, new Set(["b"])).captions).toBe(captions);
  });
});

describe("withoutPhotos", () => {
  const lettered = (layout: CollageChoices["layout"]): CollageChoices => ({ ...startingChoices, photoIds: [..."abcdef"], layout });
  const layoutWithout = (from: CollageChoices, gone: string, why?: "lost") => withoutPhotos(from, new Set(gone), why).layout;

  it("keeps the photos of a heart, a number and wide places in a grid where they were, whichever goes", () => {
    const namesIn = ({ photoIds, layout }: CollageChoices) => (layout.kind === "shape" ? layout.order : (layout as { wide?: readonly number[] }).wide)?.map((i) => photoIds[i]).join("");
    for (const shape of [{ form: "heart" }, { form: "letters", words: "50" }, { form: "star" }] as const)
      for (const gone of ["a", "c", "f", "ae"]) for (const why of ["removed", "lost"] as const) {
        const from = lettered({ kind: "shape", ...shape, order: [5, 3, 4, 0, 2, 1] } as CollageChoices["layout"]);
        expect(namesIn(withoutPhotos(from, new Set(gone), why)), `${shape.form} without ${gone}`).toBe([..."fdeacb"].filter((id) => !gone.includes(id)).join(""));
      }
    for (const [gone, wide] of [["a", "df"], ["e", "df"], ["ab", "df"], ["d", "f"], ["df", undefined]] as const)
      expect(namesIn(withoutPhotos(lettered({ kind: "grid", columns: "auto", wide: [3, 5] }), new Set(gone))), `without ${gone}`).toBe(wide);
  });

  it("brings the new rows and hearts when the person removes a photo, and not when one is lost", () => {
    for (const kind of ["circles", "honeycomb"] as const) {
      expect(layoutWithout(lettered({ kind }), "a")).toEqual({ kind, isCentered: true });
      expect(layoutWithout(lettered({ kind }), "a", "lost")).toEqual({ kind });
      expect(layoutWithout(lettered({ kind }), "x")).toEqual({ kind }); // None of them.
    }
    expect(layoutWithout(lettered({ kind: "shape", form: "heart" }), "a")).toEqual({ kind: "shape", form: "heart", isTall: true });
    expect(layoutWithout(lettered({ kind: "shape", form: "heart" }), "a", "lost")).toEqual({ kind: "shape", form: "heart" });
    expect(layoutWithout(lettered({ kind: "shape", form: "letters" }), "a")).toEqual({ kind: "shape", form: "letters", isTall: true, isNeat: true });
    expect(layoutWithout(lettered({ kind: "shape", form: "letters" }), "a", "lost")).toEqual({ kind: "shape", form: "letters" });
    expect(layoutWithout(lettered({ kind: "shape", form: "star" }), "a")).toEqual({ kind: "shape", form: "star" });
  });

  it("leaves a locked large photo in its place when a large one before it goes", () => {
    const from: CollageChoices = { ...startingChoices, photoIds: [..."abcdefghi"], largePhotoIds: ["a", "b", "c"], lockedPhotoIds: ["b"] };
    const { photoIds, largePhotoIds } = withoutPhotos(from, new Set(["a"]));
    expect([photoIds.join(""), largePhotoIds]).toEqual(["cbdefghi", ["c", "b"]]);
  });

  it("forgets the own colors of photos that are gone", () => {
    const ownAdjustments = { a: { ...noAdjustments, fade: 20 }, b: noAdjustments };
    const from = { ...startingChoices, photoIds: ["a", "b", "c"], ownAdjustments };
    expect(withoutPhotos(from, new Set(["a"])).ownAdjustments).toEqual({ b: noAdjustments });
    expect(withoutPhotos(from, new Set(["c"])).ownAdjustments).toBe(ownAdjustments);
  });

  it("forgets the crops of photos that are gone", () => {
    const crops = { a: { zoom: 2 }, b: { zoom: 3 } };
    const from = { ...startingChoices, photoIds: ["a", "b", "c"], crops };
    expect(withoutPhotos(from, new Set(["a"])).crops).toEqual({ b: { zoom: 3 } });
    expect(withoutPhotos(from, new Set(["c"])).crops ?? crops).toBe(crops);
  });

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
