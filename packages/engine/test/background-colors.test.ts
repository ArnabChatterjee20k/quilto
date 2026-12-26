import { describe, expect, it } from "vitest";
import {
  gradientExtent, gradientPresets, gradientRamp, meshColorAt, meshPresets, meshUniforms, suggestedPresetIds,
} from "../src/index.ts";
import type { Color, ColorStop, GradientBackground } from "../src/index.ts";
import { oklabFromSrgb, srgbFromOklab } from "../src/oklab.ts";

const hex = (text: string): Color => [1, 3, 5].map((i) => parseInt(text.slice(i, i + 2), 16) / 255).concat(1) as unknown as Color;
const ends = (from: Color, to: Color): ColorStop[] => [{ position: 0, color: from }, { position: 1, color: to }];
const texel = (ramp: Float32Array, i: number) => [...ramp.slice(i * 4, i * 4 + 4)] as unknown as Color;
const chroma = (color: Color) => Math.hypot(...(oklabFromSrgb(color[0], color[1], color[2]).slice(1) as [number, number]));

function expectNear(actual: readonly number[], expected: readonly number[], tolerance: number): void {
  actual.forEach((value, i) => {
    if (!(Math.abs(value - expected[i]!) <= tolerance)) expect.fail(`${actual} should be ${expected}`);
  });
}

/** Compares in OKLab: sRGB steps near 0 are large numbers that nobody can see. */
function expectLooksNear(actual: Color, expected: Color, tolerance: number): void {
  expectNear(oklabFromSrgb(actual[0], actual[1], actual[2]), oklabFromSrgb(expected[0], expected[1], expected[2]), tolerance);
}

const opposites: [Color, Color][] = [
  [hex("#1e50ff"), hex("#ffd800")], [hex("#e02020"), hex("#10c0c0")], [hex("#20b040"), hex("#c030d0")],
];

describe("oklab", () => {
  it("matches published values and converts back", () => {
    expectNear(oklabFromSrgb(1, 1, 1), [1, 0, 0], 1e-6);
    expectNear(oklabFromSrgb(1, 0, 0), [0.627955, 0.224863, 0.125846], 1e-5);
    for (let r = 0; r <= 1; r += 0.125) for (let g = 0; g <= 1; g += 0.125) for (let b = 0; b <= 1; b += 0.125) {
      expectNear(srgbFromOklab(oklabFromSrgb(r, g, b)), [r, g, b], 1e-4);
    }
  });
});

