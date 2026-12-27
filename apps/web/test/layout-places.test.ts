import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { arrangementFrom, isSame, noAdjustments, placeLayout } from "@quilto/engine";
import type { CollageText, Layout, Photo, TilePlacements, ShapeLayout } from "@quilto/engine";
import { collageFrom, gapFor, insideOf, largeInFront, mostSpacing, photoMadeLarge, photoMadeSmall, photoReplaced, photosInPlaces, photosSwapped, startingChoices, withoutPhotos, withShapeOrder } from "../src/collage-choices.ts";
import type { CollageChoices } from "../src/collage-choices.ts";
import { createEditing, differsOnlyInBackground } from "../src/editing.ts";
import { createFreeform } from "../src/freeform.ts";
import { packCollageFile, readCollageFile } from "../src/collage-file.ts";
import { packCollage, unpackCollage } from "../src/kept-files.ts";
import { KEPT_FORMAT, readCollage } from "../src/kept-collage.ts";
import type { KeptPlaces } from "../src/kept-collage.ts";
import { createLayoutPlaces } from "../src/layout-places.ts";

const library = [1800, 1800, 900, 1600, 900].map((width, i): Photo => ({ id: `photo-${i}`, width, height: 1200 }));
const ids = library.map(({ id }) => id);
const choices: CollageChoices = { ...startingChoices, photoIds: ids, layout: { kind: "mosaic", seed: 9 } };
/** What Patchwork really made of these photos at commit d129a0a. Its rules for few photos have changed since. */
const olderPlaces: KeptPlaces = {
  canvas: { width: 2400, height: 1600 }, layout: { kind: "mosaic", seed: 9 }, gap: "auto", margin: 56, shapes: [1.5, 1.5, 0.75, 1600 / 1200, 0.75],
  placements: [
    134.399994, 134.399994, 462.611053, 340.354095, 630.611084, 134.399994, 440.21106, 340.354095, 1104.42212, 134.399994, 220.10553, 340.354095,
    134.399994, 508.354095, 1190.12769, 957.245911, 1358.12769, 134.399994, 907.472351, 1331.19995,
  ],
};
const older = Float32Array.from(olderPlaces.placements);
const inPlaces = (choices: CollageChoices, photos = library) => photosInPlaces(choices.photoIds.flatMap((id) => photos.find((photo) => photo.id === id) ?? []), choices);
const today = (choices: CollageChoices, photos = library) => placeLayout(inPlaces(choices, photos), collageFrom(choices, choices.photoIds.length));
/** Through the same file as in the browser. */
async function openAgain(choices: CollageChoices, places: KeptPlaces | undefined) {
  const read = readCollage(await unpackCollage(packCollage({ format: KEPT_FORMAT, changedAt: 1, choices, photoNames: [], places }, false)), new Set(ids));
  if (read.kind !== "collage") throw new Error("not a collage");
  const opened = createLayoutPlaces();
  opened.open(read.choices, read.places);
  return { opened, read, placed: (now: CollageChoices = read.choices) => opened.place(inPlaces(now), now) };
}

/** Where Large photos in the middle really put these photos at commit 78cea6a4. It has other arrangements for these sizes since (#831, #687). */
const olderSizes = [
  { shapes: "0102304301310", size: 70, swapped: false, placements: [
      447.686218, 134.399994, 1504.62756, 1331.19995, 134.399994, 134.399994, 279.686218, 294.895782,
      134.399994, 462.895782, 279.686218, 131.064789, 134.399994, 627.560547, 279.686218, 196.597183,
      134.399994, 857.757751, 279.686218, 147.447891, 134.399994, 1038.80566, 279.686218, 131.064789,
      134.399994, 1203.47046, 279.686218, 262.129578, 1985.91382, 134.399994, 279.686218, 149.554291,
      1985.91382, 317.554291, 279.686218, 132.937149, 1985.91382, 484.091431, 279.686218, 299.108582,
      1985.91382, 816.799988, 279.686218, 149.554291, 1985.91382, 999.954285, 279.686218, 299.108582,
      1985.91382, 1332.66284, 279.686218, 132.937149,
  ] },
  { shapes: "133131301", size: 20, swapped: true, placements: [
      514.180237, 134.399994, 1278.24854, 1331.19995, 134.399994, 134.399994, 346.180237, 361.319458,
      134.399994, 529.319458, 346.180237, 607.664429, 134.399994, 1170.58386, 104.193413, 295.016083,
      272.19342, 1170.58386, 208.386826, 295.016083, 1826.02869, 134.399994, 135.323761, 325.207336,
      1994.95251, 134.399994, 270.647522, 325.207336, 1826.02869, 493.207336, 439.571289, 375.517059,
      1826.02869, 902.324402, 439.571289, 563.275635,
  ] },
];

