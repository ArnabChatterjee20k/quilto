import { expect, it, vi } from "vitest";
import { unitsFor } from "../src/own-size.ts";

vi.mock("@ui-sdk/web/number-input", () => ({}));
const { withoutUnit } = await import("../src/typed-number.ts");

it("reads a number with its unit, and never one unit as another", () => {
  const cm = { ...unitsFor("cm"), "%": 0.4 };
  for (const [text, value] of [["10 cm", 10], ["10cm", 10], [" 12.5 CM. ", 12.5], ["85 mm", 8.5], ["4 in", 10.16], ['4"', 10.16], ["1 inch", 2.54], ["25 %", 10], [".5cm", 0.5]] as const)
    expect(withoutUnit(text, cm), text).toBeCloseTo(value, 9);
  for (const text of ["10", " 10.5 ", "-3", "", "."]) expect(withoutUnit(text, cm), text).toBeUndefined();
  for (const text of ["10 kg", "10 px", "cm", "10 cm 5", "1 cm 2 mm", "abc"]) expect(withoutUnit(text, cm), text).toBe("unknown");
  expect(withoutUnit("25.4 cm", unitsFor("in"))).toBeCloseTo(10, 9);
  expect(withoutUnit("300 px", unitsFor("px"))).toBe(300);
  expect(withoutUnit("10 cm", unitsFor("px"))).toBe("unknown");
});
