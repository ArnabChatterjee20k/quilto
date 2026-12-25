import { expect, it } from "vitest";
import { collagePresets, lookOf, photoInTile, placeLayout, wholePhotoPlacement, cornerRadiusOf, outlineOf } from "@quilto/engine";
import type { FaceBox, PhotoCrop } from "@quilto/engine";
import { collageFrom, photosInPlaces, startingChoices, withSwaps } from "../src/collage-choices.ts";
import type { CollageChoices } from "../src/collage-choices.ts";
import { inOneGo, photosCuttingFaces, swapsToShowFaces } from "../src/cut-faces.ts";
import type { PhotosInPlaces, Swap } from "../src/cut-faces.ts";
import { partOfAllowedTime } from "../../../packages/engine/test/timing.ts";

const swapsOf = (...input: Parameters<typeof swapsToShowFaces>) => inOneGo(swapsToShowFaces(...input));

/** A face around a point of a photo that is 1200 wide and 800 high. */
const face = (x: number, y = 0.4, size = 0.14): FaceBox => ({ x: x - size / 2, y: y - size, width: size, height: size * 2 });
const three = [face(0.5), face(1 / 6), face(5 / 6)];

/** One photo in a tile of this size, 100 pixels from the edges of a canvas of 2400 x 1600. */
function isCut(width: number, height: number, faces: readonly FaceBox[], more: { choices?: Partial<CollageChoices>; crop?: PhotoCrop; tiles?: number[]; angles?: number[] } = {}): boolean {
  const { choices, crop = { zoom: 1, faces }, tiles = [], angles = [] } = more;
  const placements = Float32Array.of(100, 100, width, height, ...tiles);
  const others = tiles.length / 4;
  return photosCuttingFaces({
    collage: collageFrom({ ...startingChoices, ...choices }, 1 + others), placements, angles: Float32Array.of(...angles, ...Array(1 + others - angles.length).fill(0)),
    photos: Array(1 + others).fill({ width: 1200, height: 800 }), crops: [crop, ...Array(others).fill(undefined)],
  }).includes(0);
}

it("finds a photo with someone at its side cut off, and none that shows everybody", () => {
  expect(isCut(600, 400, three)).toBe(false);
  expect(isCut(400, 400, three)).toBe(true);
  expect(isCut(400, 400, [three[0]!])).toBe(false);
  expect(isCut(400, 400, [])).toBe(false);
});

it("says nothing about a small part of a face", () => {
  // The outer faces start at 0.097. In a tile of 470 x 400, 0.108 is cut off on each side, and in one of 400 x 400 it is 0.167.
  expect(isCut(500, 400, three)).toBe(false);
  expect(isCut(470, 400, three)).toBe(false);
  expect(isCut(400, 400, three)).toBe(true);
});

it("counts a face that has lost an eye or a half, on any side", () => {
  // Of a face 0.2 wide and high in the middle of a photo, so much is left in a tile that shows from here to the other edge.
  const box: FaceBox = { x: 0.4, y: 0.4, width: 0.2, height: 0.2 };
  const cutBy = (part: number, side: "left" | "right" | "top" | "bottom") => {
    const [width, height] = [600, 400];
    const at = { left: [-(0.4 + 0.2 * part) * width, 0], right: [2400 - (0.6 - 0.2 * part) * width, 0], top: [0, -(0.4 + 0.2 * part) * height], bottom: [0, 1600 - (0.6 - 0.2 * part) * height] }[side];
    return photosCuttingFaces({
      collage: collageFrom({ ...startingChoices, size: { width: 2400, height: 1600, unit: "px" } }, 1), placements: Float32Array.of(at[0]!, at[1]!, width, height), angles: undefined,
      photos: [{ width: 1200, height: 800 }], crops: [{ zoom: 1, faces: [box] }],
    }).length > 0;
  };
  for (const side of ["left", "right", "top", "bottom"] as const) expect([0, 0.1, 0.5, 0.9].map((part) => cutBy(part, side)), side).toEqual([false, false, true, true]);
  for (const side of ["left", "right"] as const) expect([0.2, 0.32].map((part) => cutBy(part, side)), side).toEqual([false, true]); // The eye.
});

