import { describe, expect, it } from "vitest";
import { brightness, coveredAt, drawnLight, levelsAt, lightLimits, onSheet, shadeColors, shaded, shadeRows, sheetCorner, SHEET_UNITS, softened, startingLight } from "../src/light-and-shadow.ts";
import type { LightAndShadow, OnSheet, ShadeSheet } from "../src/light-and-shadow.ts";
import { keptIn, lightFor, tonesOf } from "../src/shade-place.ts";

const side = 64;
/** `covered` gets a place on the sheet, from 0 to 1. */
const sheetOf = (covered: (x: number, y: number) => number): ShadeSheet => {
  const level = Uint8Array.from({ length: side ** 2 }, (_, i) => 255 * covered((i % side + 0.5) / side, (Math.floor(i / side) + 0.5) / side));
  return { side, levels: [level, level, level, level] };
};
const everywhere = sheetOf(() => 1), nowhere = sheetOf(() => 0);
const canvas = { width: 300, height: 200 };
const placed = ([a, b, c, d, e, f]: OnSheet, x: number, y: number) => [a * x + c * y + e, b * x + d * y + f];
const rowsOf = (width: number, height: number, color: readonly [number, number, number, number]) => Uint8ClampedArray.from({ length: width * height * 4 }, (_, i) => color[i % 4]!);

describe("onSheet", () => {
  const corner = [sheetCorner.x / SHEET_UNITS, sheetCorner.y / SHEET_UNITS];
  it("hangs leaves into the collage from the corner that was chosen, whatever its shape, size and turn", () => {
    for (const [from, x, y] of [["top-right", 1, 0], ["top-left", 0, 0], ["bottom-right", 1, 1], ["bottom-left", 0, 1]] as const)
      for (const shape of [canvas, { width: 900, height: 1600 }, { width: 3000, height: 1000 }]) for (const turn of [-45, 0, 30]) for (const size of [50, 100, 200]) {
        const place = onSheet({ ...startingLight("palm"), from, turn, size }, shape);
        const [atX, atY] = placed(place, x, y);
        expect(atX).toBeCloseTo(corner[0]!, 9);
        expect(atY).toBeCloseTo(corner[1]!, 9);
        if (turn === 0) expect(placed(place, 0.5, 0.5)[0]).toBeLessThan(corner[0]!); // Into the collage.
      }
  });

  it("turns clockwise from each side, and is larger with more size", () => {
    /** Where a point of the sheet is on a square collage. */
    const shownAt = (light: LightAndShadow, x: number, y: number) => {
      const [a, b, c, d, e, f] = onSheet(light, { width: 100, height: 100 }), area = a * d - b * c;
      return [(d * (x - e) - c * (y - f)) / area, (a * (y - f) - b * (x - e)) / area] as const;
    };
    for (const from of ["top-right", "top-left", "bottom-right", "bottom-left"] as const) for (const kind of ["fern", "window"] as const) {
      const light: LightAndShadow = { ...startingLight(kind), from };
      const [middleX, middleY] = kind === "fern" ? corner as [number, number] : [0.5, 0.5];
      const [startX, startY] = shownAt(light, middleX, middleY);
      const angle = (turn: number) => {
        const [x, y] = shownAt({ ...light, turn }, middleX - 0.2, middleY + 0.1);
        return Math.atan2(y - startY, x - startX);
      };
      const turned = ((angle(10) - angle(0)) * 180) / Math.PI;
      expect((turned + 360) % 360, `${from} ${kind}`).toBeCloseTo(10, 0);
    }
    const [near, far] = [50, 200].map((size) => placed(onSheet({ ...startingLight("fern"), size }, canvas), 0, 0)[0]!);
    expect(corner[0]! - near!).toBeCloseTo((corner[0]! - far!) * 4, 9);
  });

  it("can be moved, so that it sways", () => {
    const light = startingLight("branch");
    const [still, moved] = [onSheet(light, canvas), onSheet(light, canvas, { x: 0.01, y: 0, turn: 0 })];
    expect(placed(still, 0.3, 0.3)[0]! - placed(moved, 0.3, 0.3)[0]!).toBeCloseTo(0.01 / SHEET_UNITS, 9);
  });
});

