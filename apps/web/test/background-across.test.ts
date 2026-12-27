import { describe, expect, it } from "vitest";
import { collageFrom, startingChoices } from "../src/collage-choices.ts";
import type { CollageChoices } from "../src/collage-choices.ts";
import { isJoined } from "../src/page-edges.ts";
import { spreadByDate, withPageMoved, withoutPage } from "../src/page-changes.ts";
import { choicesOfPage, withPageOpen } from "../src/pages.ts";

const gradient: CollageChoices["background"] = {
  kind: "linear-gradient", angle: 90, grain: 0, stops: [{ position: 0, color: [1, 0, 0, 1] }, { position: 1, color: [0, 0, 1, 1] }],
};
const three = (changes: Partial<CollageChoices> = {}) =>
  spreadByDate({ ...startingChoices, photoIds: Array.from({ length: 6 }, (_, i) => `photo-${i}`), background: gradient, isBackgroundAcross: true, ...changes }, 3, (id) => Math.floor(Number(id.slice(6)) / 2) * 86_400_000);
const partOf = (choices: CollageChoices) => collageFrom(choices, 2).pageAmong;

describe("one background across all pages", () => {
  it("has each page show its part, whichever is open, and in a new order too", () => {
    for (const open of [0, 1, 2]) {
      const choices = withPageOpen(three(), open);
      expect(partOf(choices)).toEqual({ index: open, count: 3 });
      expect([0, 1, 2].map((i) => partOf(choicesOfPage(choices, i)))).toEqual([0, 1, 2].map((index) => ({ index, count: 3 })));
    }
    const moved = withPageMoved(three(), 0, 2);
    expect(partOf(choicesOfPage(moved, 2))).toEqual({ index: 2, count: 3 });
    expect(partOf(withoutPage(three(), 2))).toEqual({ index: 0, count: 2 });
  });

  it("changes nothing when it is off, or with one page", () => {
    expect([0, 1, 2].map((i) => partOf(choicesOfPage(three({ isBackgroundAcross: false }), i)))).toEqual([undefined, undefined, undefined]);
    expect(partOf(choicesOfPage({ ...three(), pages: null }, 0))).toBeUndefined();
  });

  it("has all files be equally large where it shows", () => {
    expect(isJoined(choicesOfPage(three(), 1))).toBe(true);
    expect(isJoined(choicesOfPage(three({ background: startingChoices.background }), 1))).toBe(false);
  });
});