describe("gradientRamp", () => {
  it("starts and ends on the given colors, in range, without jumps", () => {
    for (const [from, to] of [...opposites, [hex("#ffffff"), hex("#0000ff")], [hex("#000000"), hex("#ffffff")]] as [Color, Color][]) {
      const ramp = gradientRamp(ends(from, to));
      expectLooksNear(texel(ramp, 0), from, 0.015);
      expectLooksNear(texel(ramp, 255), to, 0.015);
      expect(ramp.every((value) => value >= 0 && value <= 1)).toBe(true);
      for (let i = 1; i < 256; i++) expectLooksNear(texel(ramp, i), texel(ramp, i - 1), 0.015);
    }
  });

  it("keeps color in the middle of opposite hues, where a plain mix turns grey", () => {
    for (const [from, to] of opposites) {
      const least = Math.min(chroma(from), chroma(to));
      const ramp = gradientRamp(ends(from, to));
      const plain = from.map((value, i) => (value + to[i]!) / 2) as unknown as Color;
      expect(chroma(plain)).toBeLessThan(least * 0.4);
      for (let i = 0; i < 256; i++) expect(chroma(texel(ramp, i))).toBeGreaterThan(least * 0.45);
    }
  });

  it("gives grey ends no hue of their own", () => {
    const blue = hex("#3060d0");
    const [, a, b] = oklabFromSrgb(blue[0], blue[1], blue[2]);
    for (const grey of [hex("#ffffff"), hex("#808080"), hex("#000000")]) {
      const [, middleA, middleB] = oklabFromSrgb(...(texel(gradientRamp(ends(grey, blue)), 128).slice(0, 3) as [number, number, number]));
      expect(Math.atan2(middleB, middleA)).toBeCloseTo(Math.atan2(b, a), 1);
    }
    expect(chroma(texel(gradientRamp(ends(hex("#ffffff"), hex("#000000"))), 128))).toBeLessThan(0.001);
  });

  it("keeps half the chroma halfway between exact opposites", () => {
    for (const angle of [0, 1, 2]) {
      const [from, to] = [0.1, -0.1].map((a): Color => [...srgbFromOklab([0.7, a * Math.cos(angle), a * Math.sin(angle)]), 1]);
      // An odd number of texels puts one exactly in the middle.
      expect(chroma(texel(gradientRamp(ends(from!, to!), 255), 127))).toBeCloseTo(0.05, 3);
    }
  });

  it("lets a barely tinted grey or white end steer the hue no more than a pure one", () => {
    const hue = (color: Color) => { const [, a, b] = oklabFromSrgb(color[0], color[1], color[2]); return Math.atan2(b, a); };
    for (const colored of ["#2060e0", "#e02020", "#20b040", "#8a5fd0", "#e0a020"].map(hex)) {
      for (const lightness of [0.5, 0.97]) {
        const middle = (tint: number, angle: number) => {
          const grey = srgbFromOklab([lightness, tint * Math.cos(angle), tint * Math.sin(angle)]);
          return hue(texel(gradientRamp(ends([...grey, 1], colored)), 128));
        };
        for (const tint of [0.003, 0.005, 0.01, 0.015]) for (let angle = 0; angle < 6.2; angle += 0.5) {
          const turn = middle(tint, angle) - middle(0, 0);
          // Seven degrees; it was up to 50 when the tint's hue counted in full.
          expect(Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn)))).toBeLessThan(0.12);
        }
      }
    }
  });

  it("holds the first and last color outside the stops, and allows hard edges", () => {
    const [red, blue] = [hex("#ff0000"), hex("#0000ff")];
    const ramp = gradientRamp([0.25, 0.5, 0.5, 0.75].map((position, i) => ({ position, color: i < 2 ? red : blue })), 64);
    for (let i = 0; i < 64; i++) expectNear(texel(ramp, i), i < 32 ? red : blue, 1e-3);
  });

  it("fades to transparent without showing the transparent stop's color", () => {
    const ramp = gradientRamp(ends([1, 0, 0, 1], [0, 0, 1, 0]));
    for (let i = 0; i < 256; i++) {
      const alpha = 1 - (i + 0.5) / 256;
      expectNear(texel(ramp, i), [alpha, 0, 0, alpha], 1e-3);
    }
    expect(gradientRamp(ends([1, 0, 0, 0], [0, 0, 1, 0])).every((value) => value === 0)).toBe(true);
  });

  it("keeps its color where a filter averages across a hard edge to transparent", () => {
    const edge = (from: Color, to: Color) => {
      const ramp = gradientRamp([{ position: 0, color: from }, { position: 0.5, color: from }, { position: 0.5, color: to }, { position: 1, color: to }]);
      return texel(ramp, 127).map((value, i) => (value + texel(ramp, 128)[i]!) / 2);
    };
    expectNear(edge([1, 0, 0, 1], [0, 0, 1, 0]), [0.5, 0, 0, 0.5], 1e-6);
    expectNear(edge([0, 0, 0, 0], [1, 1, 1, 1]), [0.5, 0.5, 0.5, 0.5], 1e-6);
    // Half-transparent red next to opaque blue: a third of the visible color is red.
    expectNear(edge([1, 0, 0, 0.5], [0, 0, 1, 1]), [0.25, 0, 0.5, 0.75], 1e-6);
  });
});

describe("gradientExtent", () => {
  const line = (angle: number): GradientBackground => ({ kind: "linear-gradient", angle, stops: [], grain: 0 });

  it("runs from corner to corner at any angle", () => {
    const canvas = { width: 400, height: 100 };
    for (let angle = -360; angle <= 360; angle += 15) {
      const extent = gradientExtent(line(angle), canvas);
      if (extent.kind !== "line") return expect.fail();
      const dx = extent.end.x - extent.start.x;
      const dy = extent.end.y - extent.start.y;
      const positions = [[0, 0], [400, 0], [0, 100], [400, 100]].map(
        ([x, y]) => ((x! - extent.start.x) * dx + (y! - extent.start.y) * dy) / (dx * dx + dy * dy),
      );
      expect(Math.min(...positions)).toBeCloseTo(0, 6);
      expect(Math.max(...positions)).toBeCloseTo(1, 6);
    }
  });

  it("uses CSS angles, and reaches the farthest corner from a circle's center", () => {
    const ends = { 0: [200, 100, 200, 0], 90: [0, 50, 400, 50], 180: [200, 0, 200, 100], 270: [400, 50, 0, 50] };
    for (const [angle, expected] of Object.entries(ends)) {
      const extent = gradientExtent(line(Number(angle)), { width: 400, height: 100 });
      if (extent.kind !== "line") return expect.fail();
      expectNear([extent.start.x, extent.start.y, extent.end.x, extent.end.y], expected, 1e-9);
    }
    const circle: GradientBackground = { kind: "radial-gradient", x: 0, y: 1, radius: 0.5, stops: [], grain: 0 };
    expect(gradientExtent(circle, { width: 300, height: 400 })).toEqual({ kind: "circle", center: { x: 0, y: 400 }, radius: 250 });
  });
});

