import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FLOATS_PER_TINT, photomosaicGrid, photoZoomLimits } from "@quilto/engine";
import type { FaceBox, Photo, PhotoCrop, PhotomosaicLayout, Thumbnail } from "@quilto/engine";
import { collageFrom, cornersFor, drawnLayout, gapFor, mostSpacing, photoReplaced, startingChoices, withoutPhotos, withSpacesFor } from "../src/collage-choices.ts";
import type { CollageChoices } from "../src/collage-choices.ts";
import { KEPT_FORMAT, placesWithout, readCollage } from "../src/kept-collage.ts";
import { packCollage, unpackCollage } from "../src/kept-files.ts";
import { createLayoutPlaces } from "../src/layout-places.ts";
import { createPhotomosaics, cutByShape, formedPhotoId, photoToForm, showsFaceWhole } from "../src/photomosaics.ts";
import type { PhotomosaicAnswer, PhotomosaicRequest } from "../src/photomosaic-worker.ts";

const library = Array.from({ length: 40 }, (_, i): Photo => ({ id: `photo-${i}`, width: 1200, height: 900 }));
const layout: PhotomosaicLayout = { kind: "photomosaic", photoId: "photo-3", seed: 1, likeness: 0.25, gap: 0, corners: 0, lockedAt: {} };
const choices: CollageChoices = { ...startingChoices, photoIds: library.map(({ id }) => id), layout };
const sample: Thumbnail = { width: 1, height: 1, pixels: new Uint8ClampedArray([90, 90, 90, 255]) };
const photosIn = ({ photoIds }: CollageChoices) => photoIds.map((id) => library.find((photo) => photo.id === id)!);

/** Answers when told to. Without a mosaic from before, each request gets the photos one place further on. */
class HeldWorker {
  addEventListener() {}
  static all: HeldWorker[] = [];
  requests: PhotomosaicRequest[] = [];
  onmessage: ((event: { data: PhotomosaicAnswer | null }) => void) | undefined;
  onerror: ((event: { message: string }) => void) | undefined;
  constructor() {
    HeldWorker.all.push(this);
  }
  postMessage(request: PhotomosaicRequest): void {
    this.requests.push(request);
  }
  terminate(): void {}
  answer(): void {
    const { photoIds, grid, before, lockedCells } = this.requests.at(-1)!;
    const count = grid.columns * grid.rows;
    const found = before?.map((photo) => Math.max(0, photo)) ?? Int32Array.from({ length: count }, (_, cell) => (cell + this.requests.length) % photoIds.length);
    for (const [photo, cell] of lockedCells) found[cell] = photo;
    this.onmessage!({ data: { cells: found, photoColors: new Float32Array(photoIds.length * 3).fill(0.4), cellColors: new Float32Array(count * 3).fill(0.6) } });
  }
}

type Known = Partial<Pick<Parameters<typeof createPhotomosaics>[0], "findFacesFirst" | "facesOf"> & { alikeTo: (id: string) => ReadonlySet<string> | undefined }>;

function open(cropOf: (id: string) => PhotoCrop | undefined = () => undefined, { findFacesFirst = () => undefined, facesOf = () => undefined, alikeTo = () => undefined }: Known = {}) {
  const onMade = vi.fn();
  const files = new Map(library.map(({ id }) => [id, new File([], id)]));
  const mosaics = createPhotomosaics({ fileOf: (id) => files.get(id)!, pictureOf: () => ({ sample }), findFacesFirst, facesOf }, cropOf, alikeTo, onMade);
  const make = (now: CollageChoices) => mosaics.make(photosIn(now), now);
  return { mosaics, onMade, make, place: (now: CollageChoices) => mosaics.place(photosIn(now), now), worker: () => HeldWorker.all.at(-1)! };
}

beforeEach(() => {
  HeldWorker.all = [];
  vi.stubGlobal("Worker", HeldWorker);
});
afterEach(() => vi.unstubAllGlobals());