it("leaves out people far behind, faces that nobody can recognize, and ones that the photo cuts off itself", () => {
  const behind = face(0.05, 0.4, 0.04);
  expect(isCut(400, 400, [face(0.85), behind])).toBe(false);
  expect(isCut(400, 400, [face(0.85), face(0.05, 0.4, 0.07)])).toBe(true);
  expect(isCut(400, 400, [behind, face(0.95, 0.4, 0.04)])).toBe(true); // Here they are the ones that count.
  expect(isCut(40, 40, three)).toBe(false);
  expect(isCut(120, 120, three)).toBe(true);
  expect(isCut(400, 400, [face(0.5), face(-0.02)])).toBe(false);
});

it("leaves a crop to the person who made it", () => {
  expect(isCut(400, 400, three, { crop: { zoom: 2, x: 0 } })).toBe(false);
});

it("goes by what a frame, round corners, a hexagon and a circle leave of the photo", () => {
  const corner = [face(0.08, 0.17)];
  expect(isCut(600, 400, corner)).toBe(false);
  expect(isCut(600, 400, corner, { choices: { corners: 30 } })).toBe(false);
  for (const kind of ["honeycomb", "circles"] as const) {
    expect(isCut(600, 400, corner, { choices: { layout: { kind } } })).toBe(true);
    expect(isCut(600, 400, [face(0.5)], { choices: { layout: { kind } } })).toBe(false);
  }
  // A frame makes a tall place narrower still.
  const two = [face(0.3), face(0.7)];
  expect(isCut(420, 540, two)).toBe(false);
  expect(isCut(420, 540, two, { choices: { photoStyle: { frame: { kind: "paper", width: 2 } } } })).toBe(false);
  expect(isCut(420, 540, two, { choices: { photoStyle: { frame: { kind: "print", width: 100 } } } })).toBe(true);
});

it("counts a face that lies under another photo, however both are turned", () => {
  const over = [600, 100, 600, 400];
  expect(isCut(600, 400, three, { tiles: over })).toBe(true);
  expect(isCut(600, 400, three, { tiles: [690, 100, 600, 400] })).toBe(false); // Only touches the edge.
  expect(isCut(600, 400, three, { tiles: [350, 480, 600, 400] })).toBe(false); // Lies below the faces.
  // A narrow one whose upper left end is on the face to the right, unless it is turned the other way.
  const bar = [450, 330, 500, 60];
  expect(isCut(600, 400, [three[2]!], { angles: [0, 45], tiles: bar })).toBe(true);
  expect(isCut(600, 400, [three[2]!], { angles: [0, -45], tiles: bar })).toBe(false);
  // A quarter turn makes it 400 wide and 600 high around the middle at 400, 300. The first face to the left is now at the top.
  expect(isCut(600, 400, three, { angles: [90], tiles: [100, 0, 600, 180] })).toBe(true);
  expect(isCut(600, 400, three, { angles: [90], tiles: [0, 100, 170, 400] })).toBe(false);
});

interface TestPhoto {
  readonly id: string;
  readonly width: number;
  readonly height: number;
  readonly faces?: readonly FaceBox[];
}

function placedIn(photos: readonly TestPhoto[], choices: CollageChoices): PhotosInPlaces {
  const byId = new Map(photos.map((photo) => [photo.id, photo]));
  const ordered = choices.photoIds.map((id) => ({ id, width: byId.get(id)!.width, height: byId.get(id)!.height }));
  const collage = collageFrom(choices, photos.length);
  const { photoIds: ids, placements, angles } = placeLayout(photosInPlaces(ordered, choices), collage);
  return { collage, ids, placements, angles, photos: ids.map((id) => byId.get(id)!), crops: ids.map((id) => (byId.get(id)!.faces ? { zoom: 1, faces: byId.get(id)!.faces! } : undefined)) };
}

/** Every fourth photo has three people side by side. */
const photosFor = (count: number): TestPhoto[] => Array.from({ length: count }, (_, i) => {
  if (i % 4 === 1) return { id: `${i}`, width: 1200, height: 800, faces: three };
  return i % 3 === 0 ? { id: `${i}`, width: 900, height: 1200, faces: [{ x: 0.4, y: 0.25, width: 0.2, height: 0.2 }] } : { id: `${i}`, width: 1200, height: 900 };
});

const choicesFor = (photos: readonly TestPhoto[], preset: (typeof collagePresets)[number], size: string): CollageChoices =>
  ({ ...startingChoices, ...lookOf(preset, { ids: photos.map(({ id }) => id), colors: [{ color: [0.5, 0.5, 0.5, 1], share: 1 }] as never }), size, photoIds: photos.map(({ id }) => id) });