describe("meshColorAt", () => {
  const twoPoints = (from: Color, to: Color) => meshUniforms([{ x: 0, y: 0.5, color: from }, { x: 1, y: 0.5, color: to }]);

  it("mixes by distance in both directions", () => {
    const uniforms = meshUniforms([
      { x: 0.2, y: 0.1, color: hex("#e04030") }, { x: 0.9, y: 0.4, color: hex("#30a050") }, { x: 0.4, y: 0.8, color: hex("#3050d0") },
    ]);
    // Calculated apart from this code, from the formula in the comment of meshColorAt.
    expectNear(meshColorAt(uniforms, 0.1, 0.1), [0.8216, 0.2775, 0.2729, 1], 1e-3);
    expectNear(meshColorAt(uniforms, 0.9, 0.3), [0.2585, 0.5809, 0.3542, 1], 1e-3);
    expectNear(meshColorAt(uniforms, 0.3, 0.9), [0.2503, 0.3686, 0.7976, 1], 1e-3);
    expectNear(meshColorAt(uniforms, 0.6, 0.5), [0.3268, 0.4962, 0.5667, 1], 1e-3);
  });

  it("raises the chroma that different hues lose in the mean", () => {
    const [red, green] = [hex("#c06060"), hex("#6f8a40")];
    const [, redA, redB] = oklabFromSrgb(red[0], red[1], red[2]);
    const [, greenA, greenB] = oklabFromSrgb(green[0], green[1], green[2]);
    const mean = Math.hypot(redA + greenA, redB + greenB) / 2;
    const full = (chroma(red) + chroma(green)) / 2;
    expect(mean).toBeLessThan(full * 0.85);
    expect(chroma(meshColorAt(twoPoints(red, green), 0.5, 0.5))).toBeCloseTo(mean * (2 - mean / full), 3);
  });

  it("stays in range everywhere, also far from every point", () => {
    const uniforms = meshUniforms(opposites.flat().map((color, i) => ({ x: i % 2 ? 1.5 : -0.5, y: 1.5, color })));
    for (let y = 0; y <= 1; y += 0.1) for (let x = 0; x <= 1; x += 0.1) {
      expect(meshColorAt(uniforms, x, y).every((value) => value >= 0 && value <= 1)).toBe(true);
    }
  });

  it("is one flat color when every point has it", () => {
    for (const color of [hex("#d0704a"), hex("#777777"), hex("#000000")]) {
      expectNear(meshColorAt(twoPoints(color, color), 0.3, 0.9), color, 1e-3);
    }
  });

  it("ignores the color of transparent points", () => {
    const uniforms = twoPoints([1, 0, 0, 1], [0, 0, 1, 0]);
    expectNear(meshColorAt(uniforms, 0.5, 0.5), [1, 0, 0, 0.5], 1e-3);
    expect(meshColorAt(twoPoints([1, 0, 0, 0], [0, 0, 1, 0]), 0.5, 0.5)).toEqual([0, 0, 0, 0]);
  });
});

describe("presets", () => {
  const presets = [...gradientPresets, ...meshPresets];

  it("has 47 gradients and 15 meshes with their own ids and names", () => {
    expect([gradientPresets.length, meshPresets.length]).toEqual([47, 15]);
    expect(new Set(presets.map(({ id }) => id)).size).toBe(presets.length);
    expect(new Set(presets.map(({ name }) => name)).size).toBe(presets.length);
    for (const { id } of presets) expect(id).toMatch(/^[a-z]+(-[a-z]+)*$/);
  });

  it("suggests six existing presets", () => {
    expect(new Set(suggestedPresetIds).size).toBe(6);
    for (const id of suggestedPresetIds) expect(presets.some((preset) => preset.id === id), id).toBe(true);
  });

  it("keeps strong colors to the Vivid group", () => {
    for (const { background, name, group } of presets) {
      const colors = background.kind === "mesh" ? background.points : (background as GradientBackground).stops;
      if (group !== "Vivid") for (const { color } of colors) expect(chroma(color), name).toBeLessThan(0.19);
    }
  });

  it("has no two gradients that look nearly the same", () => {
    const looks = gradientPresets.map(({ background }) => {
      const ramp = gradientRamp((background as GradientBackground).stops, 3);
      return [0, 1, 2].map((i) => oklabFromSrgb(ramp[i * 4]!, ramp[i * 4 + 1]!, ramp[i * 4 + 2]!));
    });
    looks.forEach((one, i) => {
      for (let j = i + 1; j < looks.length; j++) {
        const difference = one.reduce((sum, lab, k) => sum + Math.hypot(...lab.map((part, n) => part - looks[j]![k]![n]!)), 0) / 3;
        expect(difference, `${gradientPresets[i]!.name} and ${gradientPresets[j]!.name}`).toBeGreaterThan(0.025);
      }
    });
  });
});