describe("brightness", () => {
  it("darkens the shade and never the light, cooler in the one and warmer in the other", () => {
    for (let strength: number = lightLimits.strength.min; strength <= 100; strength++) {
      const colors = shadeColors(strength);
      const [sun, shade] = [0, 1].map((covered) => [0, 1, 2].map((channel) => brightness(colors, channel, covered)));
      for (const bright of sun!) expect(bright).toBeGreaterThanOrEqual(1);
      for (const bright of shade!) expect(bright).toBeLessThan(1);
      expect(shade![0]).toBeLessThan(shade![2]!);
      expect(sun![0]).toBeGreaterThan(sun![2]!);
      for (let i = 0; i < 100; i++) for (const channel of [0, 1, 2]) expect(brightness(colors, channel, (i + 1) / 100)).toBeLessThan(brightness(colors, channel, i / 100));
    }
    const [red, green, blue] = shaded([1, 1, 1, 1], 35, 1);
    for (const value of [red, green, blue]) expect(value).toBeGreaterThan(1 - 0.34); // At most about a third darker.
  });
});

describe("shadeRows", () => {
  it("gives the same in bands as at once", () => {
    const drawn = drawnLight({ ...startingLight("palm"), turn: 20 }, sheetOf((x, y) => (Math.sin(x * 20) + Math.cos(y * 17) + 2) / 4));
    const whole = rowsOf(60, 40, [200, 120, 40, 255]), size = { width: 60, height: 40 };
    shadeRows(whole, size, 0, drawn);
    const bands = [0, 7, 30].map((top, i, tops) => {
      const rows = rowsOf(60, (tops[i + 1] ?? 40) - top, [200, 120, 40, 255]);
      shadeRows(rows, size, top, drawn);
      return [...rows];
    });
    expect(bands.flat()).toEqual([...whole]);
  });

  it("leaves white in the sun and what is see-through as they are", () => {
    const white = rowsOf(30, 20, [255, 255, 255, 255]);
    shadeRows(white, { width: 30, height: 20 }, 0, drawnLight(startingLight("window"), nowhere));
    expect(new Set(white)).toEqual(new Set([255]));
    for (const alpha of [0, 128]) {
      const rows = rowsOf(30, 20, [90, 90, 90, alpha]);
      shadeRows(rows, { width: 30, height: 20 }, 0, drawnLight(startingLight("window"), everywhere));
      for (let i = 0; i < rows.length; i += 4) {
        expect(rows[i + 3]).toBe(alpha);
        expect(rows[i]! < 90).toBe(alpha > 0);
      }
    }
  });

  it("has no steps in a soft edge", () => {
    const [width, height] = [4000, 6], rows = rowsOf(width, height, [240, 240, 240, 255]);
    shadeRows(rows, { width, height }, 0, drawnLight({ ...startingLight("canopy"), strength: 10, size: 200 }, sheetOf((x) => 0.2 + x * 0.6)));
    // Between two shades there is no line: everywhere, both are among each other.
    let [mixed, count] = [0, 0];
    for (let from = 0; from < width; from += 40, count++) {
      const values = new Set(Array.from({ length: 40 * height }, (_, i) => rows[((i % height) * width + from + Math.floor(i / height)) * 4]!));
      expect(values.size).toBeLessThanOrEqual(4);
      if (values.size > 1) mixed++;
    }
    expect(mixed / count).toBeGreaterThan(0.6);
  });
});

