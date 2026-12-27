import { describe, expect, it } from "vitest";
import { brightnessAt, brightnessOf, coveredAt, drawnLight, groupOf, isStanding, levelsAt, lightLimits, onSheet, shadeColors, shaded, shadeRows, shadeGroups, shadeNames, sheetCorner, SHEET_UNITS, softened, startingLight, timesOfDay } from "../src/light-and-shadow.ts";
import type { LightAndShadow, OnSheet, ShadeKind, ShadeSheet } from "../src/light-and-shadow.ts";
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
      const colors = shadeColors({ kind: "palm", strength });
      const [sun, shade] = [0, 1].map((covered) => [0, 1, 2].map((channel) => brightnessAt(colors, channel, covered)));
      for (const bright of sun!) expect(bright).toBeGreaterThanOrEqual(1);
      for (const bright of shade!) expect(bright).toBeLessThan(1);
      expect(shade![0]).toBeLessThan(shade![2]!);
      expect(sun![0]).toBeGreaterThan(sun![2]!);
      for (let i = 0; i < 100; i++) for (const channel of [0, 1, 2]) expect(brightnessAt(colors, channel, (i + 1) / 100)).toBeLessThan(brightnessAt(colors, channel, i / 100));
    }
    const [red, green, blue] = shaded([1, 1, 1, 1], startingLight("palm"), 1);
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
    expect(lightFor("palm", corner, canvas, [faceAt(0.15, 0.2)], false, "top-left").from).toBe("top-left");
  });

  it("spares a dark face rather than a light one, and gets weaker when one loses too much", () => {
    const both = [faceAt(0.85, 0.2, dark), faceAt(0.15, 0.2), faceAt(0.85, 0.8), faceAt(0.15, 0.8)];
    expect(lightFor("palm", corner, canvas, both).from).toBe("top-left");
    const everyFace = [faceAt(0.5, 0.5, dark)];
    const { strength } = lightFor("palm", everywhere, canvas, everyFace);
    expect(strength).toBeLessThan(35);
    expect(strength).toBeGreaterThanOrEqual(20);
    expect(strength).toBeLessThanOrEqual(lightFor("palm", everywhere, canvas, [faceAt(0.5, 0.5)]).strength);
    expect(keptIn(dark, startingLight("palm"), 0)).toBeGreaterThan(0.9);
    expect(keptIn(dark, startingLight("palm"), 1)).toBeLessThan(keptIn(light, startingLight("palm"), 1));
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
  const covered = coveredAt(drawn, onSheet(drawn.light, canvas), false, 0.5, 0.5);
  const rows = rowsOf(1, 1, [200, 200, 200, 255]);
  shadeRows(rows, { width: 1, height: 1 }, 0, { ...drawn, light: { ...drawn.light } });
  expect(covered).toBeGreaterThan(0);
  expect(rows[0]).toBeLessThan(205);
});