const swapped = (choices: CollageChoices, photos: readonly TestPhoto[], staying: readonly string[] = []) =>
  swapsOf(placedIn(photos, choices), new Set(staying), (swaps) => placedIn(photos, withSwaps(choices, swaps, undefined)), () => true);

/** Photos with the middle of a face out of their tile. Goes another way than `photosCuttingFaces`: where all of the photo would be on the canvas. */
function clearlyCut({ collage, ids, photos, placements, angles, crops }: PhotosInPlaces): string[] {
  return ids.filter((id, i) => {
    const placement = photoInTile(placements.subarray(i * 4, i * 4 + 4), angles![i]!, cornerRadiusOf(collage), collage.photoStyle?.frame, outlineOf(collage));
    const crop = crops[i];
    const [, , width] = wholePhotoPlacement({ ...photos[i]!, id, ...(crop && { crop }) }, placement, angles![i]!, outlineOf(collage));
    // Side by side, the ones left and right are in when the tile shows from a sixth to five sixths of the photo.
    return photos[i]!.width === 1200 && crop?.faces?.length === 3 && placement[2] < (width * 4) / 6;
  });
}

for (const size of ["Story 9:16", "Photo 3:2", "Square"])
  it(`misses nobody in any preset, and swaps only make it better: ${size}`, () => {
    let [before, after] = [0, 0];
    for (const count of [5, 12]) {
      const photos = photosFor(count);
      for (const preset of collagePresets) {
        const choices = choicesFor(photos, preset, size);
        const placed = placedIn(photos, choices);
        const found = photosCuttingFaces(placed).map((i) => placed.ids[i]!);
        expect(found, preset.id).toEqual(expect.arrayContaining(clearlyCut(placed)));
        const swaps = swapped(choices, photos);
        const now = placedIn(photos, withSwaps(choices, swaps, undefined));
        const left = photosCuttingFaces(now).length;
        expect(left < found.length || swaps.length === 0, preset.id).toBe(true);
        expect([...now.ids].sort()).toEqual([...placed.ids].sort());
        before += found.length;
        after += left;
      }
    }
    expect(before).toBeGreaterThan(5);
    expect(after).toBeLessThan(before);
  });

it("gives a group a wide place, and leaves photos alone that must stay", () => {
  const photos = [[900, 1200], [1200, 900], [1200, 800], [800, 800], [900, 1200]].map(([width, height], i) => ({ id: `${i}`, width: width!, height: height!, ...(i === 2 && { faces: three }) }));
  const choices = choicesFor(photos, collagePresets.find(({ id }) => id === "snapshots")!, "Story 9:16");
  expect(photosCuttingFaces(placedIn(photos, choices))).toEqual([2]);
  const swaps = swapped(choices, photos);
  expect(swaps).toHaveLength(1);
  expect(swaps[0]).toContain("2");
  expect(photosCuttingFaces(placedIn(photos, withSwaps(choices, swaps, undefined)))).toEqual([]);
  expect(swapped(choices, photos, ["2"])).toEqual([]);
  const others = photos.map(({ id }) => id).filter((id) => id !== "2");
  expect(swapped(choices, photos, others)).toEqual([]);
  for (const id of others) expect(swapped(choices, photos, [id]).flat()).not.toContain(id);
});

it("knows that a strip for a caption cuts off more in one of two places that are as large", () => {
  const faces = [face(0.5, 0.12, 0.06), face(0.5, 0.88, 0.06)];
  const all: PhotosInPlaces = {
    collage: { ...collageFrom(startingChoices, 2), captionStrips: { heights: Float32Array.of(100, 0), sizes: Float32Array.of(0, 0), color: [1, 1, 1, 1] } },
    ids: ["two", "other"], placements: Float32Array.of(0, 0, 600, 400, 700, 0, 600, 400), angles: undefined,
    photos: Array(2).fill({ width: 1200, height: 800 }), crops: [{ zoom: 1, faces }, undefined],
  };
  expect(photosCuttingFaces(all)).toEqual([0]);
  const after = { ...all, ids: ["other", "two"], crops: [undefined, { zoom: 1, faces }] };
  expect(swapsOf(all, new Set(), () => after, () => true)).toEqual([["two", "other"]]);
});

