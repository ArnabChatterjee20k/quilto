import { describe, expect, it } from "vitest";
import { parseBackground, photoColors, photoGradient, photoMesh } from "../src/index.ts";
import type { Color, Thumbnail } from "../src/index.ts";
import { oklabFromSrgb, srgbFromOklab } from "../src/oklab.ts";

type Rgba = readonly [number, number, number, number];

function thumbnail(width: number, height: number, pixel: (x: number, y: number) => Rgba): Thumbnail {
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) pixels.set(pixel(x, y), (y * width + x) * 4);
  return { width, height, pixels };
}

const flat = (color: Rgba) => thumbnail(128, 96, () => color);
/** Repeatable noise around a color, different for each seed. */
function noisy(seed: number, [red, green, blue]: readonly [number, number, number]): Thumbnail {
  let state = seed + 1;
  const noise = () => ((state = (state * 16807) % 2147483647) / 2147483647 - 0.5) * 60;
  return thumbnail(128, 96, () => [red + noise(), green + noise(), blue + noise(), 255]);
}
const chroma = (color: Color) => Math.hypot(...(oklabFromSrgb(color[0], color[1], color[2]).slice(1) as [number, number]));
const bytes = (color: Color) => color.map((value) => Math.round(value * 255));
const backgroundColors = (thumbnails: Thumbnail[]) => {
  const colors = photoColors(thumbnails);
  const gradient = photoGradient(colors);
  const mesh = photoMesh(colors);
  for (const background of [gradient, mesh]) expect(parseBackground(background)).toEqual({ ok: true, background });
  return [...gradient.stops, ...mesh.points].map(({ color }) => color);
};

const mixed = [
  ...Array.from({ length: 12 }, (_, i) => noisy(i, [60, 130, 200])),
  ...Array.from({ length: 9 }, (_, i) => noisy(i + 50, [210, 120, 60])),
  ...Array.from({ length: 5 }, (_, i) => noisy(i + 90, [50, 90, 50])),
];

