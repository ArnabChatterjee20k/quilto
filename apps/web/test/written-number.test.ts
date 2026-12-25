import { expect, it } from "vitest";
import { unitsFor } from "../src/own-size.ts";
import { writtenNumber } from "../src/written-number.ts";

const cm = { ...unitsFor("cm"), "%": 0.4 };
const inches = unitsFor("in");

it("reads numbers, units, fractions and feet as people write them", () => {
  for (const [text, value] of [
    ["10", 10], [" 10.5 ", 10.5], ["29,7", 29.7], ["-3", -3], ["10 000", 10000], ["１２．５", 12.5], ["10 cm", 10], ["10cm", 10], [" 12.5 CM. ", 12.5], ["85 mm", 8.5],
    ["4 in", 10.16], ['4"', 10.16], ["4”", 10.16], ["1 inch", 2.54], ["25 %", 10], [".5cm", 0.5],
  ] as const) expect(writtenNumber(text, cm), text).toBeCloseTo(value, 9);
  for (const [text, value] of [
    ["8 1/2 in", 8.5], ["8 1/2", 8.5], ["8½", 8.5], ["8 ½ in", 8.5], ["8-1/2 in", 8.5], ["1/2 in", 0.5], ["8 1⁄2\"", 8.5], ["-8 1/2", -8.5], ["11 3/4 inches", 11.75],
    ["4'", 48], ["4’", 48], ["4 ft", 48], ["4 ft.", 48], ["1/2 ft", 6], ["4'6\"", 54], ["4' 6 1/2\"", 54.5], ["4'-6\"", 54], ["4 ft 6 in", 54], ["4'6''", 54], ["4'6", 54], ["25.4 cm", 10],
  ] as const) expect(writtenNumber(text, inches), text).toBeCloseTo(value, 9);
  expect(writtenNumber("300 px", unitsFor("px"))).toBe(300);
});

it("reads a comma or point before three digits as a thousand only in pixels", () => {
  const pixels = unitsFor("px");
  for (const [text, value] of [["1,080", 1080], ["1.350 px", 1350], ["10,000", 10000], ["1,000,000", 1e6], ["1,234.5", 1234.5], ["1,08", 1.08], ["0,500", 0.5], ["1080,5", 1080.5], ["1,0800", 1.08]] as const)
    expect(writtenNumber(text, pixels), text).toBe(value);
  for (const text of ["1,080.000,5", "1,080,00", "1,,080"]) expect(writtenNumber(text, pixels), text).toBeUndefined();
  expect(writtenNumber("1,080", cm)).toBe(1.08);
  expect(writtenNumber("1.080 in", inches)).toBe(1.08);
});

it("doesn't read what it doesn't understand", () => {
  for (const text of ["", ".", "10 kg", "10 px", "cm", "10 cm 5", "1 cm 2 mm", "abc", "8 12 in", "1 0", "8.5 1/2", "1/2/3", "1/0", "8 12/2", "1/", "/2", "10x15 cm", "10-12 cm", "1e1", "1.2.3", "1,234.5", "4'-", "4'6 cm", "4 cm 6 in", "--5", "2 constructor", "4'\"", "½½", "7\t000", "210\t297", "10\n000", "8\t1/2", "10\tcm"])
    expect(writtenNumber(text, cm), text).toBeUndefined();
  expect(writtenNumber("10 cm", unitsFor("px"))).toBeUndefined();
  expect(writtenNumber("4'6\"", unitsFor("px"))).toBeUndefined();
});

/** Adds up every number in the text, each with the unit after it. Undefined when a sign is left over. It is simpler than `writtenNumber`, and takes more. */
function sumOf(text: string): number | undefined {
  const inInches: Readonly<Record<string, number>> = { "'": 12, ft: 12, '"': 1, in: 1, cm: 1 / 2.54, mm: 0.1 / 2.54 };
  let sum = 0;
  let withoutUnit = 0;
  const left = text.replace(/(\d+) *\/ *(\d+)|½|\d{1,3}(?: \d{3})+(?!\d| *\/)\.?\d*|\d+\.?\d*|\.\d+|(?:'|"|ft|in|cm|mm)|(?<=[a-z])\.|[ -]/g, (part, over, under) => {
    const unit = inInches[part];
    if (unit) [sum, withoutUnit] = [sum + withoutUnit * unit, 0];
    else if (part === "½") withoutUnit += 1 / 2;
    else if (under) withoutUnit += over / under;
    else if (/\d/.test(part)) withoutUnit += Number(part.replaceAll(" ", ""));
    return "";
  });
  return left ? undefined : (/^ *-/.test(text) ? -1 : 1) * (sum + withoutUnit);
}

it("says what is written, or nothing, for any text", () => {
  let seed = 7;
  const below = (count: number) => (seed = (seed * 48271) % 2147483647) % count;
  const parts = ["1", "2", "8", "12", "3/4", "1/2", "½", " ", " ", " ", ".", "/", "-", "'", '"', "in", "ft", "cm", "mm", "0", "000", "x", "kg", "e", "+"];
  let read = 0;
  for (let i = 0; i < 200_000; i++) {
    const text = Array.from({ length: 1 + below(6) }, () => parts[below(parts.length)]).join("");
    const value = writtenNumber(text, inches);
    if (value === undefined) continue;
    read++;
    const sum = sumOf(text.replace(/''/g, '"').replace(/^( *)\+/, "$1"));
    expect(sum, `"${text}" was read as ${value}`).toBeDefined();
    expect(Math.abs(value - sum!), `"${text}" was read as ${value}, not ${sum}`).toBeLessThan(1e-6 * Math.max(1, Math.abs(value)));
  }
  expect(read).toBeGreaterThan(20_000);
});
