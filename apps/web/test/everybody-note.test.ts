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

type Better = Awaited<ReturnType<CutPhotos["findBetter"]>>;
const isFine = { isMissingFine: false, isFreeform: false };
const rows = (leftCount = 0, use = () => {}): Better => ({ layoutName: "Rows", leftCount, use });

/** One photo is cut. */
function start() {
  const said: string[] = [];
  const state = { choices: { photoIds: ["a", "b"], ...isFine }, steps: [] as { label: string }[], cut: ["a"], searches: 0, isPlacedAlike: false, isWaiting: false, locked: [] as string[], found: (_: Better) => {} };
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
    findBetter: () => (state.searches++, new Promise((resolve) => (state.found = resolve))),
    dismiss: () => ([state.choices, state.isPlacedAlike] = [{ ...state.choices, isMissingFine: true }, true]),
    isLocked: (id) => state.locked.includes(id),
    lookAtThem() {},
  }, () => {}, (change) => change(), (text) => said.push(text));
  const [text, button] = [page.get("#everybody-note-text")!, page.get("#show-everybody")!];
  const answer = async (better: Better) => {
    state.found(better);
    await vi.advanceTimersByTimeAsync(0);
  };
  /** Trading places shows everybody. */
  const swap = (): Better => ({ layoutName: undefined, leftCount: 0, use() {
    state.choices = { ...state.choices, photoIds: [...state.choices.photoIds].reverse() };
    state.cut = [];
    state.steps = [...state.steps, { label: "Show everybody" }];
  } });
  return { note, state, said, text, button, answer, swap };
}
const isShown = () => !page.get("#everybody-note")!.hidden;
const press = (id: string) => page.get(id)!.dispatchEvent(new Event("click"));

it("says nothing until it is known what helps, and then offers only that", async () => {
  for (const [better, cut, says, offers] of [
    [rows(), ["a"], "1 photo doesn’t show everybody. It is whole in Rows.", "Use Rows"],
    [rows(), ["a", "b"], "2 photos don’t show everybody. Both are whole in Rows.", "Use Rows"],
    [rows(1), ["a", "b", "c"], "3 photos don’t show everybody. In Rows it is only 1.", "Use Rows"],
    [{ ...rows(), layoutName: undefined }, ["a", "b", "c"], "3 photos don’t show everybody.", "Show everybody"],
    [{ ...rows(1), layoutName: undefined }, ["a", "b", "c"], "3 photos don’t show everybody. In other places it is only 1.", "Show everybody"],
    [undefined, ["a", "b", "c"], "3 photos don’t show everybody. Another size can have a better place.", undefined],
  ] as [Better, string[], string, string | undefined][]) {
    const { note, state, said, text, button, answer } = start();
    state.cut = cut;
    note.look();
    expect([isShown(), note.better, said]).toEqual([false, undefined, []]);
    note.look();
    expect(state.searches).toBe(1);
    await answer(better);
    expect([isShown(), text.textContent, said, note.better]).toEqual([true, says, [says], offers]);
    expect(button.hidden ? undefined : button.textContent).toBe(offers);
    page.clear();
  }
});

it("names locked photos when only another layout helps, or nothing", async () => {
  const { note, state, text, answer } = start();
  [state.cut, state.locked] = [["a", "b", "c"], ["b"]];
  note.look();
  await answer(rows());
  expect(text.textContent).toBe("3 photos don’t show everybody. 1 of them is locked. All 3 are whole in Rows.");
});

it("keeps its place while it looks again after a change, and a press meanwhile counts if that still helps", async () => {
  for (const helps of [true, false]) {
    const { note, state, text, answer, swap } = start();
    note.look();
    await answer(swap());
    state.choices = { ...state.choices };
    note.look();
    expect([isShown(), text.textContent]).toEqual([true, "1 photo doesn’t show everybody."]);
    press("#show-everybody");
    expect(text.textContent).toBe("1 photo doesn’t show everybody. Looking at other places…");
    expect(state.steps).toEqual([]);
    await answer(helps ? swap() : rows());
    expect(state.steps.length).toBe(helps ? 1 : 0);
    expect([isShown(), note.better]).toEqual(helps ? [false, undefined] : [true, "Use Rows"]);
    page.clear();
  }
});

it("says nothing about the photos from before a change that ends the search, and looks at them again after a moment", async () => {
  for (const cut of [["a", "b"], []]) {
    const { note, state, said, text, answer } = start();
    note.look();
    [state.choices, state.cut] = [{ photoIds: ["a", "b"], ...isFine }, cut];
    await answer(undefined);
    expect(said).toEqual([]);
    await vi.advanceTimersByTimeAsync(400);
    expect(state.searches).toBe(cut.length > 0 ? 2 : 1);
    await answer(rows());
    expect([text.textContent, isShown()]).toEqual(cut.length > 0 ? ["2 photos don’t show everybody. Both are whole in Rows.", true] : ["", false]);
    page.clear();
  }
});

it("uses the layout that it offers after a change that leaves the photos where they are, also one during the search", async () => {
  for (const changesDuringSearch of [false, true]) {
    const { note, state, answer } = start();
    const use = vi.fn();
    const change = () => ([state.choices, state.isPlacedAlike] = [{ photoIds: ["a", "b"], ...isFine }, true]);
    note.look();
    if (changesDuringSearch) change();
    await answer(rows(0, use));
    if (!changesDuringSearch) change();
    note.look();
    expect(note.better).toBe("Use Rows");
    press("#show-everybody");
    expect([use.mock.calls.length, state.searches, note.isWanted]).toEqual([1, 1, true]);
  }
});