describe("photoColors", () => {
  it("finds the colors and how common they are", () => {
    const colors = photoColors([flat([200, 40, 40, 255]), flat([200, 40, 40, 255]), flat([30, 60, 200, 255])]);
    expect(colors.map(({ color }) => bytes(color))).toEqual([[200, 40, 40, 255], [30, 60, 200, 255]]);
    expect(colors[0]!.share).toBeCloseTo(2 / 3, 10);
  });

  it("gives at most six different colors whose shares add up to 1", () => {
    const colors = photoColors(mixed);
    expect(colors.length).toBeGreaterThanOrEqual(3);
    expect(colors.length).toBeLessThanOrEqual(6);
    expect(colors.reduce((sum, { share }) => sum + share, 0)).toBeCloseTo(1, 10);
    expect(colors.map(({ share }) => share)).toEqual(colors.map(({ share }) => share).sort((a, b) => b - a));
    expect(new Set(colors.map(({ color }) => bytes(color).join())).size).toBe(colors.length);
  });

  it("keeps six clearly different colors, and two that are a little apart", () => {
    const six: Rgba[] = [[210, 40, 40, 255], [230, 200, 50, 255], [40, 150, 70, 255], [40, 80, 210, 255], [240, 240, 240, 255], [25, 25, 25, 255]];
    expect(photoColors(six.map(flat))).toHaveLength(6);
    // 0.12 apart in OKLab.
    const [paler, stronger] = [0.03, 0.15].map((a) => srgbFromOklab([0.6, a, 0]).map((value) => Math.round(value * 255)) as [number, number, number]);
    expect(photoColors([flat([...paler!, 255]), flat([...stronger!, 255])])).toHaveLength(2);
  });

  it("gives the same result every time, in any photo order", () => {
    const expected = photoColors(mixed);
    expect(photoColors(mixed)).toEqual(expected);
    expect(photoColors(mixed.toReversed())).toEqual(expected);
    expect(photoColors([...mixed.slice(7), ...mixed.slice(0, 7)])).toEqual(expected);
  });

  it("finds nothing in no photos, transparent photos and malformed ones", () => {
    const malformed: Thumbnail[] = [
      { width: 0, height: 0, pixels: new Uint8Array(0) },
      { width: NaN, height: 4, pixels: new Uint8Array(64) },
      { width: -4, height: -4, pixels: new Uint8Array(64) },
      { width: 5000, height: 5000, pixels: new Uint8Array(64) },
    ];
    for (const thumbnails of [[], [flat([255, 0, 0, 0])], malformed]) expect(photoColors(thumbnails)).toEqual([]);
    expect(photoColors([...malformed, flat([9, 9, 9, 255])]).map(({ color }) => bytes(color))).toEqual([[9, 9, 9, 255]]);
  });

  it("looks past the transparent part of a photo", () => {
    const cutout = thumbnail(64, 64, (x) => (x < 32 ? [255, 0, 255, 0] : [20, 160, 80, 255]));
    expect(photoColors([cutout]).map(({ color }) => bytes(color))).toEqual([[20, 160, 80, 255]]);
  });

  it("counts a pixel from half visible on", () => {
    const veil = (alpha: number) => thumbnail(64, 64, (x) => (x < 32 ? [255, 0, 255, alpha] : [20, 160, 80, 255]));
    expect(photoColors([veil(127)])).toHaveLength(1);
    expect(photoColors([veil(128)])).toHaveLength(2);
  });

  it("finds a small colorful thing among many greys", () => {
    const greys = thumbnail(100, 100, (x, y) => (x < 5 && y < 8 ? [215, 40, 40, 255] : [x * 2.5, x * 2.5, x * 2.5, 255]));
    const red = photoColors([greys]).find(({ color }) => chroma(color) > 0.15);
    expect(bytes(red!.color)).toEqual([215, 40, 40, 255]);
    expect(red!.share).toBeLessThan(0.01);
  });

  it("gives the middle of similar shades, once", () => {
    // Neighbors are 0.05 apart in OKLab, less than anyone calls a different color.
    const shades = [[0.5, 0.05], [0.5, 0.1]].map(([l, a]) => srgbFromOklab([l!, a!, 0]).map((value) => Math.round(value * 255)) as [number, number, number]);
    const [paler, stronger] = shades.map((shade) => flat([...shade, 255]));
    const colors = photoColors([paler!, paler!, stronger!]);
    expect(colors).toHaveLength(1);
    expect(colors[0]!.share).toBe(1);
    expect(chroma(colors[0]!.color)).toBeGreaterThan(0.06);
    expect(chroma(colors[0]!.color)).toBeLessThan(0.09);
  });

  it("reads one-pixel and very narrow photos", () => {
    expect(photoColors([thumbnail(1, 1, () => [10, 200, 90, 255])])).toHaveLength(1);
    expect(photoColors([thumbnail(128, 1, (x) => (x < 64 ? [255, 0, 0, 255] : [0, 0, 255, 255]))])).toHaveLength(2);
  });
});