describe("layout places", () => {
  it("finds every photo of a collage from older rules in its old place, visit after visit", async () => {
    expect(today(choices).placements).not.toEqual(older);
    let places: KeptPlaces | undefined = olderPlaces;
    for (let visit = 0; visit < 3; visit++) {
      const { opened, read, placed } = await openAgain(choices, places);
      expect(read.isRepaired).toBe(false);
      expect(placed()).toEqual({ photoIds: ids, placements: older, angles: new Float32Array(5) });
      places = opened.toKeep(inPlaces(choices), choices);
      expect(places).toEqual(olderPlaces);
    }
  });

  it("moves prints that are stuck in a notebook with its paper, also in a collage with older places, and not for another color", async () => {
    const page = (centimeter: number, red = 1) => ({ kind: "surface", surface: "notebook", centimeter, angle: 0, color: [red, 1, 1, 1], grain: 0 }) as const;
    const stuckIn: CollageChoices = { ...choices, layout: { kind: "scatter", prints: "stuck in" }, background: page(50) };
    const places = createLayoutPlaces().toKeep(inPlaces(stuckIn), stuckIn)!, moved = { ...places, placements: places.placements.map((each, i) => (i % 4 === 1 ? each + 9 : each)) };
    const { placed } = await openAgain(stuckIn, moved);
    expect(placed().placements).toEqual(Float32Array.from(moved.placements));
    expect(placed({ ...stuckIn, background: page(50, 0.5) }).placements).toEqual(Float32Array.from(moved.placements));
    const larger = { ...stuckIn, background: page(25) }, leftmost = ({ placements }: TilePlacements) => Math.min(...placements.filter((_, i) => i % 4 === 0));
    expect(leftmost(placed(larger))).toBeGreaterThan(leftmost(placed()) + 100);
    // The background is that of all pages, so it can also have changed while another page was open.
    const { placed: later } = await openAgain(larger, moved);
    expect(later()).toEqual(createLayoutPlaces().place(inPlaces(larger), larger));
    // On the screen as in the saved picture.
    expect([differsOnlyInBackground(larger, stuckIn), differsOnlyInBackground({ ...stuckIn, background: page(50, 0.5) }, stuckIn)]).toEqual([false, true]);
    expect(differsOnlyInBackground({ ...larger, isFreeform: true }, { ...stuckIn, isFreeform: true })).toBe(true);
  });

  it("keeps the old places through changes that move no photo, and after undoing one that does", async () => {
    const { opened, placed } = await openAgain(choices, olderPlaces);
    for (const change of [
      { corners: 40 }, { background: { kind: "solid", color: [0, 0, 0, 1], grain: 0 } }, { photoStyle: { frame: { kind: "border", width: 3, color: [1, 1, 1, 1] } } },
      { lockedPhotoIds: ["photo-1"] }, { crops: { "photo-1": { zoom: 2 } } }, { presetId: null }, { keepLayout: true },
      { adjustments: { ...noAdjustments, fade: 20 } }, { ownAdjustments: { "photo-1": { ...noAdjustments, saturation: -100 } } },
    ] as Partial<CollageChoices>[]) expect(placed({ ...choices, ...change }).placements, JSON.stringify(change)).toEqual(older);
    for (const change of [
      { gap: 3 }, { margin: 57 }, { size: "Square" }, { layout: { kind: "mosaic", seed: 10 } }, { layout: { kind: "grid", columns: 2 } },
      { photoIds: ids.slice(1) }, { photoIds: ids.toReversed() },
    ] as Partial<CollageChoices>[]) {
      const changed = { ...choices, ...change };
      expect(placed(changed), JSON.stringify(change)).toEqual(today(changed));
      expect(opened.toKeep(inPlaces(changed), changed)!.placements.map(Math.fround)).toEqual([...today(changed).placements]);
      expect(placed().placements).toEqual(older);
    }
  });

  it("moves no photo of a collage from before the large photos had other sizes, from the browser or from a file, until its layout changes", async () => {
    const sides = [[900, 600], [600, 900], [600, 600], [800, 600], [600, 800]] as const;
    for (const { shapes, size, swapped, placements } of olderSizes) {
      const photos = [...shapes].map((shape, i): Photo => ({ id: `photo-${i}`, width: sides[Number(shape)]![0], height: sides[Number(shape)]![1] })), ids = photos.map(({ id }) => id);
      let choices: CollageChoices = { ...startingChoices, photoIds: ids, layout: { kind: "feature", at: "center", size } };
      if (swapped) choices = { ...choices, ...photosSwapped(choices, "photo-0", "photo-2") };
      const placed = (choices: CollageChoices) => inPlaces(choices, photos);
      expect(today(choices, photos).placements).not.toEqual(Float32Array.from(placements));
      const kept = { format: KEPT_FORMAT, changedAt: 1, choices, photoNames: ids, places: { ...createLayoutPlaces().toKeep(placed(choices), choices)!, placements } } as const;
      const file = packCollageFile(kept, ids.map((id) => ({ id })));
      const fromFile = await readCollageFile(file.size, (start, end) => file.slice(start, end).arrayBuffer());
      const fromBrowser = readCollage(await unpackCollage(packCollage(kept, false)), new Set(ids));
      if (fromBrowser.kind !== "collage") throw new Error("not a collage");
      for (const { choices, places } of [fromFile.collage, fromBrowser]) {
        const opened = createLayoutPlaces();
        opened.open(choices, places);
        for (const same of [choices, { ...choices, corners: 40 }]) expect(opened.place(placed(same), same).placements).toEqual(Float32Array.from(placements));
        expect(opened.toKeep(placed(choices), choices)!.placements).toEqual(placements);
        for (const changed of [{ ...choices, gap: 3 }, { ...choices, layout: { kind: "feature", at: "center", size: size - 1 } }] as CollageChoices[]) expect(opened.place(placed(changed), changed)).toEqual(today(changed, photos));
      }
    }
  });

  it("moves no photo by less than anybody can see either", async () => {
    const places = createLayoutPlaces().toKeep(inPlaces(choices), choices)!;
    const placements = places.placements.map((length) => length + 0.4);
    expect((await openAgain(choices, { ...places, placements })).placed().placements).toEqual(Float32Array.from(placements));
  });

  it("lets two photos trade places in a collage from older rules without moving any other", async () => {
    const swapped = { ...choices, ...photosSwapped(choices, "photo-0", "photo-3") };
    const { opened, placed } = await openAgain(choices, olderPlaces);
    placed();
    expect(placed(swapped)).toEqual({ photoIds: ["photo-3", "photo-1", "photo-2", "photo-0", "photo-4"], placements: older, angles: new Float32Array(5) });
    // And in the next visit.
    expect((await openAgain(swapped, opened.toKeep(inPlaces(swapped), swapped))).placed().placements).toEqual(older);
  });

  describe("with a title", () => {
    // Every letter is half as wide as high.
    const letters = { measureText: (words: string) => ({ width: words.length * 50, actualBoundingBoxLeft: 0, actualBoundingBoxRight: words.length * 50, actualBoundingBoxAscent: 70, actualBoundingBoxDescent: 20 }) };
    beforeAll(() => void vi.stubGlobal("OffscreenCanvas", class { getContext() { return letters; } }));
    afterAll(() => void vi.unstubAllGlobals());

    const title: CollageText = {
      id: "title", words: "Mira & Jonas", x: 0.5, y: 0.5, width: 0.5, size: 0.07, angle: 0, font: "montserrat", color: [0, 0, 0, 1], align: "center",
      backing: { kind: "none" }, titleAt: "top", followsBackground: true,
    };
    const titled: CollageChoices = { ...choices, texts: [title] };

    it("opens the same from older rules, and is arranged anew when the title's room changes", async () => {
      const { titleRoom } = createLayoutPlaces().toKeep(inPlaces(titled), titled)!;
      expect(titleRoom).toMatchObject({ side: "top" });
      const kept: KeptPlaces = { ...olderPlaces, titleRoom: titleRoom!, placements: olderPlaces.placements.map((length, i) => (i % 2 === 1 ? length * 0.8 : length)) };
      const older = Float32Array.from(kept.placements);
      const { opened, read, placed } = await openAgain(titled, kept);
      expect(read.isRepaired).toBe(false);
      expect(placed().placements).toEqual(older);
      expect(opened.toKeep(inPlaces(titled), titled)).toEqual(kept);
      const withTitle = (changes: Partial<CollageText>) => ({ ...titled, texts: [{ ...title, ...changes }] });
      for (const same of [withTitle({ words: "Lena" }), withTitle({ color: [1, 0, 0, 1] }), { ...titled, texts: [title, { ...title, id: "other", titleAt: undefined }] } as CollageChoices])
        expect(placed(same).placements).toEqual(older);
      for (const changed of [choices, withTitle({ titleAt: "bottom" }), withTitle({ size: 0.04 }), withTitle({ words: "Mira & Jonas\n12 June" })]) {
        expect(placed(changed)).toEqual(today(changed));
        expect(opened.toKeep(inPlaces(changed), changed)!.placements.map(Math.fround)).toEqual([...today(changed).placements]);
        // Missing while a photo can't be shown, too.
        expect(opened.toKeep(inPlaces(changed, library.slice(1)), changed)).toBeUndefined();
      }
      expect(placed().placements).toEqual(older);
    });

    it("is arranged anew when only the room at the other edge changes", async () => {
      const details: CollageText = { ...title, id: "details", words: "12 June", titleAt: "bottom" };
      const invitation: CollageChoices = { ...titled, texts: [title, details] };
      const { titleRoom } = createLayoutPlaces().toKeep(inPlaces(invitation), invitation)!;
      const kept: KeptPlaces = { ...olderPlaces, titleRoom: titleRoom! };
      const { opened, placed } = await openAgain(invitation, kept);
      expect(placed().placements).toEqual(older);
      expect(opened.toKeep(inPlaces(invitation), invitation)).toEqual(kept);
      for (const texts of [[title], [title, { ...details, words: "12 June\nGarden house" }]]) expect(placed({ ...invitation, texts })).toEqual(today({ ...invitation, texts }));
      expect(placed().placements).toEqual(older);
    });

    it("opens several large photos the same from older rules, until another one becomes large", async () => {
      const photos = Array.from({ length: 12 }, (_, i): Photo => ({ id: `photo-${i}`, width: 900 + ((i * 7) % 5) * 250, height: 1200 }));
      const ids = photos.map(({ id }) => id);
      const large: CollageChoices = { ...titled, photoIds: ids, largePhotoIds: ids.slice(0, 3), layout: { kind: "feature", at: "corner" } };
      const made = createLayoutPlaces().toKeep(photos, large)!;
      expect(made.layout).toEqual({ kind: "feature", at: "corner", large: 3 });
      const kept: KeptPlaces = { ...made, placements: made.placements.map((length, i) => (i % 4 ? length : length + 9)) };
      const { opened, read } = await openAgain(large, kept);
      expect(read.isRepaired).toBe(false);
      expect([...opened.place(photos, read.choices).placements]).toEqual(kept.placements.map(Math.fround));
      const fewer = { ...large, largePhotoIds: ids.slice(0, 2) };
      expect(opened.place(photos, fewer)).toEqual(placeLayout(photos, collageFrom(fewer, 12)));
      for (const large of [0, 1, 2.5, "3", null]) expect((await openAgain(fewer, { ...kept, layout: { kind: "feature", at: "corner", large } } as KeptPlaces)).read, String(large)).toMatchObject({ isRepaired: true, places: undefined });
    });

    it("gets no places that were kept without its title", async () => {
      const { placed } = await openAgain(titled, olderPlaces);
      expect(placed()).toEqual(today(titled));
      expect(placed(choices).placements).toEqual(older);
    });

    it("opens as it was while the rules are the same, and with a broken room by today's rules", async () => {
      const places = createLayoutPlaces().toKeep(inPlaces(titled), titled)!;
      expect((await openAgain(titled, places)).placed()).toEqual(today(titled));
      for (const titleRoom of [null, 5, {}, { side: "left", height: 5 }, { side: "top" }, { side: "top", height: -1 }, { side: "top", height: Number.NaN }, { side: "top", height: 5, other: { height: -1 } }, { side: "top", height: 5, other: null }]) {
        const { read, placed } = await openAgain(titled, { ...places, titleRoom } as never);
        expect(read, JSON.stringify(titleRoom)).toMatchObject({ places: undefined, isRepaired: true });
        expect(placed()).toEqual(today(titled));
      }
    });
  });

  it("arranges the same photos by today's rules when they are added again after Start over, and undoing that brings the old places back", async () => {
    const { opened, placed } = await openAgain(choices, olderPlaces);
    const added = library.map((photo, i) => ({ ...photo, id: `photo-${i + 5}` }));
    const next = { ...choices, photoIds: added.map(({ id }) => id) };
    expect(opened.place(added, next).placements).toEqual(today(choices).placements);
    expect(opened.toKeep(added, next)!.placements).not.toEqual(olderPlaces.placements);
    expect(placed().placements).toEqual(older);
  });

  it("keeps the old places while photos are replaced, also when none of the first ones is left", async () => {
    const { opened } = await openAgain(choices, olderPlaces);
    const photos = [...library, ...library.map((_, i): Photo => ({ id: `photo-${i + 5}`, width: 700 + i * 400, height: 1200 }))];
    let now = choices;
    for (const [i, { id, width, height }] of library.entries()) {
      now = photoReplaced(now, id, `photo-${i + 5}`, width / height);
      expect(opened.place(inPlaces(now, photos), now).placements, `${i + 1} replaced`).toEqual(older);
    }
    expect((await openAgain(now, opened.toKeep(inPlaces(now, photos), now))).opened.place(inPlaces(now, photos), now).placements).toEqual(older);
  });

  it("changes nothing about a collage while the rules are the same", async () => {
    const layouts: Layout[] = [
      { kind: "grid", columns: "auto" }, { kind: "justified", rows: "auto" }, { kind: "masonry", columns: 2 }, { kind: "mosaic", seed: 9 }, { kind: "feature", at: "corner" },
      { kind: "feature", at: "center" }, { kind: "feature", at: "spread", size: -40 }, { kind: "scatter" }, { kind: "honeycomb" }, { kind: "circles" },
    ];
    for (const layout of layouts) {
      const first: CollageChoices = { ...choices, layout, ...photosSwapped(choices, "photo-1", "photo-2") };
      const { opened, placed } = await openAgain(first, createLayoutPlaces().toKeep(inPlaces(first), first));
      expect(placed(), layout.kind).toEqual(today(first));
      // Another swap fits the cells to the photos, as it does before a collage was kept.
      const swapped = { ...first, ...photosSwapped(first, "photo-0", "photo-4") };
      expect(placed(swapped), layout.kind).toEqual(today(swapped));
      expect(placed(), layout.kind).toEqual(today(first));
      expect(opened.toKeep(inPlaces(first), first)!.shapes).toHaveLength(5);
    }
  });

  // Four starts of the random numbers, so that each test is short.
  it.each([11, 12, 13, 14])("finds every photo in its place again after any session, without calling it repaired (%i)", async (start) => {
    let state = start;
    const random = (below: number) => (state = (state * 48271) % 2147483647) % below;
    const layouts: Layout[] = [{ kind: "feature", at: "corner" }, { kind: "feature", at: "center" }, { kind: "mosaic", seed: 3 }, { kind: "masonry", columns: "auto" }, { kind: "justified", rows: "auto" }, { kind: "scatter" }];
    let halfSwaps = 0, reopened = 0, severalLarge = 0;
    for (let session = 0; session < 10; session++) {
      const photos = Array.from({ length: 40 }, (_, i): Photo => ({ id: `photo-${i}`, width: 600 + random(2400), height: 1200 }));
      const shapeOf = (id: string) => photos.find((photo) => photo.id === id)!.width / 1200;
      const count = 2 + random(9);
      let now: CollageChoices = { ...choices, photoIds: photos.slice(0, count).map(({ id }) => id), layout: layouts[random(layouts.length)]! };
      let added = count;
      const steps: string[] = [];
      for (let step = 0; step < 15; step++) {
        const { photoIds, lockedPhotoIds } = now;
        const one = photoIds[random(photoIds.length)]!, other = photoIds[random(photoIds.length)]!;
        const kind = (["swap", "swap", "large", "large", "small", "lock", "replace", "remove", "layout"] as const)[random(9)]!;
        steps.push(`${kind} ${one} ${other}`);
        switch (kind) {
          case "swap": if (one !== other) now = { ...now, ...photosSwapped(now, one, other) }; break;
          case "large": if (!now.largePhotoIds.includes(one)) now = { ...now, layout: layouts[0]!, ...photoMadeLarge(now, one, largeInFront(photoIds, now.largePhotoIds).slice(0, random(3))) }; break;
          case "small": if (now.largePhotoIds.includes(one)) now = { ...now, ...photoMadeSmall(now, one, largeInFront(photoIds, now.largePhotoIds)) }; break;
          case "lock": now = { ...now, lockedPhotoIds: lockedPhotoIds.includes(one) ? lockedPhotoIds.filter((id) => id !== one) : [...lockedPhotoIds, one] }; break;
          case "replace": now = photoReplaced(now, one, `photo-${added++}`, shapeOf(one)); break;
          case "remove": if (photoIds.length > 2) now = withoutPhotos(now, new Set([one])); break;
          case "layout": now = { ...now, layout: layouts[random(layouts.length)]! };
        }
        if (Object.values(now.placesTaken).some((place) => !(place in now.placesTaken))) halfSwaps++;
        const expectSame = (placed: TilePlacements) => {
          if (!isSame([...placed.placements, ...placed.angles, ...placed.photoIds], [...before.placements, ...before.angles, ...before.photoIds])) expect(placed, steps.join(", ")).toEqual(before); // Alone it takes far longer.
        };
        const before = placeLayout(inPlaces(now, photos), collageFrom(now, now.photoIds.length));
        const { opened, read } = await openAgain(now, createLayoutPlaces().toKeep(inPlaces(now, photos), now));
        // Swaps in other layouts can put another photo in front.
        const large = largeInFront(now.photoIds, now.largePhotoIds);
        if (large.length > 1 && now.layout.kind === "feature" && now.photoIds.length >= 6) severalLarge++;
        expect(read, steps.join(", ")).toMatchObject({ choices: { ...now, largePhotoIds: large }, isRepaired: false });
        expectSame(placeLayout(inPlaces(read.choices, photos), collageFrom(read.choices, now.photoIds.length)));
        expectSame(opened.place(inPlaces(read.choices, photos), read.choices));
        reopened++;
      }
    }
    expect(reopened).toBe(150);
    expect(halfSwaps).toBeGreaterThan(10);
    expect(severalLarge).toBeGreaterThan(5);
  });

  it("finds every photo in its old place also where the automatic space was another one", async () => {
    // 30 photos: the usual space was 13 before presets had smaller ones for many photos.
    const photos = Array.from({ length: 30 }, (_, i): Photo => ({ id: `photo-${i}`, width: 900 + ((i * 7) % 5) * 250, height: 1200 }));
    const { spacesFrom: _, cornersFrom: __, ...older } = { ...choices, photoIds: photos.map(({ id }) => id) };
    const asThen = { ...older, gap: 13, spacesFrom: null, cornersFrom: null };
    const made = createLayoutPlaces().toKeep(photos, asThen)!;
    for (const [places, there] of [
      [{ ...made, gap: "auto" }, made.placements],
      // Older rules had everything a little further to the right.
      [{ ...made, gap: "auto", placements: made.placements.map((length, i) => (i % 4 ? length : length + 9)) }, made.placements.map((length, i) => (i % 4 ? length : length + 9))],
      [undefined, made.placements], // Kept before there were places.
    ] as const) {
      const { opened, read } = await openAgain(older as unknown as CollageChoices, places as KeptPlaces | undefined);
      expect(read.isRepaired).toBe(false);
      expect(read.choices).toMatchObject({ gap: 13, spacesFrom: null });
      expect([...opened.place(photos, read.choices).placements]).toEqual(there.map(Math.fround));
      // And in the next visit, by what this one keeps.
      const next = await openAgain(read.choices, opened.toKeep(photos, read.choices));
      expect([...next.opened.place(photos, next.read.choices).placements]).toEqual(there.map(Math.fround));
    }
  });

  it("shows the old places in the preview of the preset that is chosen", async () => {
    const { placed } = await openAgain(choices, olderPlaces);
    expect(placed({ ...choices, gap: gapFor(choices, 5) }).placements).toEqual(older);
  });

  it("keeps the turn of scattered photos", async () => {
    const scattered: CollageChoices = { ...choices, layout: { kind: "scatter" } };
    const { placements, angles } = today(scattered);
    const { placed } = await openAgain(scattered, { ...olderPlaces, layout: scattered.layout, placements: Array.from(placements, (length) => length + 20), angles: Array.from(angles, (angle) => angle / 2) });
    expect(placed().angles).toEqual(angles.map((angle) => angle / 2));
  });

  it("starts Freeform from the old places, and keeps none once something was moved by hand", async () => {
    const { opened } = await openAgain(choices, olderPlaces);
    const editing = createEditing(choices, () => {});
    const freeform = createFreeform(editing, opened, { photos: library, photosOf: () => library, missingIn: () => [], collage: collageFrom(choices, 5), view: { scale: 1, offsetX: 0, offsetY: 0 }, windowWidth: 1000 });
    freeform.start();
    expect(freeform.arrangement).toMatchObject(arrangementFrom(library, older, { width: 2400, height: 1600 }, new Float32Array(5)));
    expect(opened.toKeep(library, editing.choices)).toEqual(olderPlaces);
    freeform.nudge("photo-0", { x: 1, y: 0 }, false);
    expect(opened.toKeep(library, editing.choices)).toBeUndefined();
    freeform.startAgain();
    expect(freeform.arrangement.tiles[0]).toMatchObject({ width: older[2], height: older[3] });
  });

  it("keeps the old places for the next visit while a photo can't be shown", async () => {
    const { opened } = await openAgain(choices, olderPlaces);
    const readable = inPlaces(choices, library.slice(1));
    expect(opened.place(readable, choices)).toEqual(placeLayout(readable, collageFrom(choices, 4)));
    expect(opened.toKeep(readable, { ...choices, corners: 40 })).toEqual(olderPlaces);
    expect(opened.toKeep(readable, { ...choices, ownAdjustments: { "photo-1": { ...noAdjustments, saturation: -100 } } })).toEqual(olderPlaces);
    expect(opened.toKeep(readable, { ...choices, margin: 0 })).toBeUndefined();
  });

  it("opens a collage from before places were kept by today's rules, and one with broken places too", async () => {
    const { read, placed } = await openAgain(choices, undefined);
    expect(read.isRepaired).toBe(false);
    expect(placed()).toEqual(today(choices));
    const { placements, shapes } = olderPlaces;
    for (const broken of [
      null, 5, [], {}, { ...olderPlaces, placements: placements.slice(1) }, { ...olderPlaces, placements: [...placements.slice(1), null] },
      { ...olderPlaces, placements: placements.with(2, -1) }, { ...olderPlaces, placements: placements.with(0, 1e300) }, { ...olderPlaces, placements: "1".repeat(20) },
      { ...olderPlaces, shapes: [...shapes, 1] }, { ...olderPlaces, shapes: { length: 5 } }, { ...olderPlaces, angles: [0, 0, 0, 0, 500] }, { ...olderPlaces, angles: [] },
      { ...olderPlaces, layout: { kind: "spiral" } }, { ...olderPlaces, canvas: { width: 0, height: 5 } }, { ...olderPlaces, gap: "wide" }, { ...olderPlaces, margin: undefined },
    ]) {
      const { read, placed } = await openAgain(choices, broken as never);
      expect(read, JSON.stringify(broken)).toMatchObject({ choices, places: undefined, isRepaired: true });
      expect(placed()).toEqual(today(choices));
    }
  });

  it("works out the same places once, and again when something of them changes", () => {
    const places = createLayoutPlaces();
    let asked = 0;
    // Each layout reads the photos' sizes, and finding the same photos again needn't.
    const photos = library.map(({ id, width, height }): Photo => ({ id, get width() { asked++; return width; }, height }));
    const first = places.place(photos, choices);
    expect(asked).toBeGreaterThan(0);
    asked = 0;
    expect(places.place([...photos], { ...choices })).toEqual(first);
    expect(asked).toBe(0);
    // Whoever changes what it got changes nothing for others.
    first.placements.fill(0);
    expect(places.place(photos, choices).placements).toEqual(today(choices).placements);
    expect(places.place([...photos].reverse(), choices).placements).toEqual(placeLayout([...library].reverse(), collageFrom(choices, 5)).placements);
    expect(places.place(photos, { ...choices, margin: 40 }).placements).toEqual(today({ ...choices, margin: 40 }).placements);
    const wider = library.map((photo, i) => (i === 0 ? { ...photo, width: 3000 } : photo));
    expect(places.place(wider, choices).placements).toEqual(today(choices, wider).placements);
    expect(places.place(photosInPlaces(library, { ...choices, placesTaken: { "photo-0": "photo-2", "photo-2": "photo-0" } }), choices).placements)
      .toEqual(today({ ...choices, placesTaken: { "photo-0": "photo-2", "photo-2": "photo-0" } }).placements);
  });

  it("takes little room with 1,000 photos", () => {
    const photos = Array.from({ length: 1000 }, (_, i): Photo => ({ id: `photo-${i}`, width: 3000 + ((i * 7919) % 2000), height: 2000 + ((i * 104729) % 2500) }));
    for (const layout of [{ kind: "mosaic", seed: 1 }, { kind: "scatter" }] as const) {
      const many: CollageChoices = { ...choices, photoIds: photos.map(({ id }) => id), layout };
      const { length } = JSON.stringify(createLayoutPlaces().toKeep(photos, many));
      expect(length).toBeGreaterThan(20_000);
      expect(length).toBeLessThan(80_000);
    }
  });
});

