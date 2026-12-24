import { describe, expect, test } from "vitest";
import { dateTaken } from "../src/photo-date.ts";

const start = "ffd8";
const jfif = "ffe0 0010 4a46494600 0101 00 0001 0001 0000";
const size4000x3000 = "ffc0 0011 08 0bb8 0fa0 03 012200 021101 031101";
const exif = (orientation: number) => `ffe1 0022 457869660000 4d4d002a00000008 0001 0112 0003 00000001 000${orientation}0000 00000000`;

describe("dateTaken", () => {
  const text = (words: string) => Buffer.from(words, "latin1").toString("hex");
  const dated = (date: string, littleEndian = false) => littleEndian
    ? `ffe1 0048 457869660000 49492a0008000000 0100 6987 0400 01000000 1a000000 00000000 0100 0390 0200 14000000 2c000000 00000000 ${text(date)}00`
    : `ffe1 0048 457869660000 4d4d002a00000008 0001 8769 0004 00000001 0000001a 00000000 0001 9003 0002 00000014 0000002c 00000000 ${text(date)}00`;
  const dateOf = (...parts: string[]) => dateTaken(new DataView(Uint8Array.from(Buffer.from(parts.join("").replaceAll(" ", ""), "hex")).buffer));

  test("a photo with a date", () => {
    for (const littleEndian of [false, true])
      expect(dateOf(start, jfif, dated("2024:05:12 17:30:45", littleEndian), size4000x3000)).toBe(new Date(2024, 4, 12, 17, 30, 45).getTime());
  });

  test("nothing without one, without a clock and for files that break off", () => {
    expect(dateOf(start, jfif, size4000x3000)).toBeUndefined();
    expect(dateOf(start, exif(6), size4000x3000)).toBeUndefined();
    expect(dateOf(start, dated("0000:00:00 00:00:00"), size4000x3000)).toBeUndefined();
    expect(dateOf(start, dated("yesterday, at noon."), size4000x3000)).toBeUndefined();
    for (const broken of ["2024:13:45 99:99:99", "2024:02:31 10:00:00", "2023:02:29 10:00:00", "0024:01:01 00:00:00"]) expect(dateOf(start, dated(broken), size4000x3000), broken).toBeUndefined();
    expect(dateOf(start, dated("2024:02:29 10:00:00"), size4000x3000)).toBe(new Date(2024, 1, 29, 10).getTime());
    expect(dateOf("89504e47")).toBeUndefined();
    const whole = [start, dated("2024:05:12 17:30:45")].join("").replaceAll(" ", "");
    for (let length = 0; length < whole.length - 2; length += 2) expect(dateOf(whole.slice(0, length))).toBeUndefined();
  });
});