describe("backgrounds from photos", () => {
  it("stays neutral for no photos and for grey ones", () => {
    const grey = thumbnail(128, 96, (x) => [x * 2, x * 2, x * 2, 255]);
    for (const color of backgroundColors([grey])) expect(chroma(color)).toBeLessThan(0.005);
    for (const color of backgroundColors([])) expect(chroma(color)).toBeLessThan(0.03);
  });

  it("makes two tones of a single color", () => {
    const [from, to] = photoGradient(photoColors([flat([40, 90, 200, 255])])).stops;
    const hue = ([r, g, b]: Color) => { const lab = oklabFromSrgb(r, g, b); return Math.atan2(lab[2], lab[1]); };
    // Within 12 degrees: a pale blue this strong is just outside sRGB, and clipping turns it a little.
    for (const { color } of [from!, to!]) expect(Math.abs(hue(color) - hue([40 / 255, 90 / 255, 200 / 255, 1]))).toBeLessThan(0.21);
    expect(from!.color).not.toEqual(to!.color);
  });

  it("joins far-apart hues through a pale middle, but never puts a stripe between near-greys", () => {
    const stops = (one: Rgba, other: Rgba) => photoGradient(photoColors([flat(one), flat(other)])).stops;
    const clear = stops([220, 140, 40, 255], [40, 110, 220, 255]);
    expect(clear).toHaveLength(3);
    expect(chroma(clear[1]!.color)).toBeLessThan(0.004);
    expect(stops([210, 40, 40, 255], [230, 200, 50, 255])).toHaveLength(2);
    expect(stops([186, 190, 193, 255], [92, 90, 88, 255])).toHaveLength(2);
  });

  it("leaves out colors too rare or too faint to belong", () => {
    const [red, green, sand]: Color[] = [[0.8, 0.1, 0.1, 1], [0.1, 0.6, 0.2, 1], [0.74, 0.7, 0.66, 1]];
    const alone = [{ color: red!, share: 1 }];
    for (const other of [{ color: green!, share: 0.02 }, { color: sand!, share: 0.7 }]) {
      const colors = [{ color: red!, share: 1 - other.share }, other];
      expect(photoGradient(colors)).toEqual(photoGradient(alone));
      expect(photoMesh(colors)).toEqual(photoMesh(alone));
    }
  });

  it("puts each of the photos' main hues in the mesh, clearly visible", () => {
    const main: Color[] = [[0.8, 0.2, 0.1, 1], [0.1, 0.6, 0.2, 1], [0.1, 0.3, 0.8, 1], [0.5, 0.2, 0.6, 1]];
    const { points } = photoMesh(main.map((color) => ({ color, share: 0.25 })));
    const hue = (color: Color) => { const [, a, b] = oklabFromSrgb(color[0], color[1], color[2]); return Math.atan2(b, a); };
    const closest = points.map((point) => {
      const likeness = main.map((color) => Math.cos(hue(point.color) - hue(color)));
      return likeness.indexOf(Math.max(...likeness));
    });
    expect(closest.toSorted()).toEqual([0, 1, 2, 3]);
    for (const { color } of points) expect(chroma(color)).toBeGreaterThan(0.04);
    for (const { color } of photoGradient([{ color: main[0]!, share: 1 }]).stops) expect(chroma(color)).toBeGreaterThan(0.06);
  });

  it("goes dark for a night photo under a blue sky, not for a dim daylight one", () => {
    const lightness = (color: Color) => oklabFromSrgb(color[0], color[1], color[2])[0];
    const background = (greyShift: number) => {
      // The sky, ground and lamps of a real evening photo.
      const night: [Rgba, number][] = [[[38, 50, 86, 255], 36], [[24, 34, 50, 255], 26], [[60, 74, 110, 255], 22], [[92, 98, 120, 255], 12], [[230, 190, 120, 255], 4]];
      const columns = night.flatMap(([color, share]) => Array<Rgba>(share).fill(color.map((v, i) => (i < 3 ? v + greyShift : v)) as unknown as Rgba));
      return backgroundColors([thumbnail(100, 60, (x) => columns[x]!)]);
    };
    for (const color of background(0)) expect(lightness(color)).toBeLessThan(0.4);
    for (const color of background(25)) expect(lightness(color)).toBeGreaterThan(0.7);
  });

  it("stays calm behind vivid photos, and goes dark only for dark ones", () => {
    const lightness = (color: Color) => oklabFromSrgb(color[0], color[1], color[2])[0];
    for (const vivid of [[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 0, 255], [255, 255, 0]] as const) {
      for (const color of backgroundColors([flat([...vivid, 255])])) {
        expect(chroma(color)).toBeLessThan(0.1);
        expect(lightness(color)).toBeGreaterThan(0.7);
      }
    }
    for (const color of backgroundColors([flat([12, 14, 40, 255])])) expect(lightness(color)).toBeLessThan(0.4);
  });
});
