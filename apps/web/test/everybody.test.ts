import { expect, it, vi } from "vitest";
import { arrangementFrom, placeTiles } from "@quilto/engine";
import type { FaceBox, Photo } from "@quilto/engine";
import { collageFrom, startingChoices, withoutPhotos } from "../src/collage-choices.ts";
import { createEditing } from "../src/editing.ts";
import { createShowEverybody } from "../src/everybody.ts";
import { createFreeform } from "../src/freeform.ts";
import { createLayoutPlaces } from "../src/layout-places.ts";
import type { PhotoLibrary } from "../src/photo-library.ts";

const face = (x: number): FaceBox => ({ x: x - 0.07, y: 0.26, width: 0.14, height: 0.28 });
/** The first one shows three people side by side. */
const photos: Photo[] = [[1200, 800], [800, 800], [900, 900], [700, 700]].map(([width, height], i) => ({ id: `${i}`, width: width!, height: height! }));

/** In Freeform, with the group in a square place and the second photo in a wide one. */
function start(photoIds: readonly string[]) {
  const editing = createEditing({ ...startingChoices, photoIds }, () => {});
  const listed = new Map<readonly string[], readonly Photo[]>();
  const photosOf = (ids: readonly string[]) => {
    if (!listed.has(ids)) listed.set(ids, ids.map((id) => photos.find((photo) => photo.id === id)!));
    return listed.get(ids)!;
  };
  const places = createLayoutPlaces();
  const freeform = createFreeform(editing, places, {
    get photos() {
      return photosOf(editing.choices.photoIds);
    },
    photosOf: ({ photoIds }) => photosOf(photoIds),
    get collage() {
      return collageFrom(editing.choices, editing.choices.photoIds.length);
    },
    view: { scale: 1, offsetX: 0, offsetY: 0 }, windowWidth: 1200,
  });
  freeform.start();
  // Clear of the middle, where an added photo goes.
  const tiles = [[100, 100, 400, 400], [1650, 80, 690, 460], [100, 1000, 400, 400]];
  const { canvas } = collageFrom(editing.choices, photoIds.length);
  const arrangement = arrangementFrom(photosOf(photoIds), Float32Array.from(photoIds.flatMap((id) => tiles[Number(id)]!)), canvas, undefined, "rectangle");
  editing.change("Move", { arrangement });
  const { showEverybody } = createShowEverybody(places, freeform, { photosOf } as Partial<PhotoLibrary> as PhotoLibrary, (id) => (id === "0" ? { zoom: 1, faces: [face(0.5), face(1 / 6), face(5 / 6)] } : undefined));
  const show = (mostMs?: number) => {
    const choices = showEverybody(editing.choices, mostMs);
    if (choices !== editing.choices) editing.change("Show everybody", choices);
    return editing.choices.arrangement!.tiles;
  };
  const placeOf = (id: string) => {
    const { photoIds, placements } = placeTiles(freeform.arrangement, collageFrom(editing.choices, 1).canvas);
    return [...placements.subarray(photoIds.indexOf(id) * 4, photoIds.indexOf(id) * 4 + 4)];
  };
  return { editing, show, placeOf };
}

it("trades places in Freeform", () => {
  const { show, placeOf } = start(["0", "1", "2"]);
  const wide = placeOf("1");
  show();
  expect(placeOf("0")).toEqual(wide);
});

it("trades places when no time is left, but not for longer than usual", () => {
  for (const [msForEach, isFound] of [[5, true], [200, false]] as const) {
    const { show, placeOf } = start(["0", "1", "2"]);
    const [narrow, wide] = [placeOf("0"), placeOf("1")];
    let now = 0;
    const clock = vi.spyOn(performance, "now").mockImplementation(() => (now += msForEach));
    show(-1);
    clock.mockRestore();
    expect(placeOf("0")).toEqual(isFound ? wide : narrow);
  }
});

it("does the same after a photo was removed and after another was added", () => {
  const { editing, show, placeOf } = start(["0", "1", "2"]);
  const wide = placeOf("1");
  editing.change("Remove photo", withoutPhotos(editing.choices, new Set(["2"])));
  expect(show().map(({ photoId }) => photoId).sort()).toEqual(["0", "1"]);
  expect(placeOf("0")).toEqual(wide);

  editing.undo();
  editing.undo();
  editing.change("Add photo", { photoIds: [...editing.choices.photoIds, "3"] });
  expect(show().map(({ photoId }) => photoId).sort()).toEqual(["0", "1", "2", "3"]);
  expect(placeOf("0")).toEqual(wide);
});