describe("more light", () => {
  const kinds = Object.keys(shadeNames) as ShadeKind[];
  const white = [255, 255, 255, 255] as const, black = [0, 0, 0, 255] as const;
  const colorAt = (light: LightAndShadow, sheet: ShadeSheet, before: readonly [number, number, number, number], moved?: Parameters<typeof shadeRows>[4]) => {
    const rows = rowsOf(30, 20, before);
    shadeRows(rows, { width: 30, height: 20 }, 0, drawnLight(light, sheet), moved);
    return [0, 1, 2].map((channel) => rows.filter((_, i) => i % 4 === channel).reduce((sum, value) => sum + value, 0) / 600) as [number, number, number];
  };

  it("has each kind in one group", () => {
    expect(Object.values(shadeGroups).flatMap(({ kinds }) => [...kinds] as ShadeKind[]).sort()).toEqual([...kinds].sort());
    for (const kind of kinds) expect((shadeGroups[groupOf(kind)].kinds as readonly ShadeKind[]).includes(kind)).toBe(true);
  });

  it("leaves the first nine as they were", () => {
    // Numbers of the version before there were more.
    const { light, shade, sun } = shadeColors(startingLight("window"));
    expect(light).toEqual([1, 1, 1]);
    expect(shade).toEqual([0.65 ** 2.16, 0.65 ** 2.02, 0.65 ** 1.83]);
    for (const [i, value] of [0.056, 0.04375, 0.0175].entries()) expect(sun[i]).toBeCloseTo(value, 12);
    for (const kind of ["palm", "canopy", "sill"] as const) expect(startingLight(kind)).toEqual({ kind, strength: 35, softness: 40, size: 100, from: "top-right", turn: 0 });
  });

  it("adds more the brighter it is, but never turns white, and shows what brightness it has without one", () => {
    const light = startingLight("water");
    let before = -1;
    for (let brightness = 0; brightness <= 100; brightness += 10) {
      const [red] = colorAt({ ...light, brightness }, nowhere, black);
      expect(red).toBeGreaterThan(before);
      expect(red).toBeLessThan(255 * 0.45);
      before = red;
    }
    const old = startingLight("palm");
    expect(colorAt({ ...old, brightness: brightnessOf(old) }, nowhere, black)[0]).toBeCloseTo(colorAt(old, nowhere, black)[0], -1);
  });

  it("has the chosen color in the light and in the shade", () => {
    const blue: LightAndShadow = { ...startingLight("window"), lightColor: [0.2, 0.4, 1, 1] }, [red, , sunlit] = colorAt(blue, nowhere, white);
    expect(sunlit).toBeGreaterThan(red + 15);
    const [shadeRed, , shadeBlue] = colorAt({ ...startingLight("window"), shadowColor: [1, 0.2, 0.1, 1] }, everywhere, white);
    expect(shadeRed).toBeGreaterThan(shadeBlue + 20);
    // Also in black, which has no brightest color.
    expect(colorAt({ ...blue, lightColor: [0, 0, 0, 1], shadowColor: [0, 0, 0, 1] }, sheetOf((x) => x), white).every(Number.isFinite)).toBe(true);
  });

  it("covers red, green and blue on their own where a sheet does, on the collage and at a point", () => {
    const level = Uint8Array.from({ length: side ** 2 * 3 }, (_, i) => [0, 128, 255][i % 3]!), sheet: ShadeSheet = { side, isColored: true, levels: [level, level, level, level] };
    const light = { ...startingLight("prism"), brightness: 0 }, [red, green, blue] = colorAt(light, sheet, [200, 200, 200, 255]);
    expect(red).toBeCloseTo(200, -1);
    expect(green).toBeLessThan(red - 10);
    expect(blue).toBeLessThan(green - 10);
    expect(coveredAt(drawnLight(light, sheet), onSheet(light, canvas), false, 0.5, 0.5)).toBeCloseTo(0.5, 1);
  });

  it("darkens less and lights more on something dark, unless it hangs or stands in front", () => {
    for (const kind of kinds) {
      const [onLight, onDark] = [startingLight(kind), startingLight(kind, true)];
      expect(onDark.brightness, kind).toBeGreaterThan(onLight.brightness ?? 0);
      if (groupOf(kind) === "windows" || groupOf(kind) === "light") expect(onDark.strength, kind).toBeLessThan(onLight.strength);
      for (const light of [onLight, onDark]) for (const name of ["strength", "softness", "size", "turn"] as const) expect(light[name]).toBeGreaterThanOrEqual(lightLimits[name].min);
    }
  });

  it("never puts what stands on its head, and keeps flowers at the lower edge", () => {
    for (const kind of kinds.filter(isStanding)) {
      expect(onSheet({ ...startingLight(kind), from: "bottom-left" }, canvas)).toEqual(onSheet({ ...startingLight(kind), from: "top-left" }, canvas));
      expect(["top-left", "top-right"]).toContain(lightFor(kind, everywhere, canvas, [], false, "bottom-right").from);
    }
    for (const shape of [canvas, { width: 900, height: 1600 }, { width: 3000, height: 1000 }]) for (const size of [50, 200])
      expect(placed(onSheet({ ...startingLight("fence"), size }, shape), 0.5, 1)[1]).toBeCloseTo((SHEET_UNITS / 2 + 1 / 3) / SHEET_UNITS, 9);
  });

  it("gets less bright on a face that it would wash out", () => {
    const face = { skin: 40, features: 22, area: { left: 100, right: 200, top: 50, bottom: 150 } };
    const plain = startingLight("spotlight", true), { brightness, strength } = lightFor("spotlight", nowhere, canvas, [face], true);
    expect(brightness).toBeLessThan(plain.brightness!);
    expect(strength).toBe(plain.strength);
    expect(lightFor("spotlight", nowhere, canvas, [], true)).toEqual(plain);
  });

  it("starts each kind so that a face stays clear in its shade and in its light, on light and on dark", () => {
    for (const kind of kinds) for (const isDark of [false, true]) for (const [skin, features] of [[80, 25], [65, 25], [45, 20], [32, 14]] as const)
      for (const [sheet, covered] of [[everywhere, 1], [nowhere, 0]] as const) {
        const light = lightFor(kind, sheet, canvas, [{ skin, features, area: { left: 100, right: 200, top: 50, bottom: 150 } }], isDark);
        expect(keptIn({ skin, features }, light, covered), `${kind} ${isDark} ${skin} ${covered}`).toBeGreaterThan(0.66);
      }
  });

  it("parts and shimmers in a video, and is as it was without a movement", () => {
    const stripes = sheetOf((x) => (Math.floor(x * 8) % 2)), light = startingLight("water"), gray = [120, 120, 120, 255] as const;
    const rows = (moved?: Parameters<typeof shadeRows>[4]) => {
      const pixels = rowsOf(30, 20, gray);
      shadeRows(pixels, { width: 30, height: 20 }, 0, drawnLight(light, stripes), moved);
      return [...pixels];
    };
    expect(rows({ x: 0, y: 0, turn: 0, parted: { x: 0, y: 0 } })).toEqual(rows());
    expect(rows({ x: 0, y: 0, turn: 0, parted: { x: 0.1, y: 0 } })).not.toEqual(rows());
    expect(colorAt(light, nowhere, black, { x: 0, y: 0, turn: 0, glow: 0.5 })[0]).toBeLessThan(colorAt(light, nowhere, black)[0] * 0.7);
  });

  it("has times of day within the limits", () => {
    for (const { softness } of Object.values(timesOfDay)) expect(softness).toBeLessThanOrEqual(lightLimits.softness.max);
  });
});
