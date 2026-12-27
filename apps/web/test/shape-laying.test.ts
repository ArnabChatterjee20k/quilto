import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { shapeOrderInSteps, startingChoices, withShapeOrder } from "../src/collage-choices.ts";
import type { CollageChoices } from "../src/collage-choices.ts";
import { createEditing } from "../src/editing.ts";
import type { Editing } from "../src/editing.ts";
import { withPageAdded } from "../src/page-changes.ts";
import { openPageIndex, pageCount } from "../src/pages.ts";
import { createShapeLaying } from "../src/shape-laying.ts";
import type { ShapeLaying } from "../src/shape-laying.ts";

/** As `isTyping`, whose file needs a page. */
const isTyping = (label: string | undefined) => label === "Edit letters";

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(crypto, "randomUUID").mockReturnValue("0-0-0-0-0"); // New pages are compared with each other.
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const face = { x: 0.1, y: 0.1, width: 0.8, height: 0.8 };
const photosOf = ({ photoIds }: CollageChoices) => photoIds.map((id) => ({ id, width: 3, height: 4, ...(Number(id) % 2 === 0 && { crop: { zoom: 1, faces: [face] } }) }));
const start: CollageChoices = { ...startingChoices, photoIds: Array.from({ length: 24 }, (_, i) => `${i}`) };
const heart = { layout: { kind: "shape", form: "heart" } } as const, star = { layout: { kind: "shape", form: "star" } } as const;
const lettersAs = (words: string) => ({ layout: { kind: "shape", form: "letters", words } }) as const;
const orderIn = ({ layout }: CollageChoices) => (layout.kind === "shape" ? layout.order : undefined);

interface Page {
  readonly editing: Editing;
  readonly laying: ShapeLaying;
  /** What a person does, as the page hears of it: whatever isn't typed into the field of the letters finishes the photos first. */
  act(does: (editing: Editing) => void): void;
}

/** Every look at the clock takes 5 ms with `isSlow`, so that no search is done at once. */
function pageThat(isSlow: boolean, first = start): Page {
  let now = 0;
  vi.spyOn(performance, "now").mockImplementation(() => (now += 5));
  const laying: ShapeLaying = createShapeLaying((from, to) => editing.finishLayout(from, to));
  const editing: Editing = createEditing(first, () => {}, (after, before) => laying.begin(after, shapeOrderInSteps(after, before, photosOf), !isSlow, before), undefined,
    (changed) => laying.settle(editing.history, changed?.layout, isTyping));
  return { editing, laying, act: (does) => (laying.finish(), does(editing)) };
}
const statesOf = ({ editing: { choices, history } }: Page) => JSON.parse(JSON.stringify([choices, history.undoSteps, history.redoSteps]));

test("a new shape is there at once, and its photos get the same places later as in one go", () => {
  const { editing, laying } = pageThat(true);
  editing.change("Shape", heart);
  expect(laying.isUnderway).toBe(true);
  expect(orderIn(editing.choices)).toBeUndefined();
  vi.runAllTimers();
  expect(laying.isUnderway).toBe(false);
  const inOneGo = orderIn(withShapeOrder({ ...start, ...heart }, start, photosOf));
  expect(inOneGo).toBeDefined();
  expect(orderIn(editing.choices)).toEqual(inOneGo);
  expect(editing.history.undoSteps).toHaveLength(1);
});

test("a shape that is left before its photos are laid is laid for Undo, and letters that somebody types on are not", () => {
  const { editing, laying } = pageThat(true);
  editing.change("Shape", heart);
  editing.change("Shape", star);
  editing.undo();
  expect(orderIn(editing.choices)).toEqual(orderIn(withShapeOrder({ ...start, ...heart }, start, photosOf)));
  editing.startDrag("Edit letters");
  editing.change("Edit letters", lettersAs("2"));
  const finish = vi.spyOn(editing, "finishLayout");
  editing.change("Edit letters", lettersAs("20"));
  expect(finish).not.toHaveBeenCalled();
  expect(laying.isUnderway).toBe(true);
});

