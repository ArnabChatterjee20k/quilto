import { afterEach, beforeEach, expect, it, vi } from "vitest";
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
  const state = { choices: { photoIds: ["a", "b"] }, cut: ["a"], searches: 0, found: (_: Layout) => {}, swap() {} };
  const note = createEverybodyNote({
    find: () => state.cut,
    get choices() {
      return state.choices;
    },
    isChanging: false,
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

const isShown = () => !page.get("#everybody-note")!.hidden;
const press = (id: string) => page.get(id)!.dispatchEvent(new Event("click"));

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
  state.swap = () => ([state.choices, state.cut] = [{ photoIds: ["b", "a"] }, []]);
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

  state.choices = before; // Undo.
  expect(note.isWanted).toBe(false);
  note.showEverybody();
  state.choices = { photoIds: ["c"] }; // Another collage.
  expect(note.isWanted).toBe(false);
});