it("prepares the places in a shape a little at a time, and they are the same ones", () => {
  const places = createLayoutPlaces();
  for (const form of ["heart", "letters"] as const) {
    const shape: CollageChoices = { ...choices, layout: { kind: "shape", form } };
    let now = 0;
    const clock = vi.spyOn(performance, "now").mockImplementation(() => (now += 1));
    let [calls, longest] = [0, 0];
    for (let isDone = false; !isDone; calls++) {
      const before = now;
      isDone = places.prepare(inPlaces(shape), shape);
      longest = Math.max(longest, now - before);
    }
    expect(longest).toBeLessThan(12);
    expect(calls).toBeGreaterThan(10);
    now = 0;
    expect(places.place(inPlaces(shape), shape)).toEqual(today(shape));
    expect(now).toBe(0); // Nothing was left to calculate.
    clock.mockRestore();
  }
  expect(places.prepare(inPlaces(choices), choices)).toBe(true);
});

it("leaves every photo of a shape in its row while the edge around it gets wider and narrower again", () => {
  for (const [count, words] of [[300, "2027"], [300, "MAMA"], [1000, "2027"], [60, "A&B"]] as const) {
    const photos = Array.from({ length: count }, (_, i) => ({ id: `${i}`, width: i % 3 ? 4 : 3, height: i % 3 ? 3 : 4 }));
    const places = createLayoutPlaces(), start: CollageChoices = { ...startingChoices, size: "Post 4:5", photoIds: photos.map(({ id }) => id), layout: { kind: "shape", form: "letters", words, isTall: true, isNeat: true }, margin: 35 };
    /** Where the middles are, as a part of all that the photos take. */
    const seenFrom = (choices: CollageChoices) => {
      const { placements } = places.place(photos, choices), at = (side: number) => photos.map((_, i) => placements[i * 4 + side]!);
      const [x, y, width, height] = [at(0), at(1), at(2), at(3)];
      const [left, top] = [Math.min(...x), Math.min(...y)], [right, bottom] = [Math.max(...x.map((from, i) => from + width[i]!)), Math.max(...y.map((from, i) => from + height[i]!))];
      return photos.map((_, i) => ({ x: (x[i]! + width[i]! / 2 - left) / (right - left), y: (y[i]! + height[i]! / 2 - top) / (bottom - top), width: width[i]! / (right - left) }));
    };
    const before = seenFrom(start);
    let now = start;
    for (const margin of [36, 50, 70, 120, 70]) {
      now = withShapeOrder({ ...now, margin }, now, () => photos);
      seenFrom(now).forEach(({ x, y }, i) => expect(Math.hypot(x - before[i]!.x, y - before[i]!.y), `${words}, ${margin}, photo ${i}`).toBeLessThan(before[i]!.width / 2));
      // The same after it was kept, or with Undo.
      expect(createLayoutPlaces().place(photos, JSON.parse(JSON.stringify(now)) as CollageChoices)).toEqual(places.place(photos, now));
    }
    // The widest gap is what the thinner strokes of the smaller space bear, about as if they were measured there.
    const { rowsFor: _, ...measured } = now.layout as ShapeLayout & { rowsFor: unknown };
    const [kept, exact] = [now.layout as ShapeLayout, measured].map((layout) => mostSpacing({ ...now, layout }, count).gap);
    expect(Math.abs(kept! - exact!)).toBeLessThanOrEqual(1);
    expect(withShapeOrder({ ...now, margin: 35 }, now, () => photos)).toEqual(start); // Nothing of it is left.
    const other = withShapeOrder({ ...now, layout: { ...now.layout, words: "51" } as CollageChoices["layout"] }, now, () => photos);
    expect(other.layout).not.toHaveProperty("rowsFor");
    expect(withShapeOrder({ ...now, size: "Square" }, now, () => photos).layout).not.toHaveProperty("rowsFor");
  }
});
