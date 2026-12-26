import { afterEach, expect, it, vi } from "vitest";
import { areaForPhotos, arrangementFrom, collagePresets, lookOf, placeLayout, placeTiles } from "@quilto/engine";
import type { FaceBox, Photo } from "@quilto/engine";
import { collageFrom, startingChoices, withoutPhotos } from "../src/collage-choices.ts";
import type { CollageChoices } from "../src/collage-choices.ts";
import { peopleCutIn } from "../src/cut-faces.ts";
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

/** Few photos with a preset chosen for them, and who is cut in them, before and after they are fitted. */
function chosen(presetId: string, size: string, shown: readonly Portrait[], changed: Partial<CollageChoices> = {}) {
  const count = shown.length;
  const few: Photo[] = shown.map(([width, height], i) => ({ id: `${i}`, width, height }));
  const ids = few.map(({ id }) => id);
  const choices: CollageChoices = { ...startingChoices, ...lookOf(collagePresets.find(({ id }) => id === presetId)!, { ids, colors: [] }), size, photoIds: ids, ...changed };
  const crops = shown.map(([, , ...faces]) => ({ zoom: 1, faces }));
  const { fitted } = createShowEverybody(createLayoutPlaces(), undefined as never, { photosOf: () => few } as Partial<PhotoLibrary> as PhotoLibrary, (id) => crops[Number(id)]);
  const lostIn = (layout: CollageChoices["layout"]) => {
    const collage = collageFrom({ ...choices, layout }, count);
    const placed = { collage, photos: few, crops, ...placeLayout(few.map((photo, i) => ({ ...photo, crop: crops[i]! })), collage) };
    return peopleCutIn(placed);
  };
  const layout = fitted(choices);
  return { before: lostIn(choices.layout), after: lostIn(layout), lostIn, layout, choices, few };
}
const nobody = { missing: 0, cut: 0, withoutHair: 0 };
/** Its size, and the faces in it. */
type Portrait = readonly [width: number, height: number, ...faces: FaceBox[]];
const portraits: readonly Portrait[] = [
  [900, 1200, { x: 0.29, y: 0.2, width: 0.42, height: 0.4 }], [800, 1200, { x: 0.37, y: 0.2, width: 0.26, height: 0.21 }], [900, 1200, { x: 0.41, y: 0.11, width: 0.14, height: 0.13 }],
  [900, 1200, { x: 0.24, y: 0.28, width: 0.22, height: 0.2 }, { x: 0.56, y: 0.24, width: 0.22, height: 0.2 }],
];
const sideBySide = (count: number): Portrait[] => Array.from({ length: count }, () => [1200, 800, face(0.5), face(1 / 6), face(5 / 6)]);

it("leaves a little room around four upright portraits when a preset would cut them, as much at both sides", () => {
  for (const id of ["our-day", "taped-up", "sunday-lunch"]) {
    const { before, after, layout, choices, few } = chosen(id, "Photo 3:2", portraits);
    expect(before.missing + before.withoutHair, id).toBeGreaterThan(0);
    expect(after, id).toEqual(nobody);
    const { fit } = layout as { fit: { width: number; height: number } };
    expect(fit.width * fit.height, id).toBeGreaterThanOrEqual(0.85);
    const collage = collageFrom({ ...choices, layout }, 4), area = areaForPhotos(collage);
    const { placements } = placeLayout(few, collage);
    for (const [at, start, room, part] of [[0, area.x, area.width, fit.width], [1, area.y, area.height, fit.height]] as const) {
      const first = Math.min(...few.map((_, i) => placements[i * 4 + at]!)), last = Math.max(...few.map((_, i) => placements[i * 4 + at]! + placements[i * 4 + at + 2]!));
      expect(first - start, id).toBeCloseTo(start + room - last, 1);
      expect(last - first, id).toBeCloseTo(room * part, 1);
    }
  }
});

const closer: readonly Portrait[] = [
  [900, 1200, { x: 0.24, y: 0.25, width: 0.52, height: 0.55 }], [800, 1200, { x: 0.195, y: 0.34, width: 0.27, height: 0.24 }, { x: 0.535, y: 0.29, width: 0.27, height: 0.24 }],
  [900, 1200, { x: 0.38, y: 0.29, width: 0.24, height: 0.25 }], [900, 1200, { x: 0.195, y: 0.34, width: 0.27, height: 0.26 }, { x: 0.535, y: 0.29, width: 0.27, height: 0.26 }],
];

it("shows a single photo whole, with as much room beside it as that takes", () => {
  for (const id of ["our-day", "taped-up", "sunday-lunch"]) {
    const { before, after, layout } = chosen(id, "Photo 3:2", closer.slice(0, 1));
    expect([before, after], id).toEqual([{ missing: 0, cut: 1, withoutHair: 1 }, nobody]);
    expect((layout as { fit: { width: number } }).fit.width, id).toBeGreaterThanOrEqual(0.6);
  }
  expect(chosen("our-day", "Square", closer.slice(0, 1)).before).toEqual(nobody); // There it needs none.
});

