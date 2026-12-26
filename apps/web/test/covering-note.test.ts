import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createCoveringNote } from "../src/covering-note.ts";

/** The parts of the page that the note uses. */
const page = new Map<string, EventTarget & { hidden: boolean; textContent: string }>();
beforeEach(() => {
  page.clear();
  vi.stubGlobal("document", {
    querySelector(id: string) {
      if (!page.has(id)) page.set(id, Object.assign(new EventTarget(), { hidden: true, textContent: "" }));
      return page.get(id);
    },
  });
});
afterEach(() => vi.unstubAllGlobals());

const press = (id: string) => page.get(id)!.dispatchEvent(new Event("click"));

function start() {
  const state = { covering: ["star"], withoutPlace: [] as string[], choices: {}, shown: 0, smaller: [] as string[] };
  const note = createCoveringNote({
    find: () => ({ put: state.covering, withoutPlace: state.withoutPlace }),
    get choices() {
      return state.choices;
    },
    moveAway(ids) {
      state.covering = state.covering.filter((id) => !ids.includes(id));
      return true;
    },
    makeSmaller: (ids) => state.smaller.push(...ids) > 0,
  }, () => state.shown++, (change) => change(), () => {});
  return { note, state };
}

it("comes with each new look until somebody answers, and then only for another sticker", () => {
  const { note, state } = start();
  for (let i = 0; i < 3; i++) {
    state.choices = {};
    note.ask();
    note.follow();
    expect(note.isShown, `${i}`).toBe(true);
  }
  press("#dismiss-covering-note");
  expect(note.isShown).toBe(false);
  note.ask();
  expect(note.isShown).toBe(false);
  state.covering = ["star", "rose"];
  note.ask();
  expect([note.isShown, page.get("#covering-note-text")!.textContent]).toEqual([true, "A sticker covers a face."]);
  press("#move-covering");
  note.ask();
  expect(note.isShown).toBe(false);
  state.covering = ["star", "rose"]; // A text lies on it, so it couldn't make way in another look.
  note.ask();
  expect([note.isShown, page.get("#covering-note-text")!.textContent]).toEqual([true, "A sticker covers a face."]);
});

it("goes when the sticker covers no face any more, and says so to the one that waits behind it", () => {
  const { note, state } = start();
  note.ask();
  expect(state.shown).toBe(1);
  [state.choices, state.covering] = [{}, []];
  note.follow();
  expect([note.isShown, state.shown]).toEqual([false, 2]);
  note.ask();
  expect(state.shown).toBe(2);
});

it("asks about the stickers that can move first, then offers to make the others smaller, without a gap between", () => {
  const { note, state } = start();
  state.withoutPlace = ["cake", "bow"];
  note.ask();
  const button = () => page.get("#move-covering")!.textContent;
  expect(button()).toBe("Move it");
  press("#move-covering");
  expect([note.isShown, button(), page.get("#covering-note-text")!.textContent, state.shown]).toEqual([true, "Make smaller", "2 stickers cover faces.", 2]);
  press("#move-covering");
  expect([note.isShown, state.smaller]).toEqual([false, ["cake", "bow"]]);
  note.ask();
  expect(note.isShown).toBe(false);
  [state.covering, state.withoutPlace] = [["cake"], ["bow"]]; // Somebody put it on another face.
  note.ask();
  expect([note.isShown, button()]).toEqual([true, "Move it"]);
});