it("refuses a swap after which a photo that must stay has clearly moved or changed its size", () => {
  const photos: TestPhoto[] = [{ id: "group", width: 1200, height: 800, faces: three }, { id: "wide", width: 1200, height: 800 }, { id: "locked", width: 800, height: 800 }];
  const collage = collageFrom(startingChoices, 3);
  const placed = (ids: readonly string[], locked: readonly number[]): PhotosInPlaces => ({
    collage, ids, placements: Float32Array.of(0, 0, 400, 400, 500, 0, 600, 400, ...locked), angles: undefined,
    photos: ids.map((id) => photos.find((photo) => photo.id === id)!), crops: ids.map((id) => (id === "group" ? { zoom: 1, faces: three } : undefined)),
  });
  /** The layout puts the third one there after the swap. */
  const swapWith = (locked: readonly number[], staying = ["locked"]) =>
    swapsOf(placed(["group", "wide", "locked"], [0, 500, 400, 400]), new Set(staying), (swaps) => (swaps[0]!.includes("wide") ? placed(["wide", "group", "locked"], locked) : placed(["group", "wide", "locked"], [0, 500, 400, 400])), () => true);
  expect(swapWith([0, 500, 400, 400])).toEqual([["group", "wide"]]);
  expect(swapWith([20, 520, 400, 400])).toHaveLength(1);
  expect(swapWith([0, 500, 420, 380])).toHaveLength(1);
  for (const far of [[50, 500, 400, 400], [0, 450, 400, 400], [-30, 500, 460, 400], [0, 520, 400, 350]]) {
    expect(swapWith(far)).toEqual([]);
    expect(swapWith(far, [])).toHaveLength(1);
  }
});

it("stops looking when there is no time left", () => {
  const photos = photosFor(12);
  const choices = choicesFor(photos, collagePresets.find(({ id }) => id === "snapshots")!, "Story 9:16");
  let layouts = 0;
  const looks = (most: number) => {
    layouts = 0;
    return swapsOf(placedIn(photos, choices), new Set(), (swaps) => (layouts++, placedIn(photos, withSwaps(choices, swaps, undefined))), () => layouts < most);
  };
  expect([looks(0), layouts]).toEqual([[], 0]);
  looks(3);
  expect(layouts).toBeLessThanOrEqual(3);
});

it("has nothing to swap where all places are alike", () => {
  const photos = photosFor(12);
  const choices = choicesFor(photos, collagePresets.find(({ id }) => id === "beehive")!, "Story 9:16");
  expect(photosCuttingFaces(placedIn(photos, choices))).toHaveLength(3);
  expect(swapped(choices, photos)).toEqual([]);
});

it("swaps one after the other, in a layout and in Freeform", () => {
  const swaps: Swap[] = [["a", "b"], ["a", "c"]];
  const choices = { ...startingChoices, photoIds: ["a", "b", "c", "d"] };
  expect(withSwaps(choices, swaps, undefined).photoIds).toEqual(["b", "c", "a", "d"]);
  const tiles = ["a", "b", "c", "d"].map((photoId, i) => ({ photoId, x: i, y: 0, width: 0.1, height: 0.1, angle: i }));
  const after = withSwaps({ ...choices, isFreeform: true }, swaps, { tiles } as never);
  expect(after.photoIds).toBe(choices.photoIds);
  expect(after.arrangement!.tiles.map(({ photoId, x, angle }) => [photoId, x, angle])).toEqual([["b", 0, 0], ["c", 1, 1], ["a", 2, 2], ["d", 3, 3]]);
});

it.each(["beehive", "classic", "photo-pile"])("looks at 1,000 photos in no time: %s", (id) => {
  const photos = photosFor(1000);
  const placed = placedIn(photos, choicesFor(photos, collagePresets.find((preset) => preset.id === id)!, "Story 9:16"));
  photosCuttingFaces(placed);
  expect(partOfAllowedTime(7, 15, () => photosCuttingFaces(placed))).toBeLessThan(1);
}, 60_000);

it("finds swaps among 1,000 photos that lie on top of each other in a moment", () => {
  const photos = photosFor(1000);
  const choices = choicesFor(photos, collagePresets.find(({ id }) => id === "photo-pile")!, "Story 9:16");
  const placed = placedIn(photos, choices);
  // So wide that no place shows both people.
  const wide = { photos: placed.photos.map(() => ({ width: 3000, height: 600 })), crops: placed.crops.map(() => ({ zoom: 1, faces: [face(0.1, 0.6, 0.12), face(0.9, 0.6, 0.12)] })) };
  const all = { ...placed, ...wide };
  expect(photosCuttingFaces(all).length).toBeGreaterThan(500);
  expect(partOfAllowedTime(1000, 1, () => {
    const end = performance.now() + 100;
    swapsOf(all, new Set(), () => all, () => performance.now() < end);
  })).toBeLessThan(1);
}, 60_000);