/** What each does, then what has to be the same as when everything is done in one go. */
const cases: Record<string, readonly ((editing: Editing) => void)[]> = {
  "Undo of another size": [(editing) => editing.change("Shape", heart), (editing) => editing.change("Size", { size: "Story 9:16" }), (editing) => editing.undo()],
  "another page": [(editing) => editing.change("Add page", withPageAdded(editing.choices, undefined)), (editing) => editing.openPage(0), (editing) => editing.change("Shape", heart), (editing) => editing.openPage(1), (editing) => editing.openPage(0)],
  "Undo and Redo of pasted letters": [(editing) => editing.startDrag("Edit letters"), (editing) => editing.change("Edit letters", lettersAs("2027")), (editing) => editing.endDrag(), (editing) => editing.undo(), (editing) => editing.redo()],
  "Undo of pasted letters whose field is still in use": [(editing) => editing.startDrag("Edit letters"), (editing) => editing.change("Edit letters", lettersAs("2027")), (editing) => editing.undo(), (editing) => editing.redo()],
  "Undo and then another change": [(editing) => editing.change("Shape", heart), (editing) => editing.change("Shape", star), (editing) => editing.undo(), (editing) => editing.change("Gap", { gap: 9 })],
};
test.each(Object.entries(cases))("%s before the photos are laid gives the same as after it", (_, steps) => {
  const [slow, quick] = [pageThat(true), pageThat(false)];
  for (const step of steps) for (const { editing } of [slow, quick]) step(editing);
  slow.laying.finish();
  expect(statesOf(slow)).toEqual(statesOf(quick));
});

/** The same numbers in every run. */
function numbersFrom(seed: number): (most: number) => number {
  return (most) => {
    seed = (seed * 48271) % 2147483647;
    return seed % most;
  };
}

test("whatever somebody does, and however soon, all steps are the same as in one go", () => {
  const wereUnderway = new Set<string>();
  for (let seed = 1; seed <= 150; seed++) {
    const next = numbersFrom(seed * 7919);
    const [slow, quick] = [pageThat(true), pageThat(false)];
    const did: string[] = [];
    for (let i = 0; i < 10; i++) {
      const letter = "2A7♥"[next(4)]!, size = (["Square", "Story 9:16", "Photo 3:2"] as const)[next(3)]!, turn = 1 + next(20), page = next(2);
      const [name, does] = ([
        ["type", (editing) => {
          if (!isTyping(editing.history.gesture?.label)) editing.startDrag("Edit letters");
          const { layout } = editing.choices;
          const words = layout.kind === "shape" && layout.form === "letters" ? layout.words ?? "" : "";
          editing.change("Edit letters", { layout: { ...(layout.kind === "shape" ? layout : {}), ...lettersAs(words.length > 2 ? letter : words + letter).layout } });
        }],
        ["type", (editing) => editing.endDrag()],
        ["shape", (editing) => editing.change("Shape", [heart, star][page]!)],
        ["size", (editing) => editing.change("Size", { size })],
        ["photos", (editing) => editing.change("Shuffle", { photoIds: [...editing.choices.photoIds.slice(turn), ...editing.choices.photoIds.slice(0, turn)] })],
        ["undo", (editing) => editing.undo()],
        ["redo", (editing) => editing.redo()],
        ["add page", (editing) => pageCount(editing.choices) < 2 && editing.change("Add page", { ...withPageAdded(editing.choices, undefined), photoIds: start.photoIds.map((id) => `${Number(id) + 100}`) })],
        ["open page", (editing) => page < pageCount(editing.choices) && page !== openPageIndex(editing.choices) && editing.openPage(page)],
      ] as const satisfies readonly (readonly [string, (editing: Editing) => unknown])[])[next(9)]!;
      if (slow.laying.isUnderway) wereUnderway.add(name);
      did.push(name);
      for (const one of [slow, quick]) {
        if (name === "type") does(one.editing);
        else one.act(does);
      }
      // Sometimes a part of it is done before the next, sometimes all.
      for (let parts = next(4); parts > 0; parts--) vi.advanceTimersByTime(1);
      if (next(6) === 0) vi.runAllTimers();
    }
    slow.laying.finish();
    expect(statesOf(slow), `${seed}: ${did.join(", ")}`).toEqual(statesOf(quick));
  }
  expect([...wereUnderway].sort()).toEqual(["add page", "open page", "photos", "redo", "shape", "size", "type", "undo"]);
}, 200_000);
