import { describe, expect, it } from "vitest";
import { placePhotos, placeTiles } from "@quilto/engine";
import type { Photo, View } from "@quilto/engine";
import { collageFrom, startingChoices, withoutPhotos } from "../src/collage-choices.ts";
import { createEditing } from "../src/editing.ts";
import { createFreeform } from "../src/freeform.ts";

const square = (id: string): Photo => ({ id, width: 100, height: 100 });

function startWith(ids: readonly string[], view: View = { scale: 0.5, offsetX: 10, offsetY: 20 }) {
  const editing = createEditing({ ...startingChoices, photoIds: ids }, () => {});
  const now = {
    get photos() {
      return editing.choices.photoIds.map(square);
    },
    get collage() {
      return collageFrom(editing.choices, editing.choices.photoIds.length);
    },
    view,
    windowWidth: 1200,
  };
  const freeform = createFreeform(editing, now);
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
    expect(freeform.shapeOf("b")!.angle).toBeCloseTo(20, 3);
    freeform.dragTo({ x: x - 100, y });
    expect(freeform.shapeOf("b")!.angle).toBeCloseTo(-90, 3);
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
    const { width, height } = freeform.shapeOf("a")!;
    freeform.nudge("a", { x: -1, y: 0 }, true);
    expect(freeform.shapeOf("a")!.width).toBeLessThan(width);
    expect(freeform.shapeOf("a")!.height).toBeCloseTo(height, 6);
  });

  it("sets a size in parts of the canvas, and leaves the rest", () => {
    const { editing, freeform } = startWith(["a", "b"]);
    freeform.start();
    const { height } = freeform.shapeOf("a")!;
    editing.change("Resize photo", { arrangement: freeform.reshaped("a", { width: 0.25 }) });
    editing.change("Turn photo", { arrangement: freeform.reshaped("a", { angle: 30 }) });
    expect(freeform.shapeOf("a")).toEqual({ width: expect.closeTo(0.25, 5), height: expect.closeTo(height, 5), angle: 30 });
  });

  it("swaps two photos with their place, size, angle and stacking", () => {
    const { editing, freeform, placed } = startWith(["a", "b", "c"]);
    freeform.start();
    editing.change("Turn photo", { arrangement: freeform.reshaped("a", { angle: 30 }) });
    const { placements } = placed();
    editing.change("Swap photos", { arrangement: freeform.swapped("a", "c") });
    expect(placed().photoIds).toEqual(["c", "b", "a"]);
    expect(placed().placements).toEqual(placements);
    expect(freeform.shapeOf("c")!.angle).toBe(30);
  });

  it("keeps every other photo in place when photos come and go, and brings a removed one back where it was", () => {
    const { editing, freeform, drag, middle } = startWith(["a", "b", "c"]);
    freeform.start();
    drag("a", 80, 50);
    freeform.drop();
    editing.change("Add", { photoIds: ["a", "b", "c", "d", "e"], arrangement: freeform.arrangement });
    const places = ["a", "b", "c", "d", "e"].map(middle);
    editing.change("Remove photo", withoutPhotos({ ...editing.choices, arrangement: freeform.arrangement }, new Set(["b"])));
    expect(["a", "c", "d", "e"].map(middle)).toEqual([places[0], places[2], places[3], places[4]]);
    editing.change("Add", { photoIds: [...editing.choices.photoIds, "f"], arrangement: freeform.arrangement });
    expect(["a", "c", "d", "e"].map(middle)).toEqual([places[0], places[2], places[3], places[4]]);
    editing.undo();
    editing.undo();
    expect(["a", "b", "c", "d", "e"].map(middle)).toEqual(places);
  });

  it("goes on with a drag when a photo arrives", () => {
    const { editing, freeform, drag, placed } = startWith(["a", "b"]);
    freeform.start();
    drag("a", 80, 50);
    editing.change("Add", { photoIds: ["a", "b", "c"], arrangement: freeform.arrangement });
    freeform.dragTo({ x: 300, y: 300 });
    freeform.drop();
    expect(placed().photoIds).toEqual(["a", "b", "c"]);
  });

  it("starts tidy when none of the photos were there before", () => {
    const { editing, now, freeform, drag, placed } = startWith(["a", "b"]);
    freeform.start();
    drag("a", 80, 50);
    freeform.drop();
    editing.change("Start over", { photoIds: [], arrangement: freeform.arrangement });
    editing.change("Add", { photoIds: ["c", "d"], arrangement: freeform.arrangement });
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
    editing.change("Grid layout", { layout: { kind: "grid", columns: 1 }, isFreeform: false, arrangement: freeform.arrangement });
    freeform.start();
    expect(middle("a")).toEqual(moved);
    editing.change("Rows layout", { layout: startingChoices.layout });
    freeform.startAgain();
    expect(middle("a").x).toBeCloseTo(start.x, 1);
  });

  it("only passes a photo over or under one that it overlaps", () => {
    const { editing, freeform, drag, placed } = startWith(["a", "b"]);
    freeform.start();
    expect([freeform.canRestack("a", "forward"), freeform.canRestack("b", "backward")]).toEqual([false, false]);
    drag("a", 200, 0);
    freeform.drop();
    expect([freeform.canRestack("a", "forward"), freeform.canRestack("a", "backward")]).toEqual([true, false]);
    editing.change("Bring forward", { arrangement: freeform.restacked("a", "forward") });
    expect(placed().photoIds).toEqual(["b", "a"]);
  });
});