describe("photomosaics", () => {
  it("are made once, and moving the slider or the spacing makes nothing again", () => {
    const { make, place, worker, onMade } = open();
    expect(make(choices)).toBe(false);
    expect(place(choices)).toBeUndefined();
    expect(make(choices)).toBe(false);
    worker().answer();
    expect(onMade).toHaveBeenCalledOnce();
    expect(make(choices)).toBe(true);
    const tiles = place(choices)!;
    const more = { ...choices, layout: { ...layout, likeness: 1, gap: 2, corners: 4 } };
    expect(make(more)).toBe(true);
    expect(place(more)!.photoIds).toEqual(tiles.photoIds);
    expect(place(more)!.tints).not.toEqual(tiles.tints);
    expect(tiles.tints).toHaveLength(tiles.photoIds.length * FLOATS_PER_TINT);
    expect(worker().requests).toHaveLength(1);
  });

  it("only make the last one that was asked for while another was being made, and remember the ones before for undo", () => {
    const { make, worker } = open();
    const formedBy = (photoId: string) => ({ ...choices, layout: { ...layout, photoId } });
    for (const id of ["photo-1", "photo-2", "photo-4", "photo-5"]) make(formedBy(id));
    worker().answer();
    worker().answer();
    expect(worker().requests.map(({ formed }) => formed.photoId)).toEqual(["photo-1", "photo-5"]);
    expect(make(formedBy("photo-1"))).toBe(true);
    expect(worker().requests.map(({ newSamples }) => newSamples.size)).toEqual([40, 0]);
  });

  it("are there for Redo when they were undone while they were being made, and don't take the place of the one before", () => {
    const { make, place, worker } = open();
    const [first, second] = ["photo-1", "photo-2"].map((photoId) => ({ ...choices, layout: { ...layout, photoId } })) as [CollageChoices, CollageChoices];
    make(first);
    worker().answer();
    const before = place(first)!;
    expect(make(second)).toBe(false);
    expect(make(first)).toBe(true); // Undo.
    worker().answer();
    expect(make(first)).toBe(true);
    expect(place(first)).toEqual(before);
    expect(make(second)).toBe(true);
    expect(place(second)!.photoIds).not.toEqual(before.photoIds);
    expect(worker().requests).toHaveLength(2);
  });

  it("look like the last one until they are made, without photos that are gone", () => {
    const { make, place, worker } = open();
    make(choices);
    worker().answer();
    const before = place(choices)!;
    const fewer = { ...choices, photoIds: choices.photoIds.slice(1) };
    expect(make(fewer)).toBe(false);
    const meanwhile = place(fewer)!;
    expect(meanwhile.photoIds).not.toContain("photo-0");
    expect(meanwhile.photoIds.filter((id, i) => id === before.photoIds[i]).length).toBe(before.photoIds.filter((id) => id !== "photo-0").length);
    const upright = { ...choices, size: "Story 9:16" };
    expect(make(upright)).toBe(false);
    const { columns, rows } = photomosaicGrid(40, { width: 1080, height: 1920 });
    expect(place(upright)!.photoIds.length).toBeGreaterThan(2300);
    expect(Math.abs(place(upright)!.photoIds.length - columns * rows)).toBeLessThan(200);
  });

  it("stay as they are when a photo is locked where it is, and go by the lock afterwards", () => {
    const { mosaics, make, place, worker } = open();
    make(choices);
    worker().answer();
    const { photoIds, placements } = place(choices)!;
    const columns = photoIds.findIndex((_, i) => placements[i * 4 + 1] !== placements[1]);
    const rows = photoIds.length / columns;
    const cell = 5 * columns + 7;
    const locked = { ...choices, lockedPhotoIds: [photoIds[cell]!], layout: { ...layout, lockedAt: { [photoIds[cell]!]: { x: 7.5 / columns, y: 5.5 / rows } } } };
    expect(make(locked)).toBe(true);
    expect(mosaics.lockedCell(photosIn(locked), locked, photoIds[cell]!)).toBe(cell);
    const other = { ...locked, layout: { ...locked.layout, seed: 2 } };
    expect(make(other)).toBe(false);
    worker().answer();
    expect(place(other)!.photoIds[cell]).toBe(photoIds[cell]);
  });

  it("don't depend on the order of the photos, and start from the last one when a few are added or removed", () => {
    const { make, place, worker } = open();
    make(choices);
    worker().answer();
    const tiles = place(choices)!;
    const reversed = { ...choices, photoIds: [...choices.photoIds].reverse() };
    expect(make(reversed)).toBe(true);
    expect(place(reversed)).toEqual(tiles);
    const fewer = { ...reversed, photoIds: reversed.photoIds.filter((id) => id !== "photo-7") };
    make(fewer);
    const { before, photoIds } = worker().requests[1]!;
    expect([...before!].map((photo) => photoIds[photo] ?? "photo-7")).toEqual(tiles.photoIds);
    worker().answer();
    for (const changed of [{ photoIds: fewer.photoIds.slice(0, 20) }, { layout: { ...layout, seed: 2 } }, { layout: { ...layout, photoId: "photo-9" } }]) {
      make({ ...fewer, ...changed });
      expect(worker().requests.at(-1)!.before).toBeUndefined();
      worker().answer();
    }
  });

  it("know which photos look alike when they are made, and don't change when more is known", () => {
    const alike = new Map([["photo-4", new Set(["photo-5", "photo-gone"])], ["photo-5", new Set(["photo-4"])]]);
    const { make, worker } = open(undefined, { alikeTo: (id) => alike.get(id) });
    make(choices);
    const { photoIds, alike: sent } = worker().requests[0]!;
    expect(sent.flatMap((others, i) => (others ? [[photoIds[i], [...others].map((other) => photoIds[other])]] : []))).toEqual([["photo-4", ["photo-5"]], ["photo-5", ["photo-4"]]]);
    worker().answer();
    alike.set("photo-8", new Set(["photo-9"]));
    expect(make(choices)).toBe(true);
    expect(worker().requests).toHaveLength(1);
  });

  it("come back exactly as they were however far back, also when more is known by then, and chosen anew they go by all that is known", () => {
    const alike = new Map<string, ReadonlySet<string>>();
    const alikeTo = (id: string) => alike.get(id);
    const { mosaics, make, place, worker } = open(undefined, { alikeTo });
    const madeNow = (now: CollageChoices) => {
      expect(make(now)).toBe(false);
      worker().answer();
      return place(now)!;
    };
    const fewer = { ...choices, photoIds: choices.photoIds.slice(2) };
    const steps = [choices, fewer, ...Array.from({ length: 40 }, (_, i): CollageChoices => ({ ...fewer, layout: { ...layout, seed: i + 2 } }))];
    const pictures = steps.map(madeNow);
    for (const [one, other] of [["photo-4", "photo-5"], ["photo-5", "photo-4"]] as const) alike.set(one, new Set([other]));
    for (const i of [...steps.keys()].reverse()) {
      if (!make(steps[i]!)) worker().answer();
      expect(place(steps[i]!), `step ${i}`).toEqual(pictures[i]);
    }
    const anew = { ...choices, layout: { ...layout, known: mosaics.knownFor(photosIn(choices), choices) } };
    expect(anew.layout.known).toBe(2);
    expect(madeNow(anew).photoIds).not.toEqual(pictures[0]!.photoIds);
    expect(worker().requests.at(-1)!.before).toBeUndefined();
    expect(place(choices)).toEqual(pictures[0]);
    // Nothing more is known since, so these are the ones that are there.
    for (const now of [choices, anew]) expect(mosaics.knownFor(photosIn(now), now)).toBe(2);
    const later = { ...choices, layout: { ...layout, seed: 60 } };
    madeNow(later);
    expect(mosaics.knownFor(photosIn(later), later)).toBe(0);
  });

  it("have to be clear at the faces in the picture, with the hair and the chin, and only there", () => {
    const { make, worker } = open(() => ({ zoom: 2, x: 0, y: 0 }), { facesOf: () => [{ x: 0.1, y: 0.15, width: 0.2, height: 0.15 }] });
    make(choices);
    const { clearCells, grid: { columns, rows }, formed } = worker().requests[0]!;
    expect(formed.shown.slice(0, 3)).toEqual([0, 0, 600]);
    // The upper left quarter of the photo shows, or a little less of it.
    const [xs, ys] = [[...clearCells].map((cell) => ((cell % columns) + 0.5) / columns / 2), [...clearCells].map((cell) => Math.floor(cell / columns))];
    expect(Math.min(...xs)).toBeCloseTo(0.04, 1);
    expect(Math.max(...xs)).toBeLessThan(0.37);
    expect(Math.min(...ys)).toBeGreaterThan(0);
    expect(Math.max(...ys)).toBeLessThan(rows - 1);
    expect(clearCells.size).toBeGreaterThan(100);
    const without = open();
    without.make(choices);
    expect(without.worker().requests[0]!.clearCells.size).toBe(0);
  });

  it("have their photos in their order when the worker fails, and can still be used", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { mosaics, make, place, worker } = open();
    make(choices);
    worker().onerror!({ message: "no memory" });
    expect(make(choices)).toBe(true);
    expect(mosaics.hasFailed(photosIn(choices), choices)).toBe(true);
    expect(mosaics.toKeep(photosIn(choices), choices)).toBeUndefined(); // Else the next visit would only mend that order.
    // Each time the person chooses the photo again, another is tried.
    let next = choices;
    for (let i = 0; i < 3; i++) {
      next = { ...next, layout: { ...layout, known: mosaics.knownFor(photosIn(next), next) } };
      expect(make(next)).toBe(false);
      worker().onerror!({ message: "no memory" });
    }
    const last = { ...next, layout: { ...layout, known: mosaics.knownFor(photosIn(next), next) } };
    expect(make(last)).toBe(false);
    worker().answer();
    expect(mosaics.hasFailed(photosIn(last), last)).toBe(false);
    expect(mosaics.knownFor(photosIn(last), last)).toBe(last.layout.known);
    expect(new Set(place(choices)!.photoIds.slice(0, 40))).toEqual(new Set(choices.photoIds));
    expect(place(choices)!.tints).toBeUndefined();
  });

  it("stay as they are when a face that is found later would move the picture, also after Undo and a visit, until the photo is chosen again", () => {
    let faces: FaceBox[] = [];
    const cropOf = () => (faces.length ? { zoom: 1, faces } : undefined);
    const facesOf = () => faces;
    const first = open(cropOf, { facesOf });
    first.make(choices);
    first.worker().answer();
    const wall = first.place(choices)!;
    const kept = first.mosaics.toKeep(photosIn(choices), choices)!;
    const { shown } = first.worker().requests[0]!.formed;
    expect(kept.shown).toEqual(shown);
    faces = [{ x: 0.4, y: 0.9, width: 0.2, height: 0.1 }];
    expect(first.make(choices)).toBe(true);
    const other = { ...choices, layout: { ...layout, photoId: "photo-9" } };
    first.make(other);
    first.worker().answer();
    expect(first.make(choices)).toBe(true);
    expect(first.place(choices)).toEqual(wall);

    for (const visit of ["the same", "the next"]) {
      const { mosaics, make, place, worker } = visit === "the same" ? first : open(cropOf, { facesOf });
      if (visit === "the next") {
        mosaics.open(choices, kept);
        expect(make(choices)).toBe(false); // Only for its colors.
        expect(worker().requests[0]!.formed.shown).toEqual(shown);
        worker().answer();
        expect(place(choices)).toEqual(wall);
      }
      const known = mosaics.knownFor(photosIn(choices), choices);
      expect(known).toBe(1);
      const anew = { ...choices, layout: { ...layout, known } };
      expect(make(anew)).toBe(false);
      expect(worker().requests.at(-1)!.before).toBeUndefined();
      expect(worker().requests.at(-1)!.formed.shown[1]).toBeGreaterThan(shown[1] + 50);
      worker().answer();
      expect(mosaics.knownFor(photosIn(anew), anew)).toBe(1);
      expect(make(choices)).toBe(true);
      expect(place(choices)).toEqual(wall);
      make({ ...choices, layout: { ...layout, seed: 2 } });
      expect(worker().requests.at(-1)!.formed.shown[1]).toBeGreaterThan(shown[1] + 50);
    }
  });

  it("aren't shown without a face that is found while they are made", () => {
    let faces: FaceBox[] = [];
    const { make, worker, onMade } = open(() => (faces.length ? { zoom: 1, faces } : undefined), { facesOf: () => faces });
    make(choices);
    faces = [{ x: 0.4, y: 0.9, width: 0.2, height: 0.1 }];
    make(choices);
    worker().answer();
    expect(onMade).not.toHaveBeenCalled();
    worker().answer();
    expect(onMade).toHaveBeenCalledOnce();
    expect(make(choices)).toBe(true);
    const [without, withFace] = worker().requests.map(({ formed }) => formed.shown[1]);
    expect(withFace).toBeGreaterThan(without! + 50);
  });

  it("wait for the faces in the photo that they form, but not for long, and not when the person cropped it", async () => {
    vi.useFakeTimers();
    let faces: FaceBox[] = [];
    let noteSearched = () => {};
    const findFacesFirst = vi.fn(() => new Promise<void>((resolve) => (noteSearched = resolve)));
    const { make, worker } = open(() => (faces.length ? { zoom: 1, faces } : undefined), { findFacesFirst });
    make(choices);
    make(choices);
    expect(findFacesFirst.mock.calls).toEqual([["photo-3"]]);
    expect(HeldWorker.all).toEqual([]);
    faces = [{ x: 0.4, y: 0.9, width: 0.2, height: 0.1 }];
    noteSearched();
    findFacesFirst.mockReturnValueOnce(undefined as never);
    await vi.advanceTimersByTimeAsync(0);
    expect(worker().requests[0]!.formed.shown[1]).toBeGreaterThan(100);
    worker().answer();
    expect(make(choices)).toBe(true);

    const formedBy = (photoId: string) => ({ ...choices, layout: { ...layout, photoId } });
    make({ ...formedBy("photo-9"), crops: { "photo-9": { zoom: 2 } } });
    expect(worker().requests).toHaveLength(2);
    worker().answer();
    make(formedBy("photo-5"));
    await vi.advanceTimersByTimeAsync(9900);
    make(formedBy("photo-5"));
    expect(worker().requests).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(200);
    expect(worker().requests[2]!.formed.photoId).toBe("photo-5");
    worker().answer();
    make(formedBy("photo-6")); // The search is slow, so not as long again.
    await vi.advanceTimersByTimeAsync(1900);
    expect(worker().requests).toHaveLength(3);
    await vi.advanceTimersByTimeAsync(200);
    expect(worker().requests[3]!.formed.photoId).toBe("photo-6");
    // With a mosaic of it from before there is nothing to wait for.
    worker().answer();
    make({ ...formedBy("photo-6"), photoIds: choices.photoIds.slice(1) });
    expect(worker().requests).toHaveLength(5);
    vi.useRealTimers();
  });

  it("are in their order when matching failed once, and the next change tries again", () => {
    const { mosaics, make, place, worker } = open();
    make(choices);
    worker().onmessage!({ data: null });
    expect(make(choices)).toBe(true);
    expect(place(choices)!.tints).toBeUndefined();
    const other = { ...choices, layout: { ...layout, seed: 2 } };
    expect(make(other)).toBe(false);
    worker().answer();
    expect(place(other)!.tints).toBeDefined();
    expect(mosaics.hasFailed(photosIn(other), other)).toBe(false);
  });

  it("are made anew when the photo is chosen again after a failure and a face that was found later", () => {
    let faces: FaceBox[] = [];
    const { mosaics, make, worker } = open(() => (faces.length ? { zoom: 1, faces } : undefined), { facesOf: () => faces });
    const again = () => ({ ...choices, layout: { ...layout, known: mosaics.knownFor(photosIn(choices), choices) } });
    make(choices);
    worker().onmessage!({ data: null });
    const second = again();
    expect(make(second)).toBe(false);
    worker().answer();
    expect(again()).toEqual(second); // Nothing more is known.
    faces = [{ x: 0.4, y: 0.9, width: 0.2, height: 0.1 }];
    const third = again();
    expect(make(third)).toBe(false);
    worker().answer();
    expect(again()).toEqual(third);
  });

  it("keep the cells of the others when photos can't be brought back", () => {
    const locked = withSpacesFor({ ...choices, lockedPhotoIds: ["photo-10"] }, choices.photoIds);
    const first = open();
    first.make(locked);
    first.worker().answer();
    const kept = createLayoutPlaces(first.mosaics).toKeep(photosIn(locked), locked)!;
    const lost = new Set(["photo-0", "photo-20"]);
    const fewer = withoutPhotos(locked, lost);
    expect(fewer.photoIds.indexOf("photo-10")).toBe(10); // The others close up around it.
    expect(placesWithout(kept, locked, withoutPhotos(locked, new Set(["photo-3"])))).toBeUndefined(); // The one that it shows.
    const next = open();
    const left = placesWithout(kept, locked, fewer)!.mosaic!;
    next.mosaics.open(fewer, left);
    expect(next.mosaics.toKeep(photosIn(fewer), fewer)).toEqual(left); // Before it is mended.
    next.make(fewer);
    const { before, photoIds } = next.worker().requests[0]!;
    expect(Array.from(before!, (photo) => photoIds[photo])).toEqual(first.place(locked)!.photoIds.map((id) => (lost.has(id) ? undefined : id)));
  });

  it("come back from a kept collage as they were, and only their colors are found again", async () => {
    const first = open();
    first.make(choices);
    first.worker().answer();
    const places = createLayoutPlaces(first.mosaics).toKeep(photosIn(choices), choices);
    const stored = await unpackCollage(packCollage({ format: KEPT_FORMAT, changedAt: 1, choices, photoNames: [], places }, false));
    const read = readCollage(stored, new Set(choices.photoIds));
    if (read.kind !== "collage") throw new Error("not a collage");
    expect(read.isRepaired).toBe(false);
    const second = open();
    const layoutPlaces = createLayoutPlaces(second.mosaics);
    layoutPlaces.open(read.choices, read.places);
    const before = first.place(choices)!;
    expect(layoutPlaces.place(photosIn(choices), read.choices).photoIds).toEqual(before.photoIds);
    expect(layoutPlaces.toKeep(photosIn(choices), read.choices)?.mosaic).toEqual(places!.mosaic);
    expect(second.make(read.choices)).toBe(false);
    expect([...second.worker().requests[0]!.before!].map((photo) => second.worker().requests[0]!.photoIds[photo])).toEqual(before.photoIds);
    second.worker().answer();
    expect(second.place(read.choices)).toEqual(before);
  });
});

