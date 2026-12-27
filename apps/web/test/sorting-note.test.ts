import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createSortingNote } from "../src/sorting-note.ts";
import type { SortGroup } from "../src/sorting-out.ts";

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
function twoAlike(doubtfulIds: readonly string[] = []) {
  const search = { isUnderway: true, isSaying: false, sooner: [] as string[] }, onShown = vi.fn(), said: string[] = [];
  const note = createSortingNote({
    sortOut: () => [{ kind: "alike", photoIds: ["a", "b"], ...(search.isUnderway && doubtfulIds.length > 0 && { doubt: "faces to come", doubtfulIds }) }, { kind: "dark", photoIds: ["c"] }],
    state: "",
    look() {},
    isChosen: () => false,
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

test("one line is for all pages, and so is the answer", () => {
  const groups = [{ kind: "alike", photoIds: ["a", "b"], page: 1 }, { kind: "alike", photoIds: ["c", "d"], page: 2 }] as const;
  const note = createSortingNote({
    sortOut: () => groups, state: "", look() {}, isChosen: () => false, areFacesToCome: () => false, findFacesSooner() {}, isSaying: false,
  }, () => {}, (change) => change(), () => {});
  note.add(["a", "b", "c", "d"]);
  note.ask();
  expect(elements["#sorting-note-text"]!.textContent).toBe("2 photos on 2 pages look like others and could go.");
  note.answer();
  note.ask();
  expect(elements["#sorting-note"]!.hidden).toBe(true);
});

test("a line that came before the faces were known says how many could go once they are", () => {
  const { note, search, isHidden } = twoAlike(["b"]);
  vi.advanceTimersByTime(16_000);
  expect([isHidden(), elements["#sorting-note-text"]!.textContent]).toEqual([false, "Some photos look alike or dark."]);
  search.isUnderway = false;
  note.noteFaces();
  expect(elements["#sorting-note-text"]!.textContent).toBe("1 photo looks like another one and could go.");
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

test("the line is counted again once something it counts by has changed", () => {
  let groups: readonly SortGroup[] = [{ kind: "alike", photoIds: ["a", "b"] }, { kind: "alike", photoIds: ["c", "d"] }];
  const photos = { sortOut: () => groups, state: "one page", look() {}, isChosen: (id: string) => chosen === id, areFacesToCome: () => false, findFacesSooner() {}, isSaying: false };
  let chosen: string | undefined;
  const note = createSortingNote(photos, () => {}, (change) => change(), () => {}), text = () => elements["#sorting-note-text"]!.textContent;
  note.add(["a", "b", "c", "d"]);
  note.ask();
  expect(text()).toBe("2 photos look like others and could go.");
  groups = groups.map((group, i) => ({ ...group, page: i + 1 }));
  photos.state = "two pages";
  note.follow();
  expect(text()).toBe("2 photos on 2 pages look like others and could go.");
  [chosen, photos.state] = ["d", "one is locked"];
  note.follow();
  expect(text()).toBe("1 photo looks like another one and could go.");
});
