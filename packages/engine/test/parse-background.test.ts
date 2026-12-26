import { describe, expect, it } from "vitest";
import { backgroundLimits, glowForms, glowPresets, gradientPresets, meshPresets, parseBackground, parseBackgroundText } from "../src/index.ts";
import type { Background, Color } from "../src/index.ts";

const red: Color = [1, 0, 0, 1];
const clear: Color = [0, 0.5, 1, 0];
const stops = [{ position: 0, color: red }, { position: 1, color: clear }];

const examples: Background[] = [
  { kind: "transparent" },
  { kind: "solid", color: red, grain: 0.2 },
  { kind: "linear-gradient", angle: 45, stops, grain: 0 },
  { kind: "radial-gradient", x: 0.5, y: 1, radius: 1, stops, grain: 1 },
  { kind: "mesh", points: [{ x: -0.5, y: 0, color: red }, { x: 1.5, y: 1, color: clear }], grain: 0 },
  { kind: "pattern", shape: "dots", spacing: 40, size: 0.3, angle: 45, shapeColor: red, color: clear, grain: 0 },
  { kind: "image", imageId: "paper", fit: "contain", blur: 0, color: red, grain: 0 },
  { kind: "photo", photoId: "photo-1", blur: 0.5, color: red, grain: 0 },
  { kind: "surface", surface: "black-marble", centimeter: 60, angle: 45, color: red, grain: 0 },
  { kind: "glow", form: "halo", angle: -90, color: red, first: clear, second: red, grain: 0.1 },
];

/** Every copy of a value in which one nested part is removed or replaced. */
function* damaged(value: unknown, replacement: unknown): Generator<unknown> {
  yield replacement;
  if (typeof value !== "object" || value === null) return;
  for (const key of Object.keys(value)) {
    for (const part of damaged((value as Record<string, unknown>)[key], replacement)) {
      const copy = structuredClone(value) as Record<string, unknown>;
      copy[key] = part;
      yield copy;
    }
  }
}

function expectError(result: ReturnType<typeof parseBackground>): string {
  if (result.ok) return expect.fail(`accepted ${JSON.stringify(result.background)}`);
  expect(result.error).toMatch(/^[\w\s[\].,:-]+\.$/);
  expect(result.error.length).toBeLessThan(200);
  return result.error;
}