describe("the choices of a photomosaic", () => {
  it("has a gap and corners of its own, and no shadows or frames, while the other layouts keep theirs", () => {
    const styled: CollageChoices = { ...choices, gap: 20, corners: 30, photoStyle: { shadow: { strength: 0.5, softness: 20, distance: 5 }, frame: { kind: "paper", width: 10 } } };
    expect([gapFor(styled, 40), cornersFor(styled, 40), collageFrom(styled, 40).photoStyle]).toEqual([0, 0, {}]);
    const rows: CollageChoices = { ...styled, layout: { kind: "justified", rows: "auto" } };
    expect([gapFor(rows, 20), cornersFor(rows, 20)]).toEqual([20, 30]);
    expect(collageFrom(rows, 20).photoStyle?.frame?.kind).toBe("paper");
    const spaced = { ...choices, layout: { ...layout, gap: 50 } };
    expect(gapFor(spaced, 40)).toBe(mostSpacing(spaced, 40).gap);
    expect(gapFor(spaced, 40)).toBeLessThan(6);
  });

  it("starts Freeform with rows, where each photo is once", () => {
    expect(drawnLayout({ ...choices, isFreeform: true })).toEqual(startingChoices.layout);
  });

  it("goes over to the photo that replaces the one that is formed, and to the first one when that is gone", () => {
    const locked = { ...choices, layout: { ...layout, lockedAt: { "photo-3": { x: 0.5, y: 0.5 } } } };
    expect(photoReplaced(locked, "photo-3", "photo-90", 1).layout).toEqual({ ...layout, photoId: "photo-90", lockedAt: { "photo-90": { x: 0.5, y: 0.5 } } });
    expect(formedPhotoId(["photo-1", "photo-3"], layout)).toBe("photo-3");
    expect(formedPhotoId(["photo-2", "photo-1"], layout)).toBe("photo-1");
  });
});

