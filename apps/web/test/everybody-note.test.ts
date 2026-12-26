import { maxUndoSteps } from "@quilto/engine";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createEverybodyNote } from "../src/everybody-note.ts";
import type { CutPhotos } from "../src/everybody-note.ts";

/** The parts of the page that the note uses. */
const page = new Map<string, EventTarget & { hidden: boolean; textContent: string }>();
beforeEach(() => {
  vi.useFakeTimers();
  page.clear();
  vi.stubGlobal("document", {
    querySelector(id: string) {
      if (!page.has(id)) page.set(id, Object.assign(new EventTarget(), { hidden: true, textContent: "", toggleAttribute() {}, querySelector: () => null }));
      return page.get(id);
    },
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

type Layout = Awaited<ReturnType<CutPhotos["betterLayout"]>>;

/** One photo is cut, and swapping doesn't help. */
function start() {
  const said: string[] = [];
<<<<<<< HEAD
  const state = { choices: { photoIds: ["a", "b"] }, steps: [] as { label: string }[], cut: ["a"], searches: 0, isPlacedAlike: false, found: (_: Layout) => {}, swap() {} };
=======
  const state = { choices: { photoIds: ["a", "b"] }, steps: [] as { label: string }[], cut: ["a"], searches: 0, isWaiting: false, found: (_: Layout) => {}, swap() {} };
>>>>>>> origin/main
  const note = createEverybodyNote({
    find: () => state.cut,
    get choices() {
      return state.choices;
    },
    get steps() {
      return state.steps;
    },
    arePlacedAsWith: (choices) => choices === state.choices || state.isPlacedAlike,
    isChanging: false,
    get isWaiting() {
      return state.isWaiting;
    },
    showEverybody: () => state.swap(),
    betterLayout: () => (state.searches++, new Promise((resolve) => (state.found = resolve))),
    isLocked: () => false,
    lookAtThem() {},
  }, () => {}, (change) => change(), (text) => said.push(text));
  const [text, button] = [page.get("#everybody-note-text")!, page.get("#show-everybody")!];
  const answer = async (layout: Layout) => {
    state.found(layout);
    await vi.advanceTimersByTimeAsync(0);
  };
  return { note, state, said, text, button, answer };
}

it("says that it looks for a layout, asks once, and says and offers what it found", async () => {
  const { note, state, said, text, button, answer } = start();
  note.showEverybody();
  expect(text.textContent).toContain("Looking at other layouts…");
  expect([button.hidden, button.textContent]).toEqual([false, "Show everybody"]);
  button.dispatchEvent(new Event("click"));
  expect([state.searches, said.length]).toEqual([1, 0]);
  await answer({ name: "Rows", use() {} });
  expect(said).toEqual(["1 photo doesn’t show everybody. The Rows layout shows everybody."]);
  expect([button.hidden, button.textContent]).toEqual([false, "Use Rows"]);
});

it("says nothing about the photos from before a change that ends the search, and looks at them again after a moment", async () => {
  for (const cut of [["a", "b"], []]) {
    const { note, state, said, text, button, answer } = start();
    note.showEverybody();
    [state.choices, state.cut] = [{ photoIds: ["a", "b"] }, cut];
    await answer(undefined);
    expect(said).toEqual([]);
    await vi.advanceTimersByTimeAsync(400);
    expect(text.textContent).toBe(cut.length > 0 ? "2 photos don’t show everybody." : "");
    expect(page.get("#everybody-note")!.hidden).toBe(cut.length === 0);
    button.dispatchEvent(new Event("click"));
    expect(state.searches).toBe(cut.length > 0 ? 2 : 1); // It can be asked for again.
  }
});

it("uses the layout that it offers after a change that leaves the photos where they are, also one during the search", async () => {
  for (const changesDuringSearch of [false, true]) {
    const { note, state, button, answer } = start();
    const use = vi.fn();
    const change = () => ([state.choices, state.isPlacedAlike] = [{ photoIds: ["a", "b"] }, true]);
    note.showEverybody();
    if (changesDuringSearch) change();
    await answer({ name: "Rows", use });
    if (!changesDuringSearch) change();
    note.look();
    expect(button.textContent).toBe("Use Rows");
    button.dispatchEvent(new Event("click"));
    expect([use.mock.calls.length, state.searches]).toEqual([1, 1]);
  }
});

it("offers the layout no more once the photos are somewhere else", async () => {
  const { note, state, button, answer } = start();
  const use = vi.fn();
  note.showEverybody();
  await answer({ name: "Rows", use });
  state.choices = { photoIds: ["b", "a"] };
  note.look();
  expect(button.textContent).toBe("Show everybody");
  button.dispatchEvent(new Event("click"));
  expect([use.mock.calls.length, state.searches]).toEqual([0, 2]);
});

const isShown = () => !page.get("#everybody-note")!.hidden;
const press = (id: string) => page.get(id)!.dispatchEvent(new Event("click"));

it("waits in silence while another note counts more, and comes back after it", () => {
  const { note, state, said } = start();
  note.look();
  expect(isShown()).toBe(true);
  state.isWaiting = true;
  note.letOtherGoFirst();
  expect(isShown()).toBe(false);
  note.look();
  expect([isShown(), note.photoIds, said.length]).toEqual([false, ["a"], 1]); // Export still counts them.
  state.isWaiting = false;
  note.letOtherGoFirst();
  vi.advanceTimersByTime(400);
  expect([isShown(), said.length]).toEqual([true, 2]);
});

it("says nothing more after Dismiss until photos are added, whichever are cut", () => {
  const { note, state } = start();
  note.look();
  expect(isShown()).toBe(true);
  press("#dismiss-everybody-note");
  [state.choices, state.cut] = [{ photoIds: ["b", "a"] }, ["b"]];
  note.noteNewLook();
  note.look();
  expect([isShown(), note.isWanted, note.photoIds]).toEqual([false, false, ["b"]]); // Export still counts them.
  state.choices = { photoIds: ["b", "a", "c"] };
  note.look();
  expect(isShown()).toBe(true);
});

it("wants everybody in the next presets too, says nothing about who is left there, but does after another change", async () => {
  const { note, state, answer } = start();
  note.look();
  state.swap = () => ([state.choices, state.cut, state.steps] = [{ photoIds: ["b", "a"] }, [], [{ label: "Show everybody" }]]);
  const before = state.choices;
  note.showEverybody();
  expect([isShown(), note.isWanted]).toEqual([false, true]);
  await answer(undefined);
  [state.choices, state.cut] = [{ photoIds: ["b", "a"] }, ["a"]];
  note.noteNewLook();
  note.look();
  expect(isShown()).toBe(false);
  [state.choices, state.cut] = [{ photoIds: ["b", "a"] }, ["a", "b"]];
  note.look();
  expect(isShown()).toBe(true);

  [state.choices, state.steps] = [before, []]; // Undo.
  expect(note.isWanted).toBe(false);
  note.showEverybody();
  state.choices = { photoIds: ["c"] }; // Another collage.
  expect(note.isWanted).toBe(false);
});

describe("whether presets swap photos for everybody", () => {
  function wanted() {
    const { note, state } = start();
    const step = (label: string) => (state.steps = [...state.steps, { label }]);
    state.swap = () => {
      state.choices = { photoIds: [...state.choices.photoIds].reverse() };
      step("Show everybody");
    };
    note.look();
    return { note, state, step, undo: () => (state.steps = state.steps.slice(0, -1)) };
  }

  it("ends with Dismiss, and undoing earlier steps doesn't bring it back", () => {
    const { note, state, step } = wanted();
    note.showEverybody();
    step("Preset");
    expect(note.isWanted).toBe(true);
    press("#dismiss-everybody-note");
    expect(note.isWanted).toBe(false);
    const [first] = state.steps;
    for (const steps of [[first!], [], [first!], [first!, { label: "Preset" }, { label: "Gap" }]]) {
      state.steps = steps;
      expect(note.isWanted, `${steps.length} steps`).toBe(false);
    }
    note.showEverybody();
    expect(note.isWanted).toBe(true);
  });

  it("ends when a photo is swapped or moved by hand, comes back when that is undone, and with the next answer", () => {
    for (const label of ["Swap photos", "Move photo"]) {
      const { note, step, undo } = wanted();
      note.showEverybody();
      step(label);
      expect(note.isWanted, label).toBe(false);
      step("Preset");
      expect(note.isWanted, label).toBe(false);
      note.showEverybody();
      expect(note.isWanted, label).toBe(true);
      undo();
      expect(note.isWanted, label).toBe(false);
      undo();
      undo();
      expect(note.isWanted, label).toBe(true);
    }
  });

  it("also when nothing could be swapped, so there was no step, and once old steps are forgotten", () => {
    const { note, state, step, undo } = wanted();
    step("Swap photos");
    state.swap = () => {};
    note.showEverybody();
    expect(note.isWanted).toBe(true);
    step("Move photo");
    expect(note.isWanted).toBe(false);
    undo();
    expect(note.isWanted).toBe(true);
    state.steps = Array.from({ length: maxUndoSteps }, () => ({ label: "Preset" }));
    note.showEverybody();
    state.steps = [...state.steps.slice(1), { label: "Swap photos" }];
    expect(note.isWanted).toBe(false);
  });
});
