import { expect, test } from "vitest";
import { startingChoices } from "../src/collage-choices.ts";
import { canRedo, canUndo, createEditing, reachablePhotoIds } from "../src/editing.ts";

const startEditing = (onChange = () => {}) => createEditing({ ...startingChoices, photoIds: ["a", "b"] }, onChange);

test("a cancelled drag leaves no step, and the rest of it is ignored until it ends", () => {
  let calls = 0;
  const editing = startEditing(() => calls++);
  editing.startDrag("Gap");
  editing.change("Gap", { gap: 20 });
  expect(canUndo(editing.history)).toBe(true);
  expect(editing.cancelDrag()).toBe(true);
  const callsBefore = calls;
  editing.change("Gap", { gap: 30 });
  expect(calls).toBe(callsBefore + 1); // The control still has to go back.
  expect(editing.choices.gap).toBe(startingChoices.gap);
  editing.endDrag();
  expect(canUndo(editing.history)).toBe(false);
  editing.change("Gap", { gap: 30 });
  expect(editing.choices.gap).toBe(30);
  expect(editing.cancelDrag()).toBe(false);
});

test("redo waits while a drag has changed something", () => {
  const editing = startEditing();
  editing.change("Gap", { gap: 20 });
  editing.undo();
  editing.startDrag("Margin");
  expect(canRedo(editing.history)).toBe(true);
  editing.change("Margin", { margin: 1 });
  expect(canRedo(editing.history)).toBe(false);
});

test("removed photos stay reachable as long as undo or redo can bring them back", () => {
  const editing = startEditing();
  editing.change("Remove photo", { photoIds: ["b"] });
  expect(reachablePhotoIds(editing.history)).toEqual(new Set(["a", "b"]));
  editing.undo();
  editing.change("Add 1 photo", { photoIds: ["a", "b", "c"] });
  editing.undo();
  expect(reachablePhotoIds(editing.history)).toEqual(new Set(["a", "b", "c"]));
  editing.change("Gap", { gap: 20 });
  expect(reachablePhotoIds(editing.history)).toEqual(new Set(["a", "b"]));
});

test("a forgotten step can't be redone", () => {
  const editing = startEditing();
  editing.change("Add 1 photo", { photoIds: ["a", "b", "broken"] });
  editing.forgetLastStep();
  expect(editing.choices.photoIds).toEqual(["a", "b"]);
  expect(canUndo(editing.history) || canRedo(editing.history)).toBe(false);
});
