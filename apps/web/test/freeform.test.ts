import { describe, expect, it } from "vitest";
import { placePhotos, placeTiles } from "@quilto/engine";
import type { Arrangement, Photo, View } from "@quilto/engine";
import { collageFrom, insideOf, ownOf, photoReplaced, startingChoices, withoutPhotos } from "../src/collage-choices.ts";
import type { CollageChoices } from "../src/collage-choices.ts";
import { startingFrame } from "../src/collage-frame.ts";
import { createEditing } from "../src/editing.ts";
import { withPhoto } from "../src/first-arrangements.ts";
import { createFreeform } from "../src/freeform.ts";
import { createLayoutPlaces } from "../src/layout-places.ts";
import { createOtherCanvas } from "../src/other-canvas.ts";

const square = (id: string): Photo => ({ id, width: 100, height: 100 });

function startWith(ids: readonly string[], view: View = { scale: 0.5, offsetX: 10, offsetY: 20 }) {
  const editing = createEditing({ ...startingChoices, photoIds: ids }, () => {});
  let photos = ids.map(square);
  const now = {
    /** The same list until photos come, go or get their shape, like in the app. */
    get photos() {
      const { photoIds } = editing.choices;
      if (photos.length !== photoIds.length || photos.some(({ id }, i) => id !== photoIds[i])) photos = photoIds.map(square);
      return photos;
    },
    set photos(value) {
      photos = value;
    },
    photosOf: (choices: CollageChoices) => choices.photoIds.map(square),
    missingIn: (): readonly string[] => [],
    /** The app has the number of photos of the last frame here. */
    drawnCount: undefined as number | undefined,
    get collage() {
      return collageFrom(editing.choices, now.drawnCount ?? editing.choices.photoIds.length);
    },
    view,
    windowWidth: 1200,
  };
  const freeform = createFreeform(editing, createLayoutPlaces(), now);
  const placed = () => placeTiles(freeform.arrangement!, now.collage.canvas);
  /** Its middle on screen. */
  const middle = (id: string) => {
    const { photoIds, placements } = placed();
    const i = photoIds.indexOf(id) * 4;
    return { x: (placements[i]! + placements[i + 2]! / 2) * now.view.scale + now.view.offsetX, y: (placements[i + 1]! + placements[i + 3]! / 2) * now.view.scale + now.view.offsetY };
  };
  const drag = (id: string, dx: number, dy: number, handle?: Parameters<typeof freeform.startDrag>[2]) => {
    const from = middle(id);
    freeform.startDrag(id, from, handle);
    for (const part of [0.3, 0.7, 1]) freeform.dragTo({ x: from.x + dx * part, y: from.y + dy * part });
  };
  return { editing, now, freeform, placed, middle, drag };
}