describe("parseBackground", () => {
  it("reads back every kind and every preset unchanged", () => {
    for (const background of [...examples, ...[...gradientPresets, ...meshPresets, ...glowPresets].map((preset) => preset.background)]) {
      expect(parseBackgroundText(JSON.stringify(background))).toEqual({ ok: true, background });
    }
  });

  it("has one glow of each form, in the order they are listed", () => {
    expect(glowPresets.map(({ background }) => background.form)).toEqual(glowForms);
  });

  it("refuses every kind with any one part damaged, and says what is wrong", () => {
    const replacements = [undefined, null, NaN, Infinity, -1e9, 1e9, "<b>text</b>", true, {}, [], [[]], Symbol("s"), 1n];
    for (const background of examples) {
      for (const replacement of replacements) {
        for (const value of damaged(background, replacement)) {
          // An id may be any short text.
          if (replacement === "<b>text</b>" && parseBackground(value).ok && /Id"/.test(JSON.stringify(value))) continue;
          expectError(parseBackground(value));
        }
      }
    }
  });

  it("makes a surface opaque, because nothing can be seen through one", () => {
    expect(parseBackground({ kind: "surface", surface: "oak", centimeter: 60, angle: 0, color: clear, grain: 0 })).toMatchObject({ ok: true, background: { color: [0, 0.5, 1, 1] } });
  });

  it("names the part that is wrong", () => {
    const late = [{ position: 0.6, color: red }, { position: 0.5, color: red }];
    expect(expectError(parseBackground({ ...examples[2], stops: late }))).toBe("stops[1].position must not be before the previous stop.");
    expect(expectError(parseBackground({ ...examples[1], color: [0, 0, 2, 1] }))).toBe("color[2] must be a number from 0 to 1.");
    expect(expectError(parseBackground({ kind: "video" }))).toContain("kind must be one of: solid,");
  });

  it("accepts every number up to its limits and nothing just outside them", () => {
    const { minRadius, maxRadius, minSpacing, maxSpacing } = backgroundLimits;
    const point = { x: 0, y: 0, color: red };
    const ranges: [name: string, min: number, max: number, value: (n: number) => unknown][] = [
      ["grain", 0, 1, (grain) => ({ ...examples[1], grain })],
      ["alpha", 0, 1, (alpha) => ({ ...examples[1], color: [1, 0, 0, alpha] })],
      ["linear angle", -360, 360, (angle) => ({ ...examples[2], angle })],
      ["first stop", 0, 1, (position) => ({ ...examples[2], stops: [{ position, color: red }, { position: 1, color: red }] })],
      ["last stop", 0, 1, (position) => ({ ...examples[2], stops: [{ position: 0, color: red }, { position, color: red }] })],
      ["center x", 0, 1, (x) => ({ ...examples[3], x })],
      ["center y", 0, 1, (y) => ({ ...examples[3], y })],
      ["radius", minRadius, maxRadius, (radius) => ({ ...examples[3], radius })],
      ["mesh x", -0.5, 1.5, (x) => ({ ...examples[4], points: [point, { ...point, x }] })],
      ["mesh y", -0.5, 1.5, (y) => ({ ...examples[4], points: [point, { ...point, y }] })],
      ["spacing", minSpacing, maxSpacing, (spacing) => ({ ...examples[5], spacing })],
      ["size", 0, 1, (size) => ({ ...examples[5], size })],
      ["pattern angle", -360, 360, (angle) => ({ ...examples[5], angle })],
      ["image blur", 0, 1, (blur) => ({ ...examples[6], blur })],
      ["photo blur", 0, 1, (blur) => ({ ...examples[7], blur })],
    ];
    for (const [name, min, max, value] of ranges) {
      for (const inside of [min, max]) expect(parseBackground(value(inside)).ok, `${name} ${inside}`).toBe(true);
      for (const outside of [min - 0.001, max + 0.001]) expect(parseBackground(value(outside)).ok, `${name} ${outside}`).toBe(false);
    }
  });

  it("keeps lists, ids and files within their limits", () => {
    const stop = { position: 0.5, color: red };
    const withStops = (count: number) => parseBackground({ ...examples[2], stops: Array(count).fill(stop) });
    expect(withStops(backgroundLimits.colorStops).ok).toBe(true);
    expectError(withStops(backgroundLimits.colorStops + 1));
    expectError(withStops(1));
    const points = (count: number) => parseBackground({ ...examples[4], points: Array(count).fill({ x: 0, y: 0, color: red }) });
    expect(points(backgroundLimits.meshPoints).ok).toBe(true);
    expectError(points(backgroundLimits.meshPoints + 1));
    expectError(parseBackground({ ...examples[2], stops: new Array(4e9) }));
    expectError(parseBackground({ ...examples[7], photoId: "x".repeat(backgroundLimits.idLength + 1) }));
    expectError(parseBackground({ ...examples[7], photoId: "" }));
    expect(expectError(parseBackgroundText(" ".repeat(backgroundLimits.textLength + 1)))).toContain("too large");
  });

  it("returns an error for broken text and very deep nesting", () => {
    for (const text of ["", "{", "undefined", "null", "7", "[]", "[".repeat(60_000), '{"kind":"solid"}']) {
      expectError(parseBackgroundText(text));
    }
  });

  it("copies known fields only", () => {
    const text = '{"kind":"solid","color":[1,0,0,1],"grain":0,"__proto__":{"x":1},"onload":"run()"}';
    expect(parseBackgroundText(text)).toEqual({ ok: true, background: { kind: "solid", color: red, grain: 0 } });
    const source = { kind: "solid", color: [1, 0, 0, 1], grain: 0 };
    const result = parseBackground(source);
    source.color[0] = 99;
    expect(result).toEqual({ ok: true, background: { kind: "solid", color: red, grain: 0 } });
  });

  it("returns an error when reading the value throws", () => {
    const hostile = { get kind(): string { throw new Error("no"); } };
    expect(expectError(parseBackground(hostile))).toBe("The background could not be read.");
    const revoked = Proxy.revocable({}, {});
    revoked.revoke();
    expectError(parseBackground(revoked.proxy));
  });
});
