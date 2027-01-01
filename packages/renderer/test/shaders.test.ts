import { surfaceNames } from "@quilto/engine";
import { expect, test } from "vitest";
import * as backgroundShaders from "../src/background-shaders.ts";
import { surfaceFragmentShader } from "../src/surface-shaders.ts";
import { fragmentShader, vertexShader } from "../src/shaders.ts";

test("the photo's textures are looked up in one place of each shader, because every further one makes compiling much slower", () => {
  for (const isStyled of [false, true]) for (const isShaped of [false, true])
    for (const [isAdjusted, isTinted, hasEffects] of [[false, false, false], [true, false, false], [false, true, false], [true, true, false], [true, true, true]] as const) {
      const code = fragmentShader({ isStyled, isAdjusted, isTinted, hasEffects, isShaped }).replace(/\/\/.*|\/\*[\s\S]*?\*\//g, "");
      for (const name of ["thumbnailColor", "photoColor"]) {
        expect(code.match(new RegExp(`\\b${name}\\(`, "g")), name).toHaveLength(2); // The function and its call.
      }
    }
});

test("whole numbers have 32 bits in every shader, or a photo's place among the thumbnails is lost and it stays black", () => {
  for (const isStyled of [false, true]) for (const isAdjusted of [false, true]) for (const isTinted of [false, true]) for (const hasEffects of [false, true]) for (const isShaped of [false, true])
    expect(fragmentShader({ isStyled, isAdjusted, isTinted, hasEffects, isShaped })).toMatch(/^precision highp int;/m);
});

test("only photos in a shape pay for shapes, because this shader runs for every pixel of every photo in every frame", () => {
  const parts = { isStyled: false, isAdjusted: false, isTinted: false, hasEffects: false };
  const code = fragmentShader({ ...parts, isShaped: false }).replace(/^#ifdef SHAPED$[\s\S]*?^#(else|endif)$/gm, "");
  expect(code).not.toMatch(/shape(Figure|Part|Kind|Map)|outsideShape/);
  expect(fragmentShader({ ...parts, isShaped: true })).toMatch(/^#define SHAPED$/m);
});

test("surfaces are calculated with numbers of 32 bits", () => {
  for (const name of surfaceNames) for (const type of ["float", "int"]) expect(surfaceFragmentShader(name), name).toMatch(new RegExp(`^precision highp ${type};`, "m"));
});

test("backgrounds are calculated with whole numbers of 32 bits, and read colors with more than 8", () => {
  const shaders = Object.entries(backgroundShaders).filter(([name]) => name.endsWith("FRAGMENT_SHADER"));
  expect(shaders.length).toBeGreaterThan(3);
  for (const [name, code] of shaders) for (const type of ["int", "sampler2D"]) expect(code, name).toMatch(new RegExp(`^precision highp ${type};`, "m"));
});

test("Direct3D builds the frames of photos: its sign is a whole number, and beside another one it can't tell which vec2 is meant", () => {
  for (const isAdjusted of [false, true]) for (const hasEffects of [false, true]) for (const isShaped of [false, true]) {
    const code = fragmentShader({ isStyled: true, isAdjusted: isAdjusted || hasEffects, isTinted: isAdjusted || hasEffects, hasEffects, isShaped });
    expect(code).toContain("vec2(sign(point.x), ");
    expect(code).not.toMatch(/vec2\((\d+, sign\(|sign\([^()]*\), \d+\))/);
  }
});

test("Direct3D builds the backgrounds: its compiler fails when the loop for postmarks is in a case of a switch", () => {
  const { BACKGROUND_FRAGMENT_SHADER: code, SHAPE_KINDS: { postmarks, mirrors } } = backgroundShaders;
  const hasCase = (kind: number) => new RegExp(`case ${kind}: \\{`).test(code);
  expect(hasCase(mirrors)).toBe(true);
  expect(hasCase(postmarks)).toBe(false);
  expect(code).toContain(`if (kind == ${postmarks}) return postmarksCovered(`);
});

/** How many rows of four these take at most: whole numbers, flat values and those between the corners each in their own, the longest first. */
function rowsFor(declarations: readonly string[]): number {
  const kinds = new Map<string, number[]>();
  for (const declaration of declarations) {
    const [, flat, type] = /^(flat )?\w+ (\w+) \w+/.exec(declaration)!;
    const size = { float: 1, int: 1, vec2: 2, vec3: 3, vec4: 4 }[type!];
    if (size === undefined) throw new Error(`Count ${type}, too`);
    const kind = type === "int" ? "int" : String(flat);
    kinds.set(kind, [...(kinds.get(kind) ?? []), size]);
  }
  return [...kinds.values()].reduce((sum, sizes) => {
    const free: number[] = [];
    for (const size of sizes.sort((one, other) => other - one)) {
      const row = free.findIndex((left) => left >= size);
      if (row < 0) free.push(4 - size);
      else free[row]! -= size;
    }
    return sum + free.length;
  }, 0);
}

test("no shader needs more than every WebGL 2 device has, or nothing would show there", () => {
  expect(rowsFor(["out vec2 a", "flat out vec3 b", "flat out float c", "flat out int d", "flat out vec2 e", "flat out vec2 f"])).toBe(4);
  for (const isStyled of [false, true]) for (const isAdjusted of [false, true]) for (const isTinted of [false, true]) for (const hasEffects of [false, true]) for (const isShaped of [false, true]) {
    if (hasEffects && !(isStyled && isAdjusted && isTinted)) continue;
    const parts = { isStyled, isAdjusted, isTinted, hasEffects, isShaped };
    const declared = (code: string, wanted: RegExp) => {
      let isOff = false;
      const defined = new Set([...code.matchAll(/^#define (\w+)/gm)].map(([, name]) => name));
      return code.split("\n").filter((line) => {
        if (line.startsWith("#ifdef")) isOff = !defined.has(line.slice(7));
        else if (line.startsWith("#endif")) isOff = false;
        else if (line.startsWith("#else")) isOff = !isOff;
        else if (line.startsWith("#if")) throw new Error(`Follow ${line}, too`);
        return !isOff && wanted.test(line);
      });
    };
    const [given, taken] = [declared(vertexShader(parts), /^(flat )?out /), declared(fragmentShader(parts), /^(flat )?in /)];
    const names = (lines: readonly string[]) => lines.map((line) => line.replace(/;.*/, "").replace(/\b(in|out) /, "")).sort();
    expect(names(taken), JSON.stringify(parts)).toEqual(names(given));
    expect(rowsFor(given), JSON.stringify(parts)).toBeLessThanOrEqual(15); // MAX_VARYING_VECTORS
    expect(declared(vertexShader(parts), /^layout\(/).length, JSON.stringify(parts)).toBeLessThanOrEqual(16); // MAX_VERTEX_ATTRIBS
  }
});
