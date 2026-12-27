import { describe, expect, test } from "vitest";
import { canHaveShape, photoShape } from "../src/photo-shape.ts";

const shapeOf = (...parts: string[]) => {
  const bytes = Uint8Array.from(Buffer.from(parts.join("").replaceAll(" ", ""), "hex"));
  return photoShape(new DataView(bytes.buffer));
};
const start = "ffd8";
const picture = "ffda";
const jfif = "ffe0 0010 4a46494600 0101 00 0001 0001 0000";
const size4000x3000 = "ffc0 0011 08 0bb8 0fa0 03 012200 021101 031101";
const exif = (orientation: number, littleEndian = false) => littleEndian
  ? `ffe1 0022 457869660000 49492a0008000000 0100 1201 0300 01000000 0${orientation}000000 00000000`
  : `ffe1 0022 457869660000 4d4d002a00000008 0001 0112 0003 00000001 000${orientation}0000 00000000`;

describe("photoShape", () => {
  test("a JPEG, also a progressive one and with padding between the parts", () => {
    expect(shapeOf(start, jfif, size4000x3000, picture)).toEqual({ width: 4000, height: 3000 });
    expect(shapeOf(start, jfif, "ffff", size4000x3000.replace("ffc0", "ffc2"), picture)).toEqual({ width: 4000, height: 3000 });
  });

  test("a JPEG that is stored on its side", () => {
    for (const orientation of [1, 2, 3, 4, 5, 6, 7, 8])
      for (const littleEndian of [false, true])
        expect(shapeOf(start, exif(orientation, littleEndian), size4000x3000, picture))
          .toEqual(orientation >= 5 ? { width: 3000, height: 4000 } : { width: 4000, height: 3000 });
  });

  test("only the first Exif part counts, also after the size, and nothing is said when browsers may not follow it", () => {
    const turned = { width: 3000, height: 4000 };
    expect(shapeOf(start, exif(6), exif(1), size4000x3000, picture)).toEqual(turned);
    expect(shapeOf(start, size4000x3000, exif(6), exif(1), picture)).toEqual(turned);
    expect(shapeOf(start, exif(1), exif(6), size4000x3000, picture)).toEqual({ width: 4000, height: 3000 });
    expect(shapeOf(start, exif(0), size4000x3000, picture)).toEqual({ width: 4000, height: 3000 });
    const odd = [exif(9), exif(6).replace("002a", "002b"), exif(6).replace("0112 0003", "0112 0004"), exif(6).replace("00000001 0006", "00000002 0006"),
      exif(6).replace("457869660000", "457869660001"), exif(6).replace("4d4d", "4d4e")];
    for (const part of odd) expect(shapeOf(start, part, size4000x3000, picture)).toBeUndefined();
  });

  test("a PNG, but not one that some browsers turn", () => {
    const png = "89504e470d0a1a0a 0000000d 49484452 00000280 000001e0 0806000000 00000000";
    const gamma = "00000004 67414d41 0000b18f 00000000";
    expect(shapeOf(png, gamma, "00000000 49444154")).toEqual({ width: 640, height: 480 });
    expect(shapeOf(png, gamma, "00000000 65584966 00000000 00000000 49444154")).toBeUndefined();
    expect(shapeOf(png, gamma)).toBeUndefined();
  });

  test("a picture that doesn't tell its shape can have any, one that does only its own, and other files have none", () => {
    const can = (file: string, width = 640, height = 480) => canHaveShape(new DataView(Uint8Array.from(Buffer.from(file.replaceAll(" ", ""), "hex")).buffer), { width, height });
    const png = "89504e470d0a1a0a 0000000d 49484452 00000280 000001e0 0806000000 00000000";
    expect([can(`${png} 00000000 49444154`), can(`${png} 00000000 49444154`, 480, 640)]).toEqual([true, false]);
    expect(can(`${png} 00000000 65584966 00000000 00000000 49444154`, 480, 640)).toBe(true); // As Safari and iPhones write them.
    for (const start of ["52494646 0a000000 57454250", "00000018 66747970 68656963", "474946383961"]) expect(can(start)).toBe(true);
    for (const other of ["", "00", "6e6f2070686f746f", "52494646 0a000000 57415645"]) expect(can(other)).toBe(false);
  });

  test("nothing for other files, empty photos, and files that end or break off early", () => {
    expect(shapeOf()).toBeUndefined();
    expect(shapeOf("00")).toBeUndefined();
    expect(shapeOf("52494646 00000000 57454250")).toBeUndefined();
    expect(shapeOf("89504e470d0a1a0a 0000000d 49484452 00000000 000001e0")).toBeUndefined();
    expect(shapeOf(start, "ffda 0008", size4000x3000)).toBeUndefined();
    expect(shapeOf(start, "ffe0 0000", "00000000")).toBeUndefined();
    const whole = [start, exif(6), size4000x3000, picture].join("").replaceAll(" ", "");
    for (let length = 0; length < whole.length; length += 2) expect(shapeOf(whole.slice(0, length)), `${length / 2} bytes`).toBeUndefined();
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