it("goes from one softness to the next without a jump", () => {
  const sheet: ShadeSheet = { side: 1, levels: [0, 80, 160, 240].map((value) => Uint8Array.of(value)) };
  const values = Array.from({ length: 101 }, (_, softness) => softened(sheet, softness)[0]!);
  expect([values[0], values[40], values[70], values[100]]).toEqual([0, 80, 160, 240]);
  for (let i = 1; i <= 100; i++) expect(values[i]! - values[i - 1]!).toBeLessThanOrEqual(3);
  expect(levelsAt(0)).toEqual([0, 1, 0]);
});

describe("lightFor", () => {
  const light = { skin: 80, features: 25 }, dark = { skin: 32, features: 14 };
  const faceAt = (x: number, y: number, tones = light) => ({ ...tones, area: { left: x * 300 - 15, right: x * 300 + 15, top: y * 200 - 20, bottom: y * 200 + 20 } });
  /** Dark near the corner that it hangs from. */
  const corner = sheetOf((x, y) => (Math.hypot(x - sheetCorner.x / SHEET_UNITS, y - sheetCorner.y / SHEET_UNITS) < 0.35 ? 1 : 0));

  it("comes from the side without faces, and else from the upper right", () => {
    expect(lightFor("palm", corner, canvas, [])).toEqual(startingLight("palm"));
    expect(lightFor("palm", corner, canvas, [faceAt(0.85, 0.2)]).from).toBe("top-left");
    expect(lightFor("palm", corner, canvas, [faceAt(0.85, 0.2), faceAt(0.15, 0.2)]).from).toBe("bottom-right");
    expect(lightFor("palm", corner, canvas, [faceAt(0.15, 0.2)], "top-left").from).toBe("top-left");
  });

  it("spares a dark face rather than a light one, and gets weaker when one loses too much", () => {
    const both = [faceAt(0.85, 0.2, dark), faceAt(0.15, 0.2), faceAt(0.85, 0.8), faceAt(0.15, 0.8)];
    expect(lightFor("palm", corner, canvas, both).from).toBe("top-left");
    const everyFace = [faceAt(0.5, 0.5, dark)];
    const { strength } = lightFor("palm", everywhere, canvas, everyFace);
    expect(strength).toBeLessThan(35);
    expect(strength).toBeGreaterThanOrEqual(20);
    expect(strength).toBeLessThanOrEqual(lightFor("palm", everywhere, canvas, [faceAt(0.5, 0.5)]).strength);
    expect(keptIn(dark, 35, 0)).toBeGreaterThan(0.9);
    expect(keptIn(dark, 35, 1)).toBeLessThan(keptIn(light, 35, 1));
  });

  it("reads how bright skin is from a small copy, also of a face at its edge", () => {
    const photo = (skin: number) => ({ width: 10, height: 10, pixels: Uint8Array.from({ length: 400 }, (_, i) => (i % 4 === 3 ? 255 : i / 4 % 17 === 0 ? 20 : skin)) });
    const face = { x: 0, y: 0, width: 1, height: 1 };
    expect(tonesOf(photo(220), face).skin).toBeGreaterThan(tonesOf(photo(90), face).skin + 30);
    expect(tonesOf(photo(220), { x: 0.99, y: 0.99, width: 0.5, height: 0.5 }).skin).toBeGreaterThan(0);
    expect(tonesOf(undefined, face).skin).toBeGreaterThan(0);
  });
});

it("finds the same shade at a point as in the rows", () => {
  const sheet = sheetOf((x) => x), drawn = drawnLight(startingLight("palm"), sheet);
  const covered = coveredAt(drawn.mask, side, onSheet(drawn.light, canvas), false, 0.5, 0.5);
  const rows = rowsOf(1, 1, [200, 200, 200, 255]);
  shadeRows(rows, { width: 1, height: 1 }, 0, { ...drawn, light: { ...drawn.light } });
  expect(covered).toBeGreaterThan(0);
  expect(rows[0]).toBeLessThan(205);
});
