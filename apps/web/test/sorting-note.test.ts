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
  const search = { isUnderway: true, isSaying: false, sooner: [] as string[] }, onShown = vi.fn(), said: string[] = [];
  const note = createSortingNote({
    sortOut: () => [{ kind: "alike", photoIds: ["a", "b"] }, { kind: "dark", photoIds: ["c"] }],
    photoIds: ["a", "b", "c"],
    look() {},
    areFacesToCome: () => search.isUnderway,
    findFacesSooner: (photoIds) => search.sooner.push(...photoIds),
    get isSaying() {
      return search.isSaying;
    },
  }, onShown, (change) => change(), (text) => said.push(text));
  note.add(["a", "b", "c"]);
  note.ask();
  return { note, search, said, onShown, isHidden: () => elements["#sorting-note"]!.hidden };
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

test("an answer is about the photos of the open page", () => {
  let photoIds = ["a", "b"];
  const note = createSortingNote({
    sortOut: () => [{ kind: "alike", photoIds }], get photoIds() { return photoIds; }, look() {}, areFacesToCome: () => false, findFacesSooner() {}, isSaying: false,
  }, () => {}, (change) => change(), () => {});
  note.add(["a", "b", "c", "d"]);
  photoIds = ["c", "d"];
  note.answer();
  note.ask();
  expect(elements["#sorting-note"]!.hidden).toBe(true);
  photoIds = ["a", "b"];
  note.ask();
  expect(elements["#sorting-note"]!.hidden).toBe(false);
});

test("the line comes and is said only once nothing else is said or underway", () => {
  const { note, search, said, onShown, isHidden } = twoAlike();
  [search.isUnderway, search.isSaying] = [false, true];
  note.noteFaces();
  vi.advanceTimersByTime(60_000);
  expect([isHidden(), said, note.goesFirst]).toEqual([true, [], true]);
  search.isSaying = false;
  vi.advanceTimersByTime(1000);
  expect([isHidden(), said.length]).toEqual([false, 1]);

  const other = twoAlike();
  elements["#sorting-note"]!.hidden = true;
  [other.search.isUnderway, other.search.isSaying] = [false, true];
  other.note.noteFaces();
  other.note.answer(); // The person was at the photos meanwhile.
  other.search.isSaying = false;
  vi.advanceTimersByTime(1000);
  expect([isHidden(), other.said, other.note.goesFirst]).toEqual([true, [], false]);
  expect(onShown).toHaveBeenCalled();
});
