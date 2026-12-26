import { collagePresets } from "@quilto/engine";
import { expect, test } from "vitest";
import { presetTitles, yearOfMost } from "../src/title-offer.ts";

const taken = (year: number) => ({ at: new Date(year, 5, 1).getTime(), isOfFile: false });
const ofFile = (year: number) => ({ ...taken(year), isOfFile: true });

test("every preset for an occasion has a title, and no other", () => {
  expect(Object.keys(presetTitles).sort()).toEqual(collagePresets.filter(({ group }) => group === "Occasions").map(({ id }) => id).sort());
});

test("the year is that in which most photos were taken, and there is none without their dates", () => {
  expect(yearOfMost([taken(2025), taken(2026), taken(2026), null, undefined])).toBe(2026);
  expect(yearOfMost([taken(2024), taken(2025)])).toBe(2025);
  expect(yearOfMost([taken(2024), ofFile(2026), ofFile(2026)])).toBe(2024);
  expect(yearOfMost([ofFile(2023), null, undefined])).toBeUndefined();
});