it("counts everybody in a photo, and a whole face for more than hair", () => {
  for (const id of ["our-day", "taped-up", "sunday-lunch"]) {
    const { before, after } = chosen(id, "Photo 3:2", closer);
    expect(before.missing, id).toBe(2); // Each in a photo that shows somebody else.
    expect([after.missing, after.cut], id).toEqual([0, id === "taped-up" ? 1 : 0]); // Its wider frame still takes the edge of the largest face.
    expect(after.withoutHair, id).toBeLessThanOrEqual(1);
  }
});

it("never leaves so much room that a collage looks unfinished, also when somebody stays cut", () => {
  for (const { id } of collagePresets) for (const size of ["Photo 3:2", "Square", "Story 9:16"]) for (const shown of [sideBySide(4), [...portraits, ...sideBySide(5)]]) {
    const { before, after, layout } = chosen(id, size, shown);
    expect(after.missing, id).toBeLessThanOrEqual(before.missing);
    if (after.missing === before.missing) expect(after.cut, id).toBeLessThanOrEqual(before.cut);
    const { fit } = layout as { fit?: { width: number; height: number } };
    if (fit) expect(fit.width * fit.height, `${id} ${size}`).toBeGreaterThanOrEqual(0.8);
  }
});

it("takes no more room than it needs: with less, somebody would lose more", () => {
  const weight = ({ missing, cut, withoutHair }: typeof nobody) => (missing * 1000 + cut) * 1000 + withoutHair;
  let fitted = 0;
  for (const { id } of collagePresets) for (const size of ["Photo 3:2", "Square", "Story 9:16"]) for (const shown of [closer.slice(0, 1), closer, sideBySide(4)]) {
    const { lostIn, layout } = chosen(id, size, shown);
    const { fit } = layout as { fit?: { width: number; height: number } };
    if (!fit) continue;
    fitted++;
    for (const part of [0.95, 0.9, 0.85, 0.8, 0.75, 0.7, 0.65].filter((part) => part > fit.width * fit.height)) for (const [width, height] of [[part, 1], [1, part]])
      expect(weight(lostIn({ ...layout, fit: { ...fit, width, height } } as never)), `${id} ${size}`).toBeGreaterThan(weight(lostIn(layout)));
  }
  expect(fitted).toBeGreaterThan(20);
});

it("leaves the layout alone when nobody is cut, with many photos, without a margin, in Freeform, and with places of a fixed form", () => {
  const same = (...input: Parameters<typeof chosen>) => {
    const { layout, choices } = chosen(...input);
    expect(layout, input[0]).toBe(choices.layout);
  };
  same("our-day", "Photo 3:2", Array(4).fill(portraits[1]));
  same("our-day", "Photo 3:2", portraits.map(([width, height]) => [width, height]));
  same("sunday-lunch", "Square", sideBySide(10));
  for (const id of ["classic", "party", "baby", "sweetheart"]) same(id, "Square", sideBySide(4));
  same("our-day", "Photo 3:2", portraits, { isFreeform: true });
});

it("works out each fit once, though the previews ask for all of theirs in every frame, and none where nobody is", () => {
  const few: Photo[] = portraits.map(([width, height], i) => ({ id: `${i}`, width, height })), ids = few.map(({ id }) => id);
  const places = createLayoutPlaces(), place = vi.spyOn(places, "place");
  let isAnybody = true;
  const { fitted } = createShowEverybody(places, undefined as never, { photosOf: () => few } as Partial<PhotoLibrary> as PhotoLibrary, (id) => (isAnybody ? { zoom: 1, faces: portraits[Number(id)]!.slice(2) as FaceBox[] } : undefined));
  const all = ["our-day", "taped-up", "sunday-lunch"].map((id): CollageChoices => ({ ...startingChoices, ...lookOf(collagePresets.find((preset) => preset.id === id)!, { ids, colors: [] }), photoIds: ids }));
  const first = all.map((choices) => fitted(choices));
  expect(place).toHaveBeenCalled();
  place.mockClear();
  expect(all.map((choices) => fitted({ ...choices }))).toEqual(first);
  expect(place).not.toHaveBeenCalled(); // It would undo what `prepare` has done so far of a layout that takes several frames.
  isAnybody = false;
  expect(all.map((choices) => fitted(choices))).toEqual(all.map(({ layout }) => layout));
  expect(place).not.toHaveBeenCalled();
  isAnybody = true;
  fitted({ ...all[0]!, margin: all[0]!.margin + 20 });
  expect(place).toHaveBeenCalled();
});