describe("the photo that is proposed", () => {
  const picture = (middle: number, around: number): Thumbnail => {
    const pixels = new Uint8ClampedArray(9 * 9 * 4).fill(255);
    for (let i = 0; i < 81; i++) {
      const isMiddle = i % 9 > 2 && i % 9 < 6 && i > 26 && i < 54;
      pixels.fill(isMiddle ? middle : around, i * 4, i * 4 + 3);
    }
    return { width: 9, height: 9, pixels };
  };
  const samples: Record<string, Thumbnail> = { flat: picture(100, 100), clear: picture(240, 20), less: picture(140, 100) };
  const ids = Object.keys(samples);

  it("is one with a large face, or else one with a clear subject in the middle", () => {
    const faces: Record<string, FaceBox[]> = { less: [{ x: 0.3, y: 0.2, width: 0.4, height: 0.5 }], flat: [{ x: 0, y: 0, width: 0.05, height: 0.05 }] };
    expect(photoToForm(ids, (id) => faces[id], (id) => samples[id])).toBe("less");
    expect(photoToForm(ids, () => undefined, (id) => samples[id])).toBe("clear");
    expect(photoToForm(["flat"], () => undefined, () => undefined)).toBe("flat");
    expect(photoToForm([], () => undefined, () => undefined)).toBeUndefined();
  });
});

