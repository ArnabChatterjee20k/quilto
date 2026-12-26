import { expect, test } from "vitest";
import { reasonWhile, wordsFor } from "../src/suggestion-words.ts";

const on = (year: number, month: number, day: number, hour = 12) => new Date(year, month - 1, day, hour).getTime();

test("dates are said by what the photos span", () => {
  expect(wordsFor({ kind: "day", from: on(2026, 6, 13), isEvening: false }, 12)).toBe("One day in June");
  expect(wordsFor({ kind: "day", from: on(2026, 10, 3, 19), isEvening: true }, 12)).toBe("One evening in October");
  expect(wordsFor({ kind: "days", from: on(2026, 5, 3), to: on(2026, 5, 9), days: 6 }, 12)).toBe("6 days in May");
  expect(wordsFor({ kind: "days", from: on(2026, 5, 30), to: on(2026, 6, 2), days: 4 }, 12)).toBe("4 days in May and June");
  expect(wordsFor({ kind: "months", from: on(2026, 1, 3), to: on(2026, 10, 9) }, 12)).toBe("January to October");
  expect(wordsFor({ kind: "months", from: on(2025, 11, 3), to: on(2026, 3, 9) }, 12)).toBe("Nov 2025 to Mar 2026");
});

test("a count says how many photos there are", () => {
  expect(wordsFor({ kind: "count" }, 12)).toBe("Good for 12 photos");
  expect(wordsFor({ kind: "count" }, 1)).toBe("Good for 1 photo");
  expect(wordsFor({ kind: "faces" }, 12)).toBe("Many faces");
});

test("while the layout or the background is kept, the next reason that is still true takes over, or none", () => {
  const suggested = { presetId: "spotlight", reason: { kind: "first-large" }, otherReasons: [{ kind: "count" }, { kind: "dark" }] } as const;
  const kind = (keepLayout: boolean, keepBackground: boolean) => reasonWhile({ keepLayout, keepBackground }, suggested)?.kind;
  expect([kind(false, false), kind(false, true), kind(true, false), kind(true, true)]).toEqual(["first-large", "first-large", "dark", undefined]);
  expect(reasonWhile({ keepLayout: true, keepBackground: true }, { ...suggested, otherReasons: [{ kind: "groups" }] })).toEqual({ kind: "groups" });
});

test("one photo has colors of its own", () => {
  expect(wordsFor({ kind: "own-colors" }, 1)).toBe("Your photo’s colors");
  expect(wordsFor({ kind: "own-colors" }, 2)).toBe("Your photos’ colors");
});