it("offers nothing from before once the photos are somewhere else, or faces of others were found", async () => {
  for (const change of [(state: ReturnType<typeof start>["state"]) => (state.choices = { photoIds: ["b", "a"], ...isFine }), (state: ReturnType<typeof start>["state"]) => (state.cut = ["a", "b"])]) {
    const { note, state, answer } = start();
    note.look();
    await answer(rows());
    change(state);
    note.look();
    expect([note.better, state.searches]).toEqual([undefined, 2]);
  }
});

it("waits in silence while another note counts more, and comes back after it", async () => {
  const { note, state, said, answer } = start();
  note.look();
  await answer(rows());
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

it("says nothing more after Dismiss, whichever are cut, until the choices say otherwise", async () => {
  const { note, state, answer } = start();
  note.look();
  await answer(rows());
  press("#dismiss-everybody-note");
  expect([isShown(), state.choices.isMissingFine]).toEqual([false, true]);
  [state.choices, state.cut, state.isPlacedAlike] = [{ ...state.choices, photoIds: ["b", "a"] }, ["b"], false];
  note.noteNewLook();
  note.follow();
  vi.advanceTimersByTime(400);
  expect([isShown(), note.isWanted, note.photoIds, state.searches]).toEqual([false, false, ["b"], 1]); // Export still counts them, and nothing is looked for.
  note.look(); // From there, somebody asks for them.
  await answer(rows());
  expect([isShown(), note.better]).toEqual([false, "Use Rows"]);
  state.choices = { photoIds: ["b", "a", "c"], ...isFine };
  note.look();
  await answer(rows());
  expect(isShown()).toBe(true);
});

it("wants everybody in the next presets too, says nothing about who is left there, but does after another change", async () => {
  const { note, state, answer, swap } = start();
  note.look();
  const before = state.choices;
  await answer(swap());
  note.useBetter();
  expect([isShown(), note.isWanted]).toEqual([false, true]);
  [state.choices, state.cut] = [{ photoIds: ["b", "a"], ...isFine }, ["a"]];
  note.noteNewLook();
  note.look();
  await answer(rows());
  expect(isShown()).toBe(false);
  [state.choices, state.cut] = [{ photoIds: ["b", "a"], ...isFine }, ["a", "b"]];
  note.look();
  await answer(rows());
  expect(isShown()).toBe(true);

  [state.choices, state.steps] = [before, []]; // Undo.
  expect(note.isWanted).toBe(false);
  note.look();
  await answer(rows());
  note.useBetter();
  expect(note.isWanted).toBe(true);
  state.choices = { photoIds: ["c"], ...isFine }; // Another collage.
  expect(note.isWanted).toBe(false);
});

describe("whether presets swap photos for everybody", () => {
  function wanted() {
    const { note, state, answer, swap } = start();
    const step = (label: string) => (state.steps = [...state.steps, { label }]);
    const useSwap = async () => {
      [state.choices, state.cut] = [{ ...state.choices }, ["a"]];
      note.look();
      await answer(swap());
      note.useBetter();
    };
    const useRows = async () => {
      [state.choices, state.cut] = [{ ...state.choices }, ["a"]];
      note.look();
      await answer(rows());
      note.useBetter();
    };
    return { note, state, step, useSwap, useRows, undo: () => (state.steps = state.steps.slice(0, -1)) };
  }

  it("ends with Dismiss, and undoing earlier steps doesn't bring it back", async () => {
    const { note, state, step, useSwap } = wanted();
    await useSwap();
    step("Preset");
    expect(note.isWanted).toBe(true);
    press("#dismiss-everybody-note");
    expect(note.isWanted).toBe(false);
    const [first] = state.steps;
    for (const steps of [[first!], [], [first!], [first!, { label: "Preset" }, { label: "Gap" }]]) {
      state.steps = steps;
      expect(note.isWanted, `${steps.length} steps`).toBe(false);
    }
    await useSwap();
    expect(note.isWanted).toBe(true);
  });

  it("ends when a photo is swapped or moved by hand, comes back when that is undone, and with the next answer", async () => {
    for (const label of ["Swap photos", "Move photo"]) {
      const { note, step, undo, useSwap } = wanted();
      await useSwap();
      step(label);
      expect(note.isWanted, label).toBe(false);
      step("Preset");
      expect(note.isWanted, label).toBe(false);
      await useSwap();
      expect(note.isWanted, label).toBe(true);
      undo();
      expect(note.isWanted, label).toBe(false);
      undo();
      undo();
      expect(note.isWanted, label).toBe(true);
    }
  });

  it("also with another layout, and once old steps are forgotten", async () => {
    const { note, state, step, undo, useRows } = wanted();
    step("Swap photos");
    await useRows();
    expect(note.isWanted).toBe(true);
    step("Move photo");
    expect(note.isWanted).toBe(false);
    undo();
    expect(note.isWanted).toBe(true);
    state.steps = Array.from({ length: maxUndoSteps }, () => ({ label: "Preset" }));
    await useRows();
    state.steps = [...state.steps.slice(1), { label: "Swap photos" }];
    expect(note.isWanted).toBe(false);
  });
});
