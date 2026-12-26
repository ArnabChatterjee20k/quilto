import { expect, test } from "vitest";
import { describe } from "../src/collage-list.ts";

const now = new Date(2026, 0, 1, 14, 5);
const at = (...date: [number, number, number, number, number]) => new Date(...date).getTime();

test("a kept collage is called by its words, or by the day it was last changed", () => {
  const line = (words: string | undefined, changedAt: number, photoCount = 200, isCopy = false, pageCount = 1) => Object.values(describe({ words, isCopy, photoCount, pageCount, changedAt }, now));
  expect(line(undefined, at(2026, 0, 1, 9, 3))).toEqual(["1 January", "200 photos, today 09:03"]);
  expect(line(undefined, at(2025, 11, 31, 23, 59), 1)).toEqual(["31 December 2025", "1 photo, yesterday 23:59"]);
  expect(line(undefined, at(2025, 5, 3, 0, 0), 1000)).toEqual(["3 June 2025", "1,000 photos, 00:00"]);
  expect(line(" Our\nyear ", at(2025, 5, 3, 0, 0))).toEqual(["Our year", "200 photos, 3 June 2025, 00:00"]);
  expect(line(" \n", at(2026, 0, 1, 9, 3))[0]).toBe("1 January");
  expect(line("Our year", at(2026, 0, 1, 9, 3), 2, true)).toEqual(["Our year (copy)", "2 photos, today 09:03"]);
  expect(line(undefined, at(2026, 0, 1, 9, 3), 2, true)[0]).toBe("1 January (copy)");
  expect(line("Our year", at(2026, 0, 1, 9, 3), 48, false, 5)).toEqual(["Our year", "48 photos, 5 pages, today 09:03"]);
  expect(line(undefined, 0)).toEqual(["Date unknown", "200 photos"]);
  expect(line("Our year", 0)).toEqual(["Our year", "200 photos, date unknown"]);
});
