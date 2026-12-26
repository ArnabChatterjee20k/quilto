import { afterEach, expect, it, vi } from "vitest";
import { arrangementFrom, placeTiles } from "@quilto/engine";
import type { FaceBox, Photo } from "@quilto/engine";
import { collageFrom, startingChoices, withoutPhotos } from "../src/collage-choices.ts";
import { createEditing } from "../src/editing.ts";
import { createShowEverybody } from "../src/everybody.ts";
import { createFreeform } from "../src/freeform.ts";
import { createLayoutPlaces } from "../src/layout-places.ts";
import type { PhotoLibrary } from "../src/photo-library.ts";

afterEach(() => {
  vi.restoreAllMocks();
});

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
    photosOf: ({ photoIds }) => photosOf(photoIds), missingIn: () => [],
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

it("shows everybody among hundreds of photos also when Shuffle has no time left, but not among a thousand", () => {
  for (const [count, isFound] of [[130, true], [300, true], [1000, false]] as const) {
    // Three people side by side in some photos, and all shapes mixed, so some of them don't have a wide place.
    const many: Photo[] = Array.from({ length: count }, (_, i) => ({ id: `${i}`, width: [1200, 800, 1000, 1500, 600][i % 5]!, height: [800, 1200, 1000, 700, 1200][i % 5]! }));
    const choices = { ...startingChoices, photoIds: many.map(({ id }) => id), layout: { kind: "scatter" } } as const;
    let now = 0;
    vi.spyOn(performance, "now").mockImplementation(() => (now += 0.5));
    const { showEverybody } = createShowEverybody(createLayoutPlaces(), undefined as never, { photosOf: (ids) => ids.map((id) => many[Number(id)]!) } as Partial<PhotoLibrary> as PhotoLibrary, (id) => (Number(id) % 6 === 0 ? { zoom: 1, faces: [face(0.5), face(1 / 6), face(5 / 6)] } : undefined));
    expect(showEverybody(choices, -1) !== choices, `${count} photos`).toBe(isFound);
    vi.restoreAllMocks();
  }
});

it("begins no try among many photos that would probably hold up the page for too long", () => {
  const many: Photo[] = Array.from({ length: 400 }, (_, i) => ({ id: `${i}`, width: [1200, 800, 1000, 1500, 600][i % 5]!, height: [800, 1200, 1000, 700, 1200][i % 5]! }));
  const choices = { ...startingChoices, photoIds: many.map(({ id }) => id), layout: { kind: "scatter" } } as const;
  let [now, looks] = [0, 0];
  vi.spyOn(performance, "now").mockImplementation(() => now);
  // Placing them takes 16 ms each time, so the third one would end after 48.
  const photosOf = () => (looks++, (now += 16), many);
  const { showEverybody } = createShowEverybody(createLayoutPlaces(), undefined as never, { photosOf } as Partial<PhotoLibrary> as PhotoLibrary, (id) => (Number(id) % 6 === 0 ? { zoom: 1, faces: [face(0.5), face(1 / 6), face(5 / 6)] } : undefined));
  showEverybody(choices, 40);
  expect(looks).toBe(2);
  [now, looks] = [0, 0];
  showEverybody(choices); // Whoever asked for it has more time.
  expect(looks).toBeGreaterThan(3);
});

/** 40 photos in a grid. The clock only moves when it looks where the photos are, by a twentieth of a millisecond for each. */
function inGrid(faces: readonly FaceBox[]) {
  const many: Photo[] = Array.from({ length: 40 }, (_, i) => ({ id: `${i}`, width: [1200, 800, 1000][i % 3]!, height: [800, 1200, 1000][i % 3]! }));
  const choices = { ...startingChoices, photoIds: many.map(({ id }) => id), layout: { kind: "grid", columns: "auto" } } as const;
  const clock = { now: 0, longest: 0, partFrom: 0 };
  vi.spyOn(performance, "now").mockImplementation(() => clock.now);
  const { layoutForEverybody } = createShowEverybody(createLayoutPlaces(), undefined as never, { photosOf: () => many } as Partial<PhotoLibrary> as PhotoLibrary, () => {
    clock.now += 0.05;
    clock.longest = Math.max(clock.longest, clock.now - clock.partFrom);
    return { zoom: 1, faces };
  });
  /** How often something else had its turn. */
  let turns = 0;
  const timer = setInterval(() => {
    turns++;
    clock.partFrom = clock.now;
  });
  const look = (isWanted = () => true) => layoutForEverybody(choices, isWanted).finally(() => clearInterval(timer));
  return { look, clock, turns: () => turns };
}