describe("freeform", () => {
  it("starts exactly where the layout has the photos, and keeps the layout", () => {
    const { editing, now, freeform, placed } = startWith(["a", "b", "c"]);
    const before = placePhotos(now.photos, now.collage);
    freeform.start();
    expect(placed().photoIds).toEqual(["a", "b", "c"]);
    placed().placements.forEach((value, i) => expect(value).toBeCloseTo(before[i]!, 1));
    expect(editing.choices).toMatchObject({ isFreeform: true, keepLayout: true, layout: startingChoices.layout });
    expect(editing.history.undoSteps).toHaveLength(1);
    freeform.start();
    expect(editing.history.undoSteps).toHaveLength(1);
  });

  it("leaves photos where they are on a notebook that gets another size, on every page, also when nobody has moved one", () => {
    const { editing, now, freeform, placed } = startWith(["a", "b", "c", "d", "e"]);
    const paper = { kind: "surface", surface: "notebook", color: [1, 1, 1, 1], centimeter: 60, angle: 0 } as unknown as CollageChoices["background"];
    const look = { background: paper, layout: { kind: "scatter", prints: "stuck in" } } as unknown as Pick<CollageChoices, "background" | "layout">;
    editing.change("Preset", look);
    freeform.start();
    const before = placed().placements, choices = { ...editing.choices, pages: { before: [], after: [ownOf({ ...editing.choices, photoIds: ["f", "g", "h"] })] } };
    const larger = { ...choices, background: { ...paper, centimeter: 80 } as CollageChoices["background"] };
    // The layout would put them elsewhere.
    const anew = placePhotos(now.photos, collageFrom({ ...larger, isFreeform: false }, 5));
    expect(Math.max(...anew.map((value, i) => Math.abs(value - before[i]!)))).toBeGreaterThan(20);
    const after = freeform.withPlacesOnPaper(larger, choices);
    placeTiles(after.arrangement!, now.collage.canvas).placements.forEach((value, i) => expect(value).toBeCloseTo(before[i]!, 1));
    expect(after.pages!.after[0]!.arrangement!.tiles.map(({ photoId }) => photoId)).toEqual(["f", "g", "h"]);
    // Another color moves nothing, so nothing is written down.
    expect(freeform.withPlacesOnPaper({ ...choices, background: { ...paper, color: [0, 0, 0, 1] } as CollageChoices["background"] }, choices)).toMatchObject({ arrangement: null, pages: { after: [{ arrangement: null }] } });
  });

  it("has the place of a photo that isn't shown for a while, whatever is moved meanwhile", () => {
    const { editing, now, freeform, drag } = startWith(["a", "b", "c", "d"]);
    freeform.start();
    drag("b", 60, -40);
    freeform.drop();
    freeform.nudge("b", { x: 0, y: 1 }, false);
    const before = freeform.placeOf("b");
    const order = freeform.arrangement.tiles.map(({ photoId }) => photoId);
    const all = now.photos;
    let shown = all.filter(({ id }) => id !== "b");
    Object.defineProperty(now, "photos", { get: () => shown });
    drag("a", 30, 30);
    freeform.drop();
    freeform.nudge("c", { x: 1, y: 0 }, true);
    editing.change("Arrange", { arrangement: freeform.swapped("c", "d") });
    editing.change("Rows layout", { isFreeform: false, arrangement: freeform.kept });
    editing.change("Freeform layout", { isFreeform: true });
    expect(freeform.placeOf("b")).toBeUndefined();
    shown = [...all];
    expect(freeform.placeOf("b")).toEqual(before);
    expect(freeform.arrangement.tiles.map(({ photoId }) => photoId)).toEqual(order.map((id) => ({ c: "d", d: "c" })[id] ?? id));
  });

  it("leaves photos that came late where they were put when the next ones come", () => {
    const { editing, now, freeform } = startWith(["a", "b", "c", "d", "e"]);
    const all = now.photos;
    let shown = all.slice(0, 2);
    Object.defineProperty(now, "photos", { get: () => shown });
    freeform.start();
    freeform.nudge("a", { x: 1, y: 0 }, false);
    const steps = editing.history.undoSteps;
    shown = all.slice(0, 3);
    editing.notePlaces(freeform.kept);
    const before = ["a", "b", "c"].map(freeform.placeOf);
    shown = all;
    expect(["a", "b", "c"].map(freeform.placeOf)).toEqual(before);
    expect(editing.history.undoSteps).toBe(steps);
  });

  it("has Keep layout on for what was placed by hand, unless the person set it", () => {
    const { editing, freeform } = startWith(["a", "b", "c"]);
    const keeps = () => editing.choices.keepLayout;
    freeform.start();
    freeform.nudge("a", { x: 1, y: 0 }, false);
    expect(keeps()).toBe(true);
    freeform.startAgain();
    expect(keeps()).toBe(false);
    freeform.nudge("a", { x: 1, y: 0 }, false);
    expect(keeps()).toBe(true);
    editing.change("Rows layout", { isFreeform: false, arrangement: freeform.kept });
    expect(keeps()).toBe(false);
    editing.undo();
    expect(keeps()).toBe(true);

    // Turned off, it stays off, also with the next photo that is placed.
    editing.change("Keep layout", { keepLayout: false });
    freeform.nudge("b", { x: 1, y: 0 }, false);
    expect(keeps()).toBe(false);
    // Turned on again, it stays on.
    editing.change("Keep layout", { keepLayout: true });
    freeform.startAgain();
    expect(keeps()).toBe(true);
    editing.change("Rows layout", { isFreeform: false });
    expect(keeps()).toBe(true);
    // The same when it was on before Freeform.
    freeform.start();
    freeform.startAgain();
    editing.change("Rows layout", { isFreeform: false });
    expect(keeps()).toBe(true);
  });

  it("keeps the photo under the pointer when the view changes during a drag, as one undo step that can be taken back", () => {
    const { editing, now, freeform, middle } = startWith(["a", "b"]);
    freeform.snaps = false;
    freeform.start();
    const start = middle("a");
    freeform.startDrag("a", { x: start.x + 5, y: start.y + 5 });
    freeform.dragTo({ x: start.x + 45, y: start.y + 25 });
    expect(middle("a").x).toBeCloseTo(start.x + 40, 1);
    now.view = { scale: 1, offsetX: -100, offsetY: 40 };
    freeform.dragTo({ x: 400, y: 300 });
    expect(middle("a").x).toBeCloseTo(400 - 5 * 2, 1);
    expect(middle("a").y).toBeCloseTo(300 - 5 * 2, 1);
    freeform.drop();
    expect(editing.history.undoSteps.map(({ label }) => label)).toEqual(["Freeform layout", "Move photo"]);

    const arrangement = editing.choices.arrangement;
    freeform.startDrag("a", middle("a"));
    freeform.dragTo({ x: 0, y: 0 });
    freeform.putBack();
    freeform.dragTo({ x: 9, y: 9 });
    expect(editing.choices.arrangement).toBe(arrangement);
    expect(editing.history.undoSteps).toHaveLength(2);
  });

  it("snaps and shows guides only while dragging, unless snapping is off", () => {
    const { freeform, drag, middle } = startWith(["a", "b"]);
    freeform.start();
    const start = middle("a");
    drag("a", 60, 3);
    expect(middle("a").y).toBeCloseTo(start.y, 1);
    expect(freeform.guides.map(({ axis }) => axis)).toContain("y");
    freeform.drop();
    expect(freeform.guides).toEqual([]);
    freeform.snaps = false;
    drag("a", 60, 3);
    expect(middle("a").y).toBeCloseTo(start.y + 3, 1);
    expect(freeform.guides).toEqual([]);
  });

  it("turns by how far the pointer goes around the photo's middle", () => {
    const { freeform, middle } = startWith(["a", "b"]);
    freeform.snaps = false;
    freeform.start();
    const { x, y } = middle("b");
    freeform.startDrag("b", { x, y: y - 100 }, "turn");
    freeform.dragTo({ x: x + 100 * Math.sin(Math.PI / 9), y: y - 100 * Math.cos(Math.PI / 9) });
    expect(freeform.placeOf("b")!.angle).toBeCloseTo(20, 3);
    freeform.dragTo({ x: x - 100, y });
    expect(freeform.placeOf("b")!.angle).toBeCloseTo(-90, 3);
  });

  it("nudges by the same part of the window, however far zoomed in", () => {
    const { now, freeform, middle } = startWith(["a", "b"], { scale: 0.5, offsetX: 0, offsetY: 0 });
    freeform.start();
    for (const scale of [0.5, 4]) {
      now.view = { scale, offsetX: 0, offsetY: 0 };
      const before = middle("a");
      freeform.nudge("a", { x: 1, y: 0 }, false);
      expect(middle("a").x - before.x).toBeCloseTo(12, 1);
    }
    const { width, height } = freeform.placeOf("a")!;
    freeform.nudge("a", { x: -1, y: 0 }, true);
    expect(freeform.placeOf("a")!.width).toBeLessThan(width);
    expect(freeform.placeOf("a")!.height).toBeCloseTo(height, 6);
  });

  it("sets a size in parts of the canvas, and leaves the rest", () => {
    const { editing, freeform } = startWith(["a", "b"]);
    freeform.start();
    const { height } = freeform.placeOf("a")!;
    editing.change("Resize photo", { arrangement: freeform.reshaped("a", { width: 0.25 }) });
    editing.change("Turn photo", { arrangement: freeform.reshaped("a", { angle: 30 }) });
    expect(freeform.placeOf("a")).toMatchObject({ width: expect.closeTo(0.25, 5), height: expect.closeTo(height, 5), angle: 30 });
    editing.change("Resize photo", { arrangement: freeform.reshaped("a", { height: 0.4 }) });
    expect(freeform.placeOf("a")).toMatchObject({ width: expect.closeTo(0.25, 5), height: expect.closeTo(0.4, 5) });
  });

  it("swaps two photos with their place, size, angle and stacking", () => {
    const { editing, freeform, placed } = startWith(["a", "b", "c"]);
    freeform.start();
    editing.change("Turn photo", { arrangement: freeform.reshaped("a", { angle: 30 }) });
    const { placements } = placed();
    editing.change("Swap photos", { arrangement: freeform.swapped("a", "c") });
    expect(placed().photoIds).toEqual(["c", "b", "a"]);
    expect(placed().placements).toEqual(placements);
    expect(freeform.placeOf("c")!.angle).toBe(30);
  });

  it("keeps every other photo in place when photos come and go, and brings a removed one back where it was", () => {
    const { editing, freeform, drag, middle } = startWith(["a", "b", "c"]);
    freeform.start();
    drag("a", 80, 50);
    freeform.drop();
    editing.change("Add", { photoIds: ["a", "b", "c", "d", "e"], arrangement: freeform.kept });
    const places = ["a", "b", "c", "d", "e"].map(middle);
    editing.change("Remove photo", withoutPhotos({ ...editing.choices, arrangement: freeform.kept }, new Set(["b"])));
    expect(["a", "c", "d", "e"].map(middle)).toEqual([places[0], places[2], places[3], places[4]]);
    editing.change("Add", { photoIds: [...editing.choices.photoIds, "f"], arrangement: freeform.kept });
    expect(["a", "c", "d", "e"].map(middle)).toEqual([places[0], places[2], places[3], places[4]]);
    editing.undo();
    editing.undo();
    expect(["a", "b", "c", "d", "e"].map(middle)).toEqual(places);
  });

  it("goes on with a drag when a photo arrives", () => {
    const { editing, freeform, drag, placed } = startWith(["a", "b"]);
    freeform.start();
    drag("a", 80, 50);
    editing.change("Add", { photoIds: ["a", "b", "c"], arrangement: freeform.kept });
    freeform.dragTo({ x: 300, y: 300 });
    freeform.drop();
    expect(placed().photoIds).toEqual(["a", "b", "c"]);
  });

  it("is tidy again whenever nothing was changed by hand", () => {
    const { editing, now, freeform, drag, placed, middle } = startWith(["a", "b"]);
    const expectTidy = () => {
      const tidy = placePhotos(now.photos, now.collage);
      placed().placements.forEach((value, i) => expect(value).toBeCloseTo(tidy[i]!, 1));
      expect(freeform.kept).toBeNull();
    };
    const grid = { layout: { kind: "grid", columns: 3 }, isFreeform: false } as const;
    freeform.start();
    editing.change("Grid layout", { ...grid, arrangement: freeform.kept });
    editing.change("Add", { photoIds: ["a", "b", "c", "d", "e"], arrangement: freeform.kept });
    freeform.start();
    expectTidy();
    editing.change("Size", { size: "Story 9:16" });
    expectTidy();
    editing.change("Remove photo", withoutPhotos({ ...editing.choices, arrangement: freeform.kept }, new Set(["b"])));
    expectTidy();

    // Undoing the only change by hand counts as well, and so does taking it back.
    drag("a", 50, 80);
    freeform.drop();
    editing.undo();
    drag("a", 50, 80);
    freeform.putBack();
    editing.change("Grid layout", { ...grid, arrangement: freeform.kept });
    freeform.start();
    expectTidy();

    drag("a", 50, 80);
    freeform.drop();
    const moved = middle("a");
    editing.change("Grid layout", { ...grid, arrangement: freeform.kept });
    freeform.start();
    expect(middle("a")).toEqual(moved);
    freeform.startAgain();
    expectTidy();
  });

  it("is laid out for the photos there are when many come or go at once, and again when they get their shape", () => {
    const { editing, now, freeform, placed } = startWith(Array.from({ length: 100 }, (_, i) => `${i}`));
    const expectTidy = () => {
      const tidy = placePhotos(now.photos, collageFrom(editing.choices, now.photos.length));
      placed().placements.forEach((value, i) => expect(value).toBeCloseTo(tidy[i]!, 1));
    };
    freeform.start();
    editing.change("Start over", { photoIds: [] });
    now.drawnCount = 0;
    editing.undo();
    expectTidy();
    now.drawnCount = undefined;
    editing.change("Lock photo", { lockedPhotoIds: ["0"] });
    expectTidy();
    now.photos = now.photos.map((photo, i) => ({ ...photo, width: 100 + i * 3 }));
    expectTidy();
  });

  it("turns with the pointer, and resizes with the keys by whole steps, on another canvas size", () => {
    const { editing, now, freeform, drag, middle } = startWith(["a", "b", "c", "d"]);
    freeform.snaps = false;
    freeform.start();
    // The arrangement is for the size at the first change by hand, so on this one it has bands above and below.
    drag("b", 5, 5);
    freeform.drop();
    editing.change("Size", { size: "Story 9:16" });
    drag("a", 0, -2000);
    freeform.drop();
    editing.change("Size", { size: "Photo 3:2" });
    const { x, y } = middle("a");
    expect(y).toBeCloseTo(now.view.offsetY, 1); // It hangs over the top edge.
    const around = (degrees: number) => ({ x: x + 200 * Math.sin((degrees * Math.PI) / 180), y: y - 200 * Math.cos((degrees * Math.PI) / 180) });
    freeform.startDrag("a", around(90), "turn");
    freeform.dragTo(around(120));
    freeform.drop();
    expect(freeform.placeOf("a")!.angle).toBeCloseTo(30, 3);

    const { width } = freeform.placeOf("a")!;
    freeform.nudge("a", { x: 1, y: 0 }, true);
    expect(freeform.placeOf("a")!.width).toBeCloseTo(width + 0.01, 5);
  });

  it("starts tidy when none of the photos were there before", () => {
    const { editing, now, freeform, drag, placed } = startWith(["a", "b"]);
    freeform.start();
    drag("a", 80, 50);
    freeform.drop();
    editing.change("Start over", { photoIds: [], arrangement: freeform.kept });
    editing.change("Add", { photoIds: ["c", "d"], arrangement: freeform.kept });
    expect(freeform.kept).toBeNull();
    const tidy = placePhotos(now.photos, now.collage);
    placed().placements.forEach((value, i) => expect(value).toBeCloseTo(tidy[i]!, 1));
  });

  it("starts again from the layout, and comes back to the arrangement from another one", () => {
    const { editing, freeform, drag, middle } = startWith(["a", "b"]);
    freeform.start();
    const start = middle("a");
    drag("a", 80, 50);
    freeform.drop();
    const moved = middle("a");
    editing.change("Grid layout", { layout: { kind: "grid", columns: 1 }, isFreeform: false, arrangement: freeform.kept });
    freeform.start();
    expect(middle("a")).toEqual(moved);
    editing.change("Rows layout", { layout: startingChoices.layout });
    freeform.startAgain();
    expect(middle("a").x).toBeCloseTo(start.x, 1);
  });

  it("fills a canvas of another shape with what was placed by hand, in one step, and is as before when that comes back", () => {
    const { editing, freeform, placed, drag } = startWith(["a", "b", "c", "d", "e", "f"]);
    const canvas = createOtherCanvas(() => ({ placements: [], angles: [] }), freeform);
    const resize = (size: CollageChoices["size"]) => editing.change("Size", { size, ...canvas.move(editing.choices, size) });
    resize({ width: 1000, height: 1000, unit: "px" });
    freeform.start();
    drag("b", 30, 20);
    freeform.drop();
    const first = editing.choices.arrangement!;
    const steps = editing.history.undoSteps.length;
    /** How much of the height the photos reach over. */
    const reach = (height: number) => {
      const { placements } = placed();
      const tops = [...placements].filter((_, i) => i % 4 === 1);
      return (Math.max(...tops.map((top, i) => top + placements[i * 4 + 3]!)) - Math.min(...tops)) / height;
    };

    resize({ width: 1000, height: 1100, unit: "px" });
    expect(editing.choices.arrangement).toBe(first); // Hardly another shape.
    resize({ width: 1000, height: 1900, unit: "px" });
    expect(reach(1900)).toBeGreaterThan(0.85);
    expect(editing.history.undoSteps).toHaveLength(steps + 2);
    editing.undo();
    expect(editing.choices.arrangement).toBe(first);
    editing.redo();
    resize({ width: 4000, height: 1000, unit: "px" });
    resize({ width: 1000, height: 1000, unit: "px" });
    expect(editing.choices.arrangement).toBe(first);
  });

  it("gets the same places on another canvas after a look at other layouts and orders", () => {
    const ids = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l"];
    const { editing, freeform, drag } = startWith(ids);
    const canvas = createOtherCanvas(() => ({ placements: [], angles: [] }), freeform);
    const story = () => canvas.move(editing.choices, "Story 9:16").arrangement!;
    freeform.start();
    drag("c", 60, -40);
    freeform.drop();
    const before = story();
    expect(before.height / before.width).toBeCloseTo(1920 / 1080);
    for (const looked of [{ layout: { kind: "scatter" } }, { layout: { kind: "grid", columns: 3 }, gap: 30, margin: 60 }, { photoIds: ids.toReversed() }] as Partial<CollageChoices>[]) {
      editing.change("Look", { ...looked, isFreeform: false, arrangement: freeform.kept });
      freeform.start();
      expect(story().tiles, JSON.stringify(looked)).toEqual(before.tiles);
    }
    // A photo that was replaced or came later doesn't take the places of the others.
    editing.change("Replace photo", photoReplaced(editing.choices, "b", "new", 1));
    expect(story().tiles.map(({ photoId }) => photoId)).toEqual(before.tiles.map(({ photoId }) => (photoId === "b" ? "new" : photoId)));
    expect(story().tiles.map(({ x, y }) => [x, y])).toEqual(before.tiles.map(({ x, y }) => [x, y]));
    editing.change("Start again", { arrangement: null });
    freeform.nudge("a", { x: 1, y: 0 }, false);
    expect(editing.choices.arrangement!.startedIn).toEqual({ layout: { kind: "grid", columns: 3 }, gap: 30, margin: 60, photoIds: editing.choices.photoIds });
  });

  it("also fills another canvas when a photo came later, while the others still are where the layout has them", () => {
    const ids = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k"];
    const { editing, freeform, drag } = startWith(ids);
    const canvas = createOtherCanvas(() => ({ placements: [], angles: [] }), freeform);
    editing.change("Grid", { layout: { kind: "grid", columns: 3 } });
    freeform.start();
    drag("b", 40, -30);
    freeform.drop();
    editing.change("Add photo", { photoIds: [...ids, "later"] }); // The grid has a free place for it.
    drag("later", 5, 5);
    freeform.drop();
    const { width, height, tiles } = canvas.move(editing.choices, "Story 9:16").arrangement!;
    expect(height / width).toBeCloseTo(1920 / 1080);
    expect(tiles.map(({ photoId }) => photoId).sort()).toEqual([...ids, "later"].sort());
  });

  it("changes only what was changed meanwhile when the first shape comes back", () => {
    const { editing, freeform, drag } = startWith(["a", "b", "c", "d", "e", "f"]);
    const canvas = createOtherCanvas(() => ({ placements: [], angles: [] }), freeform);
    const resize = (width: number, height: number) => editing.change("Size", { size: { width, height, unit: "px" }, ...canvas.move(editing.choices, { width, height, unit: "px" }) });
    const tile = (id: string) => editing.choices.arrangement!.tiles.find(({ photoId }) => photoId === id)!;
    freeform.start();
    resize(2000, 3000);
    drag("b", 40, 700); // To the lower edge.
    freeform.drop();
    const [low, first] = [tile("b"), editing.choices.arrangement!];
    resize(3000, 2000);
    freeform.nudge("b", { x: 1, y: 0 }, false);
    const wide = editing.choices.arrangement;
    for (const [width, height] of [[2000, 3000], [2000, 2800]] as const) {
      resize(width, height);
      expect(tile("b").y).toBe(low.y);
      expect(tile("b").x).toBeGreaterThan(low.x);
      expect(editing.choices.arrangement!.tiles.filter(({ photoId }) => photoId !== "b")).toEqual(first.tiles.filter(({ photoId }) => photoId !== "b"));
      resize(3000, 2000);
      expect(editing.choices.arrangement).toBe(wide);
    }
  });

  it("gives back what was made by hand also in a later visit, with what was changed or added in between", () => {
    const ids = ["a", "b", "c", "d", "e", "f", "g", "h", "i"];
    /** The next visit only has what was kept. */
    const visit = (choices?: CollageChoices) => {
      const started = startWith(choices?.photoIds ?? ids);
      const { editing, freeform } = started;
      if (choices) editing.change("Open", JSON.parse(JSON.stringify(choices)) as CollageChoices);
      const canvas = createOtherCanvas(() => ({ placements: [], angles: [] }), freeform);
      const resize = (width: number, height: number) => editing.change("Size", { size: { width, height, unit: "px" }, ...canvas.move(editing.choices, { width, height, unit: "px" }) });
      return { ...started, resize };
    };
    const first = visit();
    first.editing.change("Layout", { layout: { kind: "scatter" }, size: { width: 3000, height: 2000, unit: "px" } });
    first.freeform.start();
    first.editing.change("Turn photo", { arrangement: first.freeform.reshaped("b", { angle: 40 }) });
    first.editing.change("Resize photo", { arrangement: first.freeform.reshaped("f", { width: 0.9 }, true) });
    const handMade = first.editing.choices.arrangement!;
    first.resize(1080, 1920);
    const story = first.editing.choices.arrangement!;
    expect(story.tiles.map(({ photoId }) => photoId)).not.toEqual(handMade.tiles.map(({ photoId }) => photoId)); // Or this tests nothing.

    const second = visit(first.editing.choices);
    second.resize(3000, 2000);
    expect(second.editing.choices.arrangement).toEqual(handMade);

    const third = visit(first.editing.choices);
    third.freeform.nudge("d", { x: 1, y: 0 }, false);
    const fourth = visit(third.editing.choices);
    fourth.resize(3000, 2000);
    const { tiles } = fourth.editing.choices.arrangement!;
    expect(tiles.map(({ photoId }) => photoId)).toEqual(handMade.tiles.map(({ photoId }) => photoId));
    for (const [i, tile] of tiles.entries()) if (tile.photoId !== "d") expect(tile).toEqual(handMade.tiles[i]);

    const fifth = visit({ ...first.editing.choices, photoIds: [...ids.slice(1), "new"] }); // Without the first one.
    fifth.freeform.nudge("d", { x: 1, y: 0 }, false);
    fifth.resize(3000, 2000);
    const others = (tiles: Arrangement["tiles"]) => tiles.filter(({ photoId }) => !["a", "d", "new"].includes(photoId));
    expect(others(fifth.editing.choices.arrangement!.tiles)).toEqual(others(handMade.tiles));
  });

  it("gives the first size back when a photo was put over the edge in another one, and a new photo the place of an old one", () => {
    const ids = ["a", "b", "c", "d", "e", "f", "g", "h", "i"];
    const { editing, freeform, drag } = startWith(ids);
    const canvas = createOtherCanvas(() => ({ placements: [], angles: [] }), freeform);
    const resize = (width: number, height: number) => editing.change("Size", { size: { width, height, unit: "px" }, ...canvas.move(editing.choices, { width, height, unit: "px" }) });
    const tiles = () => editing.choices.arrangement!.tiles;
    editing.change("Layout", { layout: { kind: "grid", columns: "auto" } });
    resize(1080, 1920);
    freeform.start();
    freeform.nudge("a", { x: 1, y: 0 }, false);
    const story = tiles();
    resize(3000, 2000);
    const wide = editing.choices;
    const others = (all: Arrangement["tiles"], id: string) => all.filter(({ photoId }) => photoId !== id);
    for (const id of ids.slice(1)) {
      const { x, width } = tiles().find(({ photoId }) => photoId === id)!;
      drag(id, (1500 - x) / 2, 0); // The view is half as large.
      freeform.drop();
      expect(tiles().find(({ photoId }) => photoId === id)!.x + width / 2, id).toBeGreaterThan(1500);
      resize(1080, 1920);
      expect(others(tiles(), id), id).toEqual(others(story, id));
      editing.change("Before", { size: wide.size, arrangement: wide.arrangement });
    }

    editing.change("Replace photo", { photoIds: ids.map((id) => (id === "b" ? "new" : id)), arrangement: withPhoto(editing.choices.arrangement!, "b", "new") });
    freeform.nudge("c", { x: 1, y: 0 }, false);
    resize(1080, 1920);
    expect(others(tiles(), "c")).toEqual(others(story, "c").map((tile) => (tile.photoId === "b" ? { ...tile, photoId: "new" } : tile)));
  });

  it("arranges up to 200 photos anew, and keeps more together, which would take too long", () => {
    for (const [count, isAnew] of [[200, true], [201, false]] as const) {
      const { editing, freeform, drag } = startWith(Array.from({ length: count }, (_, i) => `${i}`));
      freeform.start();
      drag("5", 3, 3);
      freeform.drop();
      const { choices } = editing;
      expect(freeform.arrangementIn(choices, { ...choices, size: { width: 1000, height: 3000, unit: "px" } }) !== choices.arrangement, `${count}`).toBe(isAnew);
    }
  });

  it("arranges anew inside of a frame too, and all of it fits there", () => {
    for (const kind of ["wood", "browser"] as const) for (const spacesFrom of ["gallery", null]) {
      const { editing, freeform, drag } = startWith(["a", "b", "c", "d", "e", "f", "g", "h", "i"]);
      editing.change("Collage frame", { collageFrame: startingFrame(kind, editing.choices.background), spacesFrom });
      freeform.start();
      drag("e", 3, 3);
      freeform.drop();
      const { choices } = editing;
      const tall: CollageChoices = { ...choices, size: { width: 1000, height: 3000, unit: "px" } };
      const anew = freeform.arrangementIn(choices, tall)!;
      expect(anew, kind).not.toBe(choices.arrangement);
      const inside = insideOf(tall);
      expect(anew.width / anew.height).toBeCloseTo(inside.width / inside.height, 5);
      for (const { x, width } of anew.tiles) expect(Math.abs(x) + width / 2).toBeLessThanOrEqual(anew.width / 2 + 1);
    }
  });

  it("keeps the whole of it together when most photos were moved", () => {
    const { editing, freeform, drag } = startWith(["a", "b", "c"]);
    freeform.start();
    for (const id of ["a", "b"]) (drag(id, 40, 30), freeform.drop());
    const first = editing.choices.arrangement;
    expect(freeform.arrangementIn(editing.choices, { ...editing.choices, size: { width: 1000, height: 3000, unit: "px" } })).toBe(first);
  });

  it("only passes a photo over or under one that it overlaps", () => {
    const { editing, freeform, drag, placed } = startWith(["a", "b"]);
    freeform.start();
    expect([freeform.canRestack("a", "front"), freeform.canRestack("b", "back")]).toEqual([false, false]);
    drag("a", 200, 0);
    freeform.drop();
    expect([freeform.canRestack("a", "front"), freeform.canRestack("a", "back")]).toEqual([true, false]);
    editing.change("Bring to front", { arrangement: freeform.restacked("a", "front") });
    expect(placed().photoIds).toEqual(["b", "a"]);
  });

  it("knows which photos were moved, turned or resized", () => {
    const { editing, freeform, drag } = startWith(["a", "b", "c", "d"]);
    expect([...freeform.movedIn(editing.choices)]).toEqual([]);
    freeform.start();
    expect([...freeform.movedIn(editing.choices)]).toEqual([]);
    drag("b", 60, 30);
    freeform.drop();
    expect([...freeform.movedIn(editing.choices)]).toEqual(["b"]);
    drag("d", 40, 40, "se");
    freeform.drop();
    expect([...freeform.movedIn(editing.choices)].sort()).toEqual(["b", "d"]);
    editing.undo();
    expect([...freeform.movedIn(editing.choices)]).toEqual(["b"]);
    // Nobody knows it of an arrangement from before its layout was noted.
    const { startedIn: _, ...old } = editing.choices.arrangement!;
    editing.change("Older", { arrangement: old });
    expect(freeform.movedIn(editing.choices).size).toBe(4);
  });
});