describe("a face in the photo that is formed", () => {
  const face: FaceBox = { x: 0.3, y: 0.15, width: 0.4, height: 0.45 };
  const isWhole = (width: number, height: number, faces: readonly FaceBox[], size: CollageChoices["size"] = "Photo 3:2") => showsFaceWhole({ width, height }, faces, { zoom: 1, faces }, { ...choices, margin: 0, size }, 40);
  it("is whole when the size leaves the hair and the chin", () => {
    expect(isWhole(800, 1200, [face])).toBe(false);
    expect(isWhole(800, 1200, [face], "Post 4:5")).toBe(true);
    expect(isWhole(1200, 800, [face])).toBe(true);
    expect(isWhole(1200, 800, [])).toBe(false);
  });
  it("counts more than a larger one that is cut", () => {
    const faces: Record<string, FaceBox[]> = { upright: [{ ...face, height: 0.5 }], wide: [{ ...face, width: 0.3 }] };
    expect(photoToForm(["upright", "wide"], (id) => faces[id], () => undefined)).toBe("upright");
    expect(photoToForm(["upright", "wide"], (id) => faces[id], () => undefined, (id) => id === "wide")).toBe("wide");
    expect(photoToForm(["upright", "wide"], (id) => faces[id], () => undefined, () => false)).toBe("upright");
  });
});

