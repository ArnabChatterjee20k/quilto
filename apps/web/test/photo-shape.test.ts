import { describe, expect, test } from "vitest";
import { dateTaken, photoShape } from "../src/photo-shape.ts";

const shapeOf = (...parts: string[]) => {
  const bytes = Uint8Array.from(Buffer.from(parts.join("").replaceAll(" ", ""), "hex"));
  return photoShape(new DataView(bytes.buffer));
};
const start = "ffd8";
const jfif = "ffe0 0010 4a46494600 0101 00 0001 0001 0000";
const size4000x3000 = "ffc0 0011 08 0bb8 0fa0 03 012200 021101 031101";
const exif = (orientation: number, littleEndian = false) => littleEndian
  ? `ffe1 0022 457869660000 49492a0008000000 0100 1201 0300 01000000 0${orientation}000000 00000000`
  : `ffe1 0022 457869660000 4d4d002a00000008 0001 0112 0003 00000001 000${orientation}0000 00000000`;

describe("photoShape", () => {
  test("a JPEG, also a progressive one and with padding between the parts", () => {
    expect(shapeOf(start, jfif, size4000x3000)).toEqual({ width: 4000, height: 3000 });
    expect(shapeOf(start, jfif, "ffff", size4000x3000.replace("ffc0", "ffc2"))).toEqual({ width: 4000, height: 3000 });
  });

  test("a JPEG that is stored on its side", () => {
    for (const orientation of [1, 2, 3, 4, 5, 6, 7, 8])
      for (const littleEndian of [false, true])
        expect(shapeOf(start, exif(orientation, littleEndian), size4000x3000))
          .toEqual(orientation >= 5 ? { width: 3000, height: 4000 } : { width: 4000, height: 3000 });
  });

  test("a PNG", () => {
    expect(shapeOf("89504e470d0a1a0a 0000000d 49484452 00000280 000001e0 0806000000")).toEqual({ width: 640, height: 480 });
  });

  test("nothing for other files, empty photos, and files that end or break off early", () => {
    expect(shapeOf()).toBeUndefined();
    expect(shapeOf("00")).toBeUndefined();
    expect(shapeOf("52494646 00000000 57454250")).toBeUndefined();
    expect(shapeOf("89504e470d0a1a0a 0000000d 49484452 00000000 000001e0")).toBeUndefined();
    expect(shapeOf(start, "ffda 0008", size4000x3000)).toBeUndefined();
    expect(shapeOf(start, "ffe0 0000", "00000000")).toBeUndefined();
    const whole = [start, exif(6), size4000x3000].join("").replaceAll(" ", "");
    for (let length = 0; length < whole.length - 24; length += 2) expect(shapeOf(whole.slice(0, length)), `${length / 2} bytes`).toBeUndefined();
  });

  test("any bytes after a JPEG's start end without an error", () => {
    let seed = 1;
    for (let round = 0; round < 2000; round++) {
      const bytes = Uint8Array.from({ length: 200 }, (_, i) => {
        seed = (seed * 48271) % 2147483647;
        return i % 7 === 2 || seed % 5 === 0 ? 0xff : i % 7 === 3 ? [0xe1, 0xe0, 0xc0, 0xdb][seed % 4]! : seed % 256;
      });
      bytes.set([0xff, 0xd8]);
      if (round % 2) bytes.set(Buffer.from("ffe10040457869660000", "hex"), 2);
      expect(() => photoShape(new DataView(bytes.buffer))).not.toThrow();
    }
  });
});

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
    expect(dateOf("89504e47")).toBeUndefined();
    const whole = [start, dated("2024:05:12 17:30:45")].join("").replaceAll(" ", "");
    for (let length = 0; length < whole.length - 2; length += 2) expect(dateOf(whole.slice(0, length))).toBeUndefined();
  });
});