it("looks for another layout in short parts, and for as long as it did in one go", async () => {
  // At opposite edges, so that nobody can be shown but in a photo's own shape.
  const { look, clock, turns } = inGrid([{ x: 0, y: 0, width: 0.2, height: 0.2 }, { x: 0.8, y: 0.8, width: 0.2, height: 0.2 }]);
  expect(await look()).toBeUndefined();
  expect(turns()).toBeGreaterThan(3);
  expect(clock.longest).toBeLessThan(20);
  expect(clock.now).toBeGreaterThan(50);
  expect(clock.now).toBeLessThan(420);
});

it("finds a layout, and stops once nobody wants one", async () => {
  expect(await inGrid([face(0.5)]).look()).toMatchObject({ layout: { kind: "justified" } });
  const { look, clock } = inGrid([{ x: 0, y: 0, width: 0.2, height: 0.2 }, { x: 0.8, y: 0.8, width: 0.2, height: 0.2 }]);
  expect(await look(() => false)).toBeUndefined();
  expect(clock.now).toBeLessThan(20);
});

/** Rows of photos with someone in each, and some photos moved by hand. */
function groupByHand(count: number, moved: readonly number[], seed: number) {
  let last = seed;
  const random = () => (last = (last * 48271) % 2147483647) / 2147483647;
  const group: Photo[] = Array.from({ length: count }, (_, i) => ({ id: `${i}`, width: [1500, 1000, 1333][i % 3]!, height: [1000, 1500, 1000][i % 3]! }));
  const photosOf = (ids: readonly string[]) => ids.map((id) => group[Number(id)]!);
  const editing = createEditing({ ...startingChoices, photoIds: group.map(({ id }) => id) }, () => {});
  const places = createLayoutPlaces();
  const freeformWith = (missingIn: Parameters<typeof createFreeform>[2]["missingIn"]) => createFreeform(editing, places, {
    photos: group, photosOf: ({ photoIds }) => photosOf(photoIds), missingIn, collage: collageFrom(editing.choices, count), view: { scale: 1, offsetX: 0, offsetY: 0 }, windowWidth: 1200,
  });
  const usual = freeformWith(() => []);
  const { missingIn } = createShowEverybody(places, usual, { photosOf } as Partial<PhotoLibrary> as PhotoLibrary, () => ({ zoom: 1, faces: [face(0.35), face(0.65)] }));
  usual.start();
  const { arrangement } = usual;
  editing.change("Move", { arrangement: { ...arrangement, tiles: arrangement.tiles.map((tile, i) => (moved.includes(i) ? { ...tile, x: tile.x + (random() - 0.5) * tile.width, y: tile.y + (random() - 0.5) * tile.height } : tile)) } });
  return { choices: editing.choices, usual, careful: freeformWith(missingIn), missingIn };
}

it("covers fewer faces after a change of size in Freeform, and never more", () => {
  let [covered, still] = [0, 0];
  for (let seed = 1; seed <= 60; seed++) {
    const { choices, usual, careful, missingIn } = groupByHand(12, [0, 6, 7], seed);
    const after = { ...choices, size: ["Square", "Post 4:5", "A4 print"][seed % 3]! };
    const known = missingIn(choices, choices.arrangement!);
    const [without, now] = [usual, careful].map((freeform) => missingIn(after, freeform.arrangementIn(choices, after)!).filter((id) => !known.includes(id)).length) as [number, number];
    expect(now, `${seed}`).toBeLessThanOrEqual(without);
    [covered, still] = [covered + without, still + now];
  }
  expect(covered).toBeGreaterThan(10);
  expect(still).toBeLessThan(covered / 2);
});