describe("a photo that is cut by the shape of the collage", () => {
  const cut = (width: number, height: number, changed: Partial<CollageChoices> = {}, crop?: PhotoCrop) => cutByShape({ width, height }, crop, { ...choices, margin: 0, ...changed }, 40);
  it("counts when more than a third is gone and turning the collage shows clearly more", () => {
    expect(cut(400, 600)).toBeCloseTo(5 / 9); // On 3:2.
    expect(cut(900, 1200)).toBeCloseTo(1 / 2);
    expect(cut(600, 400, { size: "Story 9:16" })).toBeCloseTo(1 - 9 / 16 / 1.5);
    expect(cut(600, 400, { size: { width: 30, height: 60, unit: "cm" } })).toBeCloseTo(2 / 3);
  });
  it("counts with the person's own crop", () => {
    expect(cut(400, 600, {}, { zoom: 1.5, x: 0, y: 1 })).toBeCloseTo(1 - 4 / 9 / 1.5 ** 2);
    expect(cut(400, 600, {}, { zoom: 1, y: 0.2 }), "only moved").toBeCloseTo(5 / 9);
    expect(cut(600, 400, {}, { zoom: 3 }), "the shape cuts nothing").toBeUndefined();
    expect(cut(400, 600, {}, { zoom: photoZoomLimits.max }), "turned, nearly all is cut off too").toBeUndefined();
  });
  it("doesn't count when it is little, or turning helps little or not at all", () => {
    for (const [width, height] of [[600, 400], [1000, 1000], [1040, 1000], [3000, 1000]] as const) expect(cut(width, height), `${width} x ${height}`).toBeUndefined();
    expect(cut(1000, 1000, { size: "Banner 2:1" })).toBeUndefined();
    expect(cut(1000, 1040, { size: "Banner 2:1" }), "nearly square").toBeUndefined();
    expect(cut(400, 1200, { size: "Square" })).toBeUndefined();
  });
});
