import { collagePresets } from "@quilto/engine";
import type { CollageText } from "@quilto/engine";
import { expect, test } from "vitest";
import { presetTitles, unchangedTitle, yearOfMost } from "../src/preset-titles.ts";

const taken = (year: number) => ({ at: new Date(year, 5, 1).getTime(), isOfFile: false });
const ofFile = (year: number) => ({ ...taken(year), isOfFile: true });

test("every preset for an occasion has a title, and no other", () => {
  expect(Object.keys(presetTitles).sort()).toEqual(collagePresets.filter(({ group, layout }) => group === "Occasions" && !(layout.kind === "shape" && layout.form === "letters")) /* Those are a title themselves. */.map(({ id }) => id).sort());
});

test("the year is that in which most photos were taken, and there is none without their dates", () => {
  expect(yearOfMost([taken(2025), taken(2026), taken(2026), null, undefined])).toBe(2026);
  expect(yearOfMost([taken(2024), taken(2025)])).toBe(2025);
  expect(yearOfMost([taken(2024), ofFile(2026), ofFile(2026)])).toBe(2024);
  expect(yearOfMost([ofFile(2023), null, undefined])).toBeUndefined();
});

test("a title is still the offered one only word for word", () => {
  const text = (words: string, titleAt?: "top"): CollageText => ({
    id: words, words, x: 0.5, y: 0.5, width: 0.5, size: 0.07, angle: 0, font: "oswald", color: [0, 0, 0, 1], align: "center", backing: { kind: "none" }, ...(titleAt && { titleAt }),
  });
  const found = (...texts: CollageText[]) => unchangedTitle(texts, () => 2026)?.words;
  expect(found(text("With love", "top"))).toBe("With love");
  expect(found(text("With love"))).toBe("With love"); // In Freeform it isn't beside the photos.
  expect(found(text("With love, Mia", "top"))).toBeUndefined();
  expect(found(text("Rome", "top"), text("Travel"))).toBeUndefined();
  expect(found(text("2026", "top"))).toBe("2026");
  expect(found(text("2025", "top"))).toBeUndefined();
  expect(found()).toBeUndefined();
});
