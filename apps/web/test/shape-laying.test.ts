import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { shapeOrderInSteps, startingChoices, withShapeOrder } from "../src/collage-choices.ts";
import type { CollageChoices } from "../src/collage-choices.ts";
import { createEditing } from "../src/editing.ts";
import type { Editing } from "../src/editing.ts";
import { createShapeLaying } from "../src/shape-laying.ts";
import type { ShapeLaying } from "../src/shape-laying.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const face = { x: 0.1, y: 0.1, width: 0.8, height: 0.8 };
const photosOf = ({ photoIds }: CollageChoices) => photoIds.map((id, i) => ({ id, width: 3, height: 4, ...(i % 2 === 0 && { crop: { zoom: 1, faces: [face] } }) }));
const start: CollageChoices = { ...startingChoices, photoIds: Array.from({ length: 40 }, (_, i) => `${i}`) };
const heart = { layout: { kind: "shape", form: "heart" } } as const, star = { layout: { kind: "shape", form: "star" } } as const;

/** Every look at the clock takes 5 ms, so that no search is done at once. */
function slowly(): { editing: Editing; laying: ShapeLaying } {
  let now = 0;
  vi.spyOn(performance, "now").mockImplementation(() => (now += 5));
  const laying: ShapeLaying = createShapeLaying(
    ({ layout, photoIds }) => [editing.choices, ...editing.history.undoSteps.map(({ state }) => state), ...editing.history.redoSteps.map(({ state }) => state)].some((choices) => choices.layout === layout && choices.photoIds === photoIds),
    ({ layout, photoIds }, laid) => editing.correctLayout(layout, photoIds, laid.layout));
  const editing: Editing = createEditing(start, () => {}, (after, before) => laying.begin(after, shapeOrderInSteps(after, before, photosOf), false));
  return { editing, laying };
}
const orderIn = (choices: CollageChoices) => (choices.layout.kind === "shape" ? choices.layout.order : undefined);
const inOneGo = (changed: Partial<CollageChoices>) => orderIn(withShapeOrder({ ...start, ...changed }, start, photosOf));

test("a new shape is there at once, and its photos get the same places later as in one go", () => {
  const { editing, laying } = slowly();
  editing.change("Shape", heart);
  expect(laying.isUnderway).toBe(true);
  expect(orderIn(editing.choices)).toBeUndefined();
  vi.runAllTimers();
  expect(laying.isUnderway).toBe(false);
  expect(inOneGo(heart)).toBeDefined();
  expect(orderIn(editing.choices)).toEqual(inOneGo(heart));
  expect(editing.history.undoSteps).toHaveLength(1);
});

test("a shape that was left before it was laid is laid in its undo step, and one that nobody can come back to isn't", () => {
  const { editing } = slowly();
  editing.change("Shape", heart);
  editing.change("Shape", star);
  vi.runAllTimers();
  expect(orderIn(editing.choices)).toEqual(inOneGo(star));
  editing.undo();
  expect(orderIn(editing.choices)).toEqual(inOneGo(heart));
  const written: string[] = [];
  let step = 0;
  const laying = createShapeLaying(({ layout }) => layout === star.layout, ({ layout }) => written.push((layout as typeof star.layout).form));
  const endless = { next: () => (step++ < 99 ? { value: undefined } : { value: start, done: true as const }) };
  laying.begin({ ...start, ...heart }, endless, false);
  vi.runAllTimers();
  expect(written).toEqual([]);
});

test("whoever needs it now gets it in one go", () => {
  const { editing, laying } = slowly();
  editing.change("Shape", heart);
  laying.finish();
  expect(laying.isUnderway).toBe(false);
  expect(orderIn(editing.choices)).toEqual(inOneGo(heart));
  expect(orderIn(laying.begin({ ...start, ...star }, shapeOrderInSteps({ ...start, ...star }, start, photosOf), true))).toEqual(inOneGo(star));
});
