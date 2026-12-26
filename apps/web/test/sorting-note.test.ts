import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createSortingNote } from "../src/sorting-note.ts";

type Elements = Record<string, { hidden: boolean; textContent: string; addEventListener(type: string, listener: () => void): void; checkVisibility(): boolean }>;
let elements: Elements;
beforeEach(() => {
  elements = {};
  vi.useFakeTimers();
  vi.stubGlobal("document", {
    querySelector: (name: string) => (elements[name] ??= { hidden: true, textContent: "", addEventListener() {}, checkVisibility() { return !this.hidden; } }),
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Two photos that are alike, and whether faces are still to be looked for in them. */
function twoAlike() {
  const search = { isUnderway: true, sooner: [] as string[] }, onShown = vi.fn();
  const note = createSortingNote({
    sortOut: () => [{ kind: "alike", photoIds: ["a", "b"] }, { kind: "dark", photoIds: ["c"] }],
    photoIds: ["a", "b", "c"],
    look() {},
    areFacesToCome: () => search.isUnderway,
    findFacesSooner: (photoIds) => search.sooner.push(...photoIds),
  }, onShown, (change) => change(), () => {});
  note.add(["a", "b", "c"]);
  note.ask();
  return { note, search, onShown, isHidden: () => elements["#sorting-note"]!.hidden };
}

test("the line waits for the faces in photos that are alike, and other notes wait for it", () => {
  const { note, search, isHidden } = twoAlike();
  expect(search.sooner).toEqual(["a", "b"]);
  note.noteFaces();
  expect([isHidden(), note.goesFirst]).toEqual([true, true]);
  search.isUnderway = false;
  note.noteFaces();
  expect([isHidden(), note.goesFirst]).toEqual([false, true]);
});

test("when finding faces never ends, the line comes anyway", () => {
  const { isHidden } = twoAlike();
  vi.advanceTimersByTime(14_000);
  expect(isHidden()).toBe(true);
  vi.advanceTimersByTime(2_000);
  expect(isHidden()).toBe(false);
});

test("others don't wait any longer when the person was at the photos before the line came", () => {
  const { note, search, onShown, isHidden } = twoAlike();
  note.answer();
  search.isUnderway = false;
  note.noteFaces();
  expect([isHidden(), note.goesFirst]).toEqual([true, false]);
  expect(onShown).toHaveBeenCalled();
});
