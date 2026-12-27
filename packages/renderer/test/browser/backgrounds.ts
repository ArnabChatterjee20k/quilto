import {
  glowPresets, gradientExtent, gradientPresets, gradientRamp, meshColorAt, meshPresets, meshUniforms, patternShapes, surfaceColors, surfaceNames, topPatterns, type Background, type Color as Straight,
  type GradientBackground, type ImageBackground, type MeshBackground, type PatternBackground, type PatternOnTop, type SurfaceBackground,
} from "@quilto/engine";
import { patternDrawings } from "../../../engine/drawings/patterns.ts";
import { createBackgroundDrawing } from "../../src/background-drawing.ts";
import { createFinishedBackground } from "../../src/finished-background.ts";
import { createRenderer, createSheetDrawing, givePatternDrawings, sheetSide } from "../../src/index.ts";
import type { DrawSheet, SheetRequest } from "../../src/index.ts";
import {
  BLUE, CLEAR, collageOf, countCalls, expectEqual, expectNear, expectPixel, expectSame, GREEN, grid, loseAndRestore, openStage, photo, RED, turnsOf, WHITE,
  type Color, type Stage,
} from "./stage.ts";

const premultiplied = ([red, green, blue, alpha]: Straight): Straight => [red * alpha, green * alpha, blue * alpha, alpha];
const presetNamed = (id: string) => [...gradientPresets, ...meshPresets].find((preset) => preset.id === id)!.background;

const CLEAR_ENDS: readonly Background[] = [
  { kind: "linear-gradient", angle: 37, grain: 0, stops: [{ position: 0.1, color: [1, 0, 0, 1] }, { position: 0.8, color: [0, 0.4, 1, 0] }] },
  { kind: "radial-gradient", x: 0.2, y: 0.9, radius: 0.6, grain: 0, stops: [{ position: 0, color: [1, 1, 0, 0.3] }, { position: 1, color: [0, 0.5, 0.2, 1] }] },
];
const CLEAR_MESH: Background = {
  kind: "mesh", grain: 0, points: [{ x: -0.3, y: 0.1, color: [1, 0, 0, 1] }, { x: 0.8, y: 0.2, color: [0, 1, 0, 0] }, { x: 0.5, y: 1.2, color: [0, 0, 1, 0.6] }],
};
const DOTS: PatternBackground = {
  kind: "pattern", shape: "dots", spacing: 40, size: 0.6, angle: 0, shapeColor: [1, 1, 1, 1], color: [0, 0, 0, 1], grain: 0,
};
const IMAGE: ImageBackground = { kind: "image", imageId: "sky", fit: "cover", blur: 0, color: [0, 0, 1, 1], grain: 0 };

const OAK: SurfaceBackground = { kind: "surface", surface: "oak", centimeter: 12, angle: 0, color: surfaceColors.oak, grain: 0 };

async function improvesOnScreen(drawSheet?: DrawSheet): Promise<void> {
  const file = openStage(200, 150);
  await file.renderer.prepareSurface("oak");
  const good = show(file, OAK, 200, 150).slice();
  const { stage, improved } = await openLastingStage(drawSheet);
  // The screen's pixels are read from below.
  const off = (pixels: Uint8Array) => pixels.reduce((sum, value, i) => sum + Math.abs(value - good[((149 - Math.floor(i / 800)) * 800) + (i % 800)]!), 0) / pixels.length;
  const asked = improved();
  expectNear(spread(show(stage, OAK, 200, 150)).deviation, 0, 0.6, "before it is built");
  await asked;
  const better = improved();
  const rough = off(stage.pixels());
  if (rough > 12) throw new Error(`roughly it is ${rough} off`);
  await better;
  const last = off(stage.pixels());
  if (last > 6) throw new Error(`it stays ${last} off`);

  const calls = countCalls(stage.gl, ["texStorage2D"]);
  const blue = show(stage, { ...OAK, color: [0.2, 0.35, 0.6, 1], grain: 0.1 }, 200, 150, 0.9, 3, 4);
  if (spread(blue, 2).mean < spread(blue, 0).mean) throw new Error("the other color doesn't show");
  expectEqual(calls.texStorage2D, 0, "drawings for another color and view");
  // A preview of the same surface in another collage leaves it as it is.
  await stage.renderer.drawApart(60, 40, collageOf(300, 200, { background: { ...OAK, surface: "linen" } }), [], new Float32Array());
  const before = calls.texStorage2D;
  show(stage, OAK, 200, 150);
  expectEqual(calls.texStorage2D, before, "drawings after a preview");
  stage.renderer.dispose();
}

/** As on the screen, where a surface gets better after a while. */
async function openLastingStage(drawSheet?: DrawSheet) {
  const stage = openStage(4, 4);
  stage.renderer.dispose();
  const element = document.createElement("canvas");
  let improvedCount = 0;
  const renderer = createRenderer(element, { onRestored() {}, onImproved: () => void improvedCount++, ...(drawSheet && { drawSheet }) });
  renderer.resize(200, 150, 1);
  const gl = element.getContext("webgl2")!;
  const lasting: Stage = { ...stage, element, renderer, gl, pixels() {
    renderer.draw();
    const pixels = new Uint8Array(200 * 150 * 4);
    gl.readPixels(0, 0, 200, 150, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    return pixels;
  } };
  return {
    stage: lasting,
    async improved() {
      const before = improvedCount;
      while (improvedCount === before) await new Promise((resolve) => setTimeout(resolve, 10));
    },
  };
}

/** The canvas drawn at a scale, from the element's corner. */
function show(stage: Stage, background: Background, width: number, height: number, scale = 1, offsetX = 0, offsetY = 0): Uint8Array {
  stage.renderer.setCollage(collageOf(width, height, { background }), [], new Float32Array());
  stage.renderer.setView({ scale, offsetX, offsetY });
  return stage.pixels();
}

async function givePicture(
  stage: Stage, bitmap: Promise<ImageBitmap>, kind: "image" | "photo" = "image", id = "sky", request = stage.renderer.requestBackgroundPicture(),
): Promise<boolean> {
  const picture = await bitmap;
  const taken = stage.renderer.setBackgroundPicture({ request, kind, id, bitmap: picture, width: picture.width, height: picture.height });
  picture.close();
  return taken;
}

/** Compares every pixel with premultiplied colors from 0 to 1, given for canvas points. */
function expectColors(stage: Stage, pixels: Uint8Array, what: string, scale: number, tolerance: number, colorAt: (x: number, y: number) => Straight): void {
  for (let y = 0; y < stage.element.height; y += 3) {
    for (let x = 0; x < stage.element.width; x += 3) {
      const expected = colorAt((x + 0.5) / scale, (y + 0.5) / scale);
      const at = (y * stage.element.width + x) * 4;
      for (let i = 0; i < 4; i++) {
        if (Math.abs(pixels[at + i]! - expected[i]! * 255) > tolerance) {
          throw new Error(`${what}: ${x},${y} is ${pixels.subarray(at, at + 4)}, expected ${expected.map((value) => (value * 255).toFixed(1))}`);
        }
      }
    }
  }
}

function gradientColors(background: GradientBackground, width: number, height: number): (x: number, y: number) => Straight {
  const ramp = gradientRamp(background.stops);
  const extent = gradientExtent(background, { width, height });
  return (x, y) => {
    let position: number;
    if (extent.kind === "circle") position = Math.hypot(x - extent.center.x, y - extent.center.y) / extent.radius;
    else {
      const [acrossX, acrossY] = [extent.end.x - extent.start.x, extent.end.y - extent.start.y];
      position = ((x - extent.start.x) * acrossX + (y - extent.start.y) * acrossY) / (acrossX ** 2 + acrossY ** 2);
    }
    const texel = Math.min(255, Math.max(0, position * 256 - 0.5));
    const first = Math.min(254, Math.floor(texel));
    return [0, 1, 2, 3].map((i) => ramp[first * 4 + i]! + (ramp[first * 4 + 4 + i]! - ramp[first * 4 + i]!) * (texel - first)) as unknown as Straight;
  };
}

/** Mean and deviation of one channel. */
function spread(pixels: Uint8Array, channel = 0): { mean: number; deviation: number } {
  let sum = 0;
  let squares = 0;
  for (let i = channel; i < pixels.length; i += 4) {
    sum += pixels[i]!;
    squares += pixels[i]! ** 2;
  }
  const mean = sum / (pixels.length / 4);
  return { mean, deviation: Math.sqrt(squares / (pixels.length / 4) - mean ** 2) };
}

const srgbFromLinear = (value: number) => value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055;

/** Share of a standard Gaussian below x. */
function gaussianBelow(x: number): number {
  let sum = 0;
  for (let at = -6; at < x; at += 0.001) sum += Math.exp(-at * at / 2) * 0.001;
  return sum / Math.sqrt(2 * Math.PI);
}

export const backgroundChecks: Record<string, () => Promise<void>> = {
  async "gradients match the engine's colors"() {
    for (const ratio of [1, 2]) {
      const stage = openStage(150, 100, ratio);
      for (const background of [...gradientPresets.map((preset) => preset.background), ...CLEAR_ENDS]) {
        const pixels = show(stage, background, 300, 200, 0.5);
        expectColors(stage, pixels, JSON.stringify(background), ratio / 2, 2, gradientColors(background as GradientBackground, 300, 200));
      }
    }
  },

  async "meshes match the engine's colors"() {
    const stage = openStage(150, 100);
    for (const background of [...meshPresets.map((preset) => preset.background), CLEAR_MESH] as MeshBackground[]) {
      const uniforms = meshUniforms(background.points);
      expectColors(stage, show(stage, background, 300, 200, 0.5), JSON.stringify(background), 0.5, 2, (x, y) => premultiplied(meshColorAt(uniforms, x / 300, y / 200)));
    }
  },

  async "glows show their three colors, and mix them as premultiplied colors"() {
    const stage = openStage(120, 150);
    for (const { name, background } of glowPresets) {
      const pixels = show(stage, background, 240, 300, 0.5);
      const isCalm = (_: number, i: number) => [0, 1, 2].every((channel) => Math.abs(pixels[i * 4 + channel]! - background.color[channel]! * 255) < 20);
      if (Array.from({ length: pixels.length / 4 }, isCalm).filter(Boolean).length < pixels.length / 4 / 8) throw new Error(`${name}: hardly any calm area`);
      for (const part of ["color", "first", "second"] as const) {
        const changed = show(stage, { ...background, [part]: [0, 0.5, 0, 1] }, 240, 300, 0.5);
        if (Math.max(...changed.map((value, i) => Math.abs(value - pixels[i]!))) < 60) throw new Error(`${name}: another ${part} is hardly seen`);
      }
      for (const same of [[0.2, 0.6, 0.9, 1], [1, 0.5, 0, 0.5], [0.3, 0.2, 0.9, 0]] as const) {
        const alike = { ...background, color: same, first: same, second: same };
        expectColors(stage, show(stage, alike, 240, 300, 0.5), `${name} in one color`, 0.5, 1.5, () => premultiplied(same));
      }
    }
  },

  async "a glow that is turned by 90 degrees is the one on a canvas lying down, turned"() {
    const standing = openStage(80, 120);
    const all = glowPresets.map(({ background }) => show(standing, { ...background, angle: 90 }, 160, 240, 0.5));
    const lying = openStage(120, 80); // Closes the other one.
    for (const [index, { name, background }] of glowPresets.entries()) {
      const turned = all[index]!;
      const usual = show(lying, background, 240, 160, 0.5);
      for (let y = 0; y < 80; y += 3) for (let x = 0; x < 120; x += 3) {
        const [from, to] = [(y * 120 + x) * 4, (x * 80 + 79 - y) * 4];
        for (let i = 0; i < 4; i++) expectNear(turned[to + i]!, usual[from + i]!, 1.01, `${name}: ${x},${y}`);
      }
    }
  },

  async "glows look the same at any size and have no bands in the dark"() {
    const small = openStage(64, 80);
    const all = glowPresets.map(({ background }) => show(small, background, 400, 500, 0.16));
    const large = openStage(512, 640); // Closes the other one.
    for (const [index, { name, background }] of glowPresets.entries()) {
      const [few, many] = [all[index]!, show(large, background, 400, 500, 1.28)];
      for (let y = 0; y < 80; y++) for (let x = 0; x < 64; x++) for (let channel = 0; channel < 3; channel++) {
        let sum = 0;
        for (let i = 0; i < 64; i++) sum += many[((y * 8 + (i >> 3)) * 512 + x * 8 + i % 8) * 4 + channel]!;
        expectNear(few[(y * 64 + x) * 4 + channel]!, sum / 64, 12, `${name}: ${x},${y}`);
      }
      // Without dithering, a quiet row has the same color for long, and then a step.
      let mixed = 0, count = 0;
      for (let y = 0; y < 640; y += 8) for (let x = 0; x < 512; x += 64) {
        const values = Array.from({ length: 64 }, (_, i) => many[(y * 512 + x + i) * 4 + 2]!);
        const range = Math.max(...values) - Math.min(...values);
        if (range === 0 || range > 2 || values[0]! > 80) continue;
        count++;
        if (values.filter((value, i) => i > 0 && value !== values[i - 1]).length > 4) mixed++;
      }
      if (count > 20 && mixed / count < 0.6) throw new Error(`${name}: only ${mixed} of ${count} quiet rows are dithered`);
    }
  },

  async "a light is as thick on a canvas lying down as on a standing one"() {
    const stage = openStage(300, 300);
    const tide = glowPresets.find(({ background }) => background.form === "tide")!.background;
    const inWhite = { ...tide, angle: 0, color: [0, 0, 0, 1], first: [1, 1, 1, 1], second: [1, 1, 1, 1], grain: 0 } as const;
    /** Rows from the brightest one up to where half of it is left, in the middle. */
    const thickness = (width: number, height: number) => {
      const pixels = show(stage, inWhite, width, height);
      const column = Array.from({ length: height }, (_, y) => pixels[(y * 300 + width / 2) * 4]!);
      const brightest = column.indexOf(Math.max(...column));
      return brightest - column.findIndex((value) => value > column[brightest]! / 2);
    };
    const standing = thickness(150, 300);
    if (standing < 5) throw new Error(`no light to be measured: ${standing}`);
    expectNear(thickness(300, 150), standing, 1.5, "rows of light lying down");
  },

  async "drawApart gives a glow as on the screen, also with a pattern on top and when neither is built yet"() {
    givePatternDrawings(patternDrawings);
    // Told apart from the others. If not, drawApart would go round without end, and without a pause in which this check could fail.
    const drawing = createBackgroundDrawing(openStage(60, 60).gl, 0, { linked: async () => {}, finished: async () => true });
    for (const { draw } of drawing.glowWarmUps()) draw();
    expectEqual(drawing.isGlowBuilt && !drawing.isBuilt, true, "only the glow is built");
    drawing.dispose();
    const { background } = glowPresets[0]!;
    const hearts: PatternOnTop = { pattern: "hearts", strength: 1, spacing: 30, angle: 0, colors: [[0, 1, 0, 1]] };
    let plain: Uint8Array | undefined;
    for (const patternOnTop of [undefined, hearts]) {
      const stage = openStage(60, 60);
      const collage = collageOf(60, 60, { background, ...(patternOnTop && { patternOnTop }) });
      const calls = countCalls(stage.gl, ["linkProgram"]);
      const pictures: Uint8ClampedArray[] = [];
      for (let i = 0; i < 2; i++) pictures.push((await Promise.race([
        stage.renderer.drawApart(60, 60, collage, [], new Float32Array()),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error("it never comes")), 30_000)),
      ]))!.data);
      expectEqual((calls.linkProgram ?? 0) > 0, true, "built for it");
      stage.renderer.setCollage(collage, [], new Float32Array());
      stage.renderer.setView({ scale: 1, offsetX: 0, offsetY: 0 });
      const screen = stage.pixels();
      for (const picture of pictures) for (let i = 0; i < screen.length; i++) expectNear(picture[i]!, screen[i]!, 1, `value ${i}`);
      if (!plain) plain = screen;
      else {
        const [before, green] = [plain, screen.filter((value, i) => i % 4 === 1 && value > 250).length];
        if (green < 60 || green > 2400) throw new Error(`the hearts cover ${green} pixels`);
        // Between them the glow is as before.
        for (let i = 0; i < screen.length; i += 4) if (screen[i + 1]! < before[i + 1]! + 2) expectNear(screen[i]!, before[i]!, 2, `the glow at ${i}`);
      }
    }
  },

  async "a glow is built only when it is prepared or drawn, once"() {
    const stage = openStage(60, 60);
    const glow = glowPresets[0]!.background;
    show(stage, { kind: "solid", color: [0, 0, 1, 1], grain: 0 }, 60, 60);
    const calls = countCalls(stage.gl, ["linkProgram"]);
    await stage.renderer.prepareBackgrounds();
    expectEqual(calls.linkProgram, 0, "programs for the others");
    for (let i = 0; i < 2; i++) await stage.renderer.prepareGlow();
    expectEqual(calls.linkProgram, 1, "programs for a glow");
    const before = show(stage, glow, 60, 60);
    expectEqual(calls.linkProgram, 1, "programs once it is drawn");
    await loseAndRestore(stage, async () => {
      await stage.renderer.prepareGlow();
    });
    expectSame(show(stage, glow, 60, 60), before);
  },

  async "quiet gradients have no bands"() {
    const stage = openStage(256, 256);
    for (const id of ["linen", "paper", "midnight"]) {
      // Drawn four times as large as the element, so that one step of color is wide.
      const background = presetNamed(id) as GradientBackground;
      const pixels = show(stage, background, 1024, 1024);
      const colorAt = gradientColors(background, 1024, 1024);
      for (let top = 0; top < 256; top += 4) {
        for (let left = 0; left < 256; left += 64) {
          for (let channel = 0; channel < 3; channel++) {
            let difference = 0;
            for (let i = 0; i < 256; i++) {
              const [x, y] = [left + i % 64, top + (i >> 6)];
              difference += pixels[(y * 256 + x) * 4 + channel]! - colorAt(x + 0.5, y + 0.5)[channel]! * 255;
            }
            // Without dithering, the middle between two steps is off by half a step.
            expectNear(difference / 256, 0, 0.2, `${id}: mean difference at ${left},${top}`);
          }
        }
      }
    }
  },

  async "patterns match their definition"() {
    const stage = openStage(120, 90);
    for (const shape of ["dots", "lines", "checks", "grid", "waves", "zigzag", "gingham"] as const) {
      for (const [size, angle, spacing, scale] of [[0.6, 0, 40, 1], [1, 0, 40, 1], [1, 30, 33, 1], [0.3, -200, 50, 0.7], [0, 20, 40, 1]] as const) {
        const [width, height] = [120 / scale, 90 / scale];
        const turn = angle * Math.PI / 180;
        const shareInside = (x: number, y: number): number => {
          const u = ((x - width / 2) * Math.cos(turn) + (y - height / 2) * Math.sin(turn)) / spacing;
          const v = ((y - height / 2) * Math.cos(turn) - (x - width / 2) * Math.sin(turn)) / spacing;
          const [column, row] = [Math.floor(u + 0.5), Math.floor(v + 0.5)];
          if (shape === "dots") return Number(Math.hypot(u - column, v - row) < size / 2);
          const isInLine = (across: number) => Number(Math.abs(across - Math.floor(across + 0.5)) < size / 2 || size === 1);
          switch (shape) {
            case "lines": return isInLine(v);
            case "grid": return Math.max(isInLine(u), isInLine(v));
            case "waves": return isInLine(v - 0.16 * Math.sin(2 * Math.PI * u));
            case "zigzag": return isInLine(v - 0.25 + Math.abs(u - Math.floor(u) - 0.5));
            case "gingham": return (isInLine(u) + isInLine(v)) / 2;
          }
          return Number(Math.max(Math.abs(u - column), Math.abs(v - row)) < size / 2 && (column + row) % 2 === 0);
        };
        // An edge may be smoothed a little differently than by counting 64 points in the pixel.
        const pixels = show(stage, { ...DOTS, shape, size, angle, spacing }, width, height, scale);
        expectColors(stage, pixels, `${shape} of size ${size} at ${angle}`, scale, 36, (x, y) => {
          let inside = 0;
          for (let i = 0; i < 64; i++) inside += shareInside(x + ((i % 8 + 0.5) / 8 - 0.5) / scale, y + (((i >> 3) + 0.5) / 8 - 0.5) / scale);
          return [inside / 64, inside / 64, inside / 64, 1];
        });
        if (shape === "lines" && size === 1 && pixels.some((value) => value !== 255)) throw new Error("lines that touch show a seam");
      }
    }
  },

  async "the later patterns have their share of the color, large and too small to see"() {
    const stage = openStage(240, 240);
    // How much of the background each covers, by its definition. Those with chance in them have a wider margin.
    const { PI } = Math;
    for (const [shape, size, share, margin] of [
      ["grid", 0.2, 0.36, 0.01], ["waves", 0.4, 0.4, 0.01], ["zigzag", 0.4, 0.4, 0.01], ["gingham", 0.5, 0.5, 0.01], ["hearts", 0.6, 0.216, 0.03], ["stars", 0.6, 0.132, 0.03],
      ["scales", 0.2, PI / 4 * 0.19, 0.01], ["confetti", 0.6, 0.083, 0.03], ["linen", 0.8, 0.4, 0.05], ["paper", 0.8, 0.32, 0.05],
      ["lights", 1, 0.042, 0.012], ["paws", 0.6, 0.162, 0.01], ["lattice", 0.03, 0.122, 0.01], ["blossoms", 0.5, 0.09, 0.02], ["postmarks", 0.86, 0.058, 0.02], ["mirrors", 0.92, 0.25, 0.05],
    ] as const) {
      const background: Background = { ...DOTS, shape, size, spacing: 30, angle: 0 };
      const large = spread(show(stage, background, 240, 240));
      expectNear(large.mean, share * 255, margin * 255, `mean of ${shape}`);
      if (large.deviation < 8) throw new Error(`${shape} can't be seen: ${large.deviation}`);
      const small = spread(show(stage, { ...background, spacing: 5, angle: 10 }, 12000, 12000, 0.02));
      expectNear(small.mean, share * 255, margin * 255 + 3, `mean of small ${shape}`);
      expectNear(small.deviation, 0, 9, `unevenness of small ${shape}`);
    }
  },

  async "a small picture shows of the later patterns what a poster shows from far away"() {
    const stage = openStage(1024, 1024);
    const side = 32;
    const areas = (pixels: Uint8Array, width: number, step: number) => Array.from({ length: 16 }, (_, area) => {
      let sum = 0;
      for (let y = 0; y < step; y++) for (let x = 0; x < step; x++) sum += pixels[(((area >> 2) * step + y) * width + (area % 4) * step + x) * 4]!;
      return sum / step ** 2;
    });
    for (const shape of patternShapes.slice(3)) {
      const background: Background = { ...DOTS, shape, size: 0.5, spacing: 33, angle: 10 };
      for (const place of [0, 1400]) {
        // 32 pixels of a picture 750 wide, and the same part of a poster 32 times as wide.
        const small = areas(show(stage, background, 1500, 1500, 0.5, -place * 0.5, -place * 0.5), 1024, side / 4);
        const poster = areas(show(stage, background, 1500, 1500, 16, -place * 16, -place * 16), 1024, 256);
        for (const [i, value] of small.entries()) expectNear(value, poster[i]!, 8, `${shape} at ${place}, area ${i}`);
      }
    }
  },

  async "no stray lines go through the later patterns"() {
    const stage = openStage(2160, 300);
    // A stray line comes from a pixel that lies exactly on a border of the pattern. A hundred-thousandth larger, no pixel does, and all else looks the same.
    for (const [width, height, scale, spacings, angles] of [[2160, 2160, 1, [38.88, 47.52, 100], [0, 45, 135]], [3000, 1500, 1, [54, 66], [0, 45]], [1080, 1350, 2, [19.44, 23.76], [0]], [1500, 1000, 1, [100], [45, 135]]] as const) {
      for (const shape of patternShapes.slice(3)) for (const spacing of spacings) for (const angle of angles) {
        const background: Background = { ...DOTS, shape, size: 0.5, spacing, angle };
        const [exact, larger] = [scale, scale * 1.00001].map((drawn) => show(stage, background, width, height, drawn, Math.min(0, Math.round(1080 - width * scale / 2)), Math.round(150 - height * scale / 2)));
        for (let i = 0; i < exact!.length; i += 4) {
          if (Math.abs(exact![i]! - larger![i]!) > 20) throw new Error(`${shape}, ${spacing} apart at ${angle} degrees on ${width} x ${height}: ${i / 4 % 2160},${Math.floor(i / 4 / 2160)} is ${exact![i]}, not ${larger![i]}`);
        }
      }
    }
  },

  async "stars of any size are whole"() {
    const stage = openStage(200, 200);
    // Where two rows meet, every star has ended.
    const pixels = show(stage, { ...DOTS, shape: "stars", spacing: 100, size: 1 }, 200, 200);
    for (let x = 0; x < 200; x++) for (const y of [49, 50, 149, 150]) expectPixel(stage, pixels, x, y, [0, 0, 0, 255]);
  },

  async "patterns too small to see become their average"() {
    const stage = openStage(100, 100);
    for (const [shape, share] of [["dots", Math.PI / 4 * 0.36], ["lines", 0.6], ["checks", 0.18]] as const) {
      const { mean, deviation } = spread(show(stage, { ...DOTS, shape, spacing: 5, angle: 10 }, 5000, 5000, 0.02));
      expectNear(mean, share * 255, 4, `mean of small ${shape}`);
      expectNear(deviation, 0, 9, `unevenness of small ${shape}`);
    }
  },

  async "images cover, fit inside and repeat"() {
    // Twice as wide as high: red, then green.
    const image = () => photo(80, 40, (x) => x < 40 ? RED : GREEN);
    const stage = openStage(100, 100);
    show(stage, IMAGE, 100, 100);
    await givePicture(stage, image());
    const cover = show(stage, IMAGE, 100, 100);
    for (const [x, color] of [[2, RED], [46, RED], [54, GREEN], [97, GREEN]] as const) expectPixel(stage, cover, x, 50, color);
    const contain = show(stage, { ...IMAGE, fit: "contain" }, 100, 100);
    for (const [y, color] of [[10, BLUE], [23, BLUE], [26, RED], [73, RED], [76, BLUE]] as const) expectPixel(stage, contain, 20, y, color);
    // The longer side may be half the canvas's short side, 50, so a copy is 50 x 25.
    const tile = show(stage, { ...IMAGE, fit: "tile" }, 100, 100);
    for (const [x, color] of [[12, RED], [37, GREEN], [62, RED], [87, GREEN]] as const) {
      for (const y of [5, 30, 90]) expectPixel(stage, tile, x, y, color);
    }
    // On a large canvas a copy keeps its own size.
    const small = show(stage, { ...IMAGE, fit: "tile" }, 1000, 1000);
    for (const [x, color] of [[20, RED], [60, GREEN], [95, RED]] as const) expectPixel(stage, small, x, 50, color);
  },

  async "a missing picture shows its color"() {
    const stage = openStage(40, 40);
    const photoBackground: Background = { kind: "photo", photoId: "sky", blur: 0.5, color: [0, 1, 0, 1], grain: 0 };
    const expectAll = (background: Background, color: Color) => {
      const pixels = show(stage, background, 40, 40);
      for (const at of [0, 20, 39]) expectPixel(stage, pixels, at, at, color);
    };
    expectAll(photoBackground, GREEN);
    await givePicture(stage, photo(8, 8, () => RED), "image");
    await givePicture(stage, photo(8, 8, () => RED), "photo", "other");
    expectAll(photoBackground, GREEN);
    await givePicture(stage, photo(8, 8, () => RED), "photo");
    expectAll(photoBackground, RED);
    await givePicture(stage, photo(8, 8, () => WHITE), "photo", "other");
    expectAll(photoBackground, RED);
    expectAll({ ...IMAGE, blur: 0.5 }, BLUE);
    expectAll(photoBackground, RED);
    stage.renderer.removeThumbnail("sky");
    expectAll(photoBackground, GREEN);
    expectEqual(stage.renderer.stats.textureBytes, 0, "texture bytes");
  },

  async "a late background picture never brings back a removed or replaced photo"() {
    const stage = openStage(40, 40);
    const { renderer } = stage;
    const background: Background = { kind: "photo", photoId: "p", blur: 0, color: [0, 0, 1, 1], grain: 0 };
    const give = (color: Color, request: number) => givePicture(stage, photo(8, 8, () => color), "photo", "p", request);
    const expectShown = (color: Color) => expectPixel(stage, show(stage, background, 40, 40), 20, 20, color);
    const setThumbnail = () => stage.set("p", photo(8, 8, () => RED));
    await setThumbnail();
    await stage.set("another", photo(8, 8, () => RED)); // So that not all memory is given back below.
    const early = renderer.requestBackgroundPicture();
    expectEqual(await give(GREEN, early), false, "a picture given before its background was taken");
    const withoutPicture = renderer.stats.textureBytes;
    for (const change of [setThumbnail, () => renderer.removeThumbnail("p"), () => renderer.removeThumbnail("p")]) {
      expectShown(BLUE);
      const request = renderer.requestBackgroundPicture();
      expectEqual(await give(WHITE, request), true, "a small picture was taken");
      expectEqual(await give(GREEN, request), true, "a larger one for the same request was taken");
      expectShown(GREEN);
      // Another photo is none of its business.
      await stage.set("q", photo(8, 8, () => RED));
      renderer.removeThumbnail("q");
      expectShown(GREEN);
      expectEqual(await give(GREEN, request), true, "a picture after another photo went was taken");
      await change();
      expectEqual(await give(GREEN, request), false, "a picture from before the change was taken");
      expectShown(BLUE);
      expectEqual(renderer.stats.textureBytes, withoutPicture, "texture bytes");
    }
    const first = renderer.requestBackgroundPicture();
    const second = renderer.requestBackgroundPicture();
    expectEqual(await give(WHITE, first), false, "an earlier request was taken");
    expectEqual(await give(GREEN, second), true, "the latest request was taken");
    renderer.setBackgroundPicture(undefined);
    expectEqual(await give(GREEN, second), false, "a picture given after freeing it was taken");
    expectShown(BLUE);
  },

  async "a removed or replaced photo stays away when its picture was requested before its background was set"() {
    const stage = openStage(40, 40);
    const { renderer } = stage;
    const photoBackground = (photoId: string): Background => ({ kind: "photo", photoId, blur: 0, color: [0, 0, 1, 1], grain: 0 });
    const setThumbnail = (id: string) => stage.set(id, photo(8, 8, () => RED));
    for (const before of [{ kind: "solid", color: [0, 0, 1, 1], grain: 0 }, photoBackground("q")] satisfies Background[]) {
      for (const change of [() => setThumbnail("p"), () => renderer.removeThumbnail("p")]) {
        await setThumbnail("p");
        await setThumbnail("q");
        show(stage, before, 40, 40);
        const request = renderer.requestBackgroundPicture();
        await change();
        show(stage, photoBackground("p"), 40, 40);
        expectEqual(await givePicture(stage, photo(8, 8, () => GREEN), "photo", "p", request), false, `a picture from before the change was taken, after ${before.kind}`);
        expectPixel(stage, show(stage, photoBackground("p"), 40, 40), 20, 20, BLUE);
        // The change is none of another photo's business.
        show(stage, photoBackground("q"), 40, 40);
        expectEqual(await givePicture(stage, photo(8, 8, () => GREEN), "photo", "q", request), true, "a picture of another photo was taken");
      }
    }
  },

  async "replacing a photo's thumbnail frees its background picture"() {
    const stage = openStage(40, 40);
    const background: Background = { kind: "photo", photoId: "p", blur: 0.5, color: [0, 0, 1, 1], grain: 0 };
    await stage.set("p", photo(8, 8, () => RED));
    show(stage, background, 40, 40);
    await givePicture(stage, photo(8, 8, () => GREEN), "photo", "p");
    expectPixel(stage, show(stage, background, 40, 40), 20, 20, GREEN);
    await stage.set("p", photo(8, 8, () => RED));
    expectPixel(stage, show(stage, background, 40, 40), 20, 20, BLUE);
  },

  async "a new canvas or fit blurs the picture again"() {
    const stage = openStage(100, 100);
    const image = () => photo(80, 40, (x, y) => x < 40 ? (y < 20 ? RED : WHITE) : GREEN);
    const blurred: ImageBackground = { ...IMAGE, blur: 0.3 };
    const cases = [[blurred, 200, 100], [blurred, 100, 100], [{ ...blurred, fit: "contain" }, 100, 100], [{ ...blurred, fit: "tile" }, 100, 100]] as const;
    show(stage, blurred, 200, 100);
    await givePicture(stage, image());
    const inTurn = cases.map(([background, width, height]) => show(stage, background, width, height));
    for (const [i, [background, width, height]] of cases.entries()) {
      show(stage, background, width, height);
      await givePicture(stage, image());
      expectSame(inTurn[i]!, show(stage, background, width, height));
    }
  },

  async "a shrunk picture averages its pixels"() {
    const stage = openStage(64, 64);
    show(stage, IMAGE, 512, 512, 0.125);
    await givePicture(stage, photo(512, 512, (x, y) => Math.sin(x * 12.9898 + y * 78.233) * 43758.5453 % 1 > 0 ? WHITE : [0, 0, 0, 255]));
    const { mean, deviation } = spread(show(stage, IMAGE, 512, 512, 0.125));
    expectNear(mean, 127.5, 6, "mean");
    expectNear(deviation, 0, 16, "unevenness");
  },

  async "changing the blur stays little work, at every strength"() {
    const stage = openStage(100, 100);
    const { gl } = stage;
    const blurred = (blur: number): Background => ({ ...IMAGE, blur });
    show(stage, blurred(0.5), 4000, 3000, 0.025);
    await givePicture(stage, photo(2048, 1536, (x, y) => (x >> 6) + (y >> 6) & 1 ? RED : WHITE));
    show(stage, blurred(0.01), 4000, 3000, 0.025);
    // Everything drawn into textures: pixels, and how often each reads another texture.
    let pixels = 0;
    let reads = 0;
    const draw = gl.drawArrays.bind(gl);
    gl.drawArrays = (...args) => {
      draw(...args);
      if (!gl.getParameter(gl.FRAMEBUFFER_BINDING)) return;
      const program = gl.getParameter(gl.CURRENT_PROGRAM) as WebGLProgram;
      const pairCount = gl.getUniformLocation(program, "pairCount");
      const [, , width, height] = gl.getParameter(gl.VIEWPORT) as Int32Array;
      pixels += width! * height!;
      reads += width! * height! * (pairCount ? 1 + 2 * Number(gl.getUniform(program, pairCount)) : 4);
    };
    const calls = countCalls(gl, ["generateMipmap", "texImage2D"]);
    for (const [blur, mostPixels, mostReads] of [[0.0101, 3.1, 9.2], [0.015, 3.1, 15.2], [0.02, 1.7, 5.6], [0.05, 0.8, 3], [0.1, 0.3, 1], [0.35, 0.1, 0.4], [1, 0.1, 0.4]] as const) {
      pixels = reads = 0;
      show(stage, blurred(blur), 4000, 3000, 0.025);
      if (pixels === 0) throw new Error(`blur ${blur} was not worked out`);
      if (pixels > mostPixels * 1e6 || reads > mostReads * 1e6) {
        throw new Error(`blur ${blur} draws ${pixels / 1e6} million pixels with ${reads / 1e6} million reads, more than ${mostPixels} and ${mostReads}`);
      }
    }
    expectEqual(calls.generateMipmap! + calls.texImage2D!, 0, "times the picture was prepared again");
  },

  async "blurred pictures match the definition, thin bright lines included"() {
    const stage = openStage(300, 200);
    // The hardest case for a small copy: such lines are up to 10 steps off, and were up to 50 off when sRGB was averaged.
    const isWhite = (x: number, y: number) => x % 60 < 2 || (x > 900 && x < 960) || (y > 660 && y < 700);
    const picture = await photo(1500, 1000, (x, y) => isWhite(x, y) ? WHITE : [0, 0, 0, 255]);
    const linear = (x: number, y: number) => isWhite(x, y) ? 1 : 0;
    for (const blur of [0.02, 0.03, 0.05, 0.11, 0.3]) {
      const deviation = 100 * blur;
      show(stage, { ...IMAGE, blur }, 1500, 1000);
      stage.renderer.setBackgroundPicture({ request: stage.renderer.requestBackgroundPicture(), kind: "image", id: "sky", bitmap: picture, width: 1500, height: 1000 });
      const pixels = show(stage, { ...IMAGE, blur }, 1500, 1000, 1, -900, -600);
      const reach = Math.ceil(deviation * 4);
      const weights = Array.from({ length: reach * 2 + 1 }, (_, i) => Math.exp(-((i - reach) ** 2) / (2 * deviation ** 2)));
      const total = weights.reduce((sum, weight) => sum + weight, 0);
      // White rows or columns: what is left dark is dark both ways.
      const darkAcross = (x: number) => 1 - weights.reduce((sum, weight, i) => sum + weight * linear(x + i - reach, 0), 0) / total;
      const darkDown = (y: number) => 1 - weights.reduce((sum, weight, i) => sum + weight * linear(20, y + i - reach), 0) / total;
      const columns = Array.from({ length: 60 }, (_, i) => darkAcross(900 + i * 5));
      const rows = Array.from({ length: 20 }, (_, i) => darkDown(600 + i * 10));
      for (const [row, down] of rows.entries()) {
        for (const [column, across] of columns.entries()) {
          expectNear(pixels[(row * 10 * 300 + column * 5) * 4]!, srgbFromLinear(1 - across * down) * 255, 12, `blur ${blur} at ${column * 5},${row * 10}`);
        }
      }
    }
    picture.close();
  },

  async "a small picture is enlarged smoothly before a light blur"() {
    const stage = openStage(200, 150);
    // Each pixel is black or white and 24 canvas pixels wide.
    const isWhite = (x: number, y: number) => (x * 7 + y * 11) % 5 < 2;
    const background: Background = { ...IMAGE, blur: 0.01 };
    const [left, top, deviation] = [1000, 900, 1.8];
    show(stage, background, 2400, 1800);
    await givePicture(stage, photo(100, 75, (x, y) => isWhite(x, y) ? WHITE : [0, 0, 0, 255]));
    const pixels = show(stage, background, 2400, 1800, 1, -left, -top);
    /** The part of each picture pixel at a canvas pixel: mixed with the next one by distance, then blurred. */
    const partsAt = (at: number) => {
      const parts = new Map<number, number>();
      let total = 0;
      for (let aside = -8; aside <= 8; aside += 0.25) {
        const weight = Math.exp(-(aside ** 2) / (2 * deviation ** 2));
        const place = (at + 0.5 + aside) / 24 - 0.5, first = Math.floor(place);
        for (const [pixel, part] of [[first, first + 1 - place], [first + 1, place - first]] as const) parts.set(pixel, (parts.get(pixel) ?? 0) + part * weight);
        total += weight;
      }
      return [...parts].map(([pixel, part]) => [pixel, part / total] as const);
    };
    for (let y = 0; y < 150; y += 5) {
      for (let x = 0; x < 200; x += 5) {
        let light = 0;
        for (const [row, down] of partsAt(top + y)) for (const [column, across] of partsAt(left + x)) if (isWhite(column, row)) light += down * across;
        expectNear(pixels[(y * 200 + x) * 4]!, srgbFromLinear(light) * 255, 4, `at ${x},${y}`);
      }
    }
  },

  async "a blur looks the same whatever strength came before"() {
    const stage = openStage(200, 150);
    // One is shrunk into the prepared picture. The other is shrunk into the small one and enlarged into the large one.
    const pictures = [
      () => photo(1600, 1200, (x, y) => (x >> 5) % 3 === 0 || (y >> 6) % 3 === 0 ? WHITE : [120, 0, 40, 255]),
      () => photo(1000, 750, (x, y) => x % 16 < 4 || y % 64 < 4 ? WHITE : [20, 0, 40, 255]),
    ];
    const draw = (blur: number) => show(stage, { ...IMAGE, blur }, 2400, 1800, 1, -1000, -1000);
    draw(0.5);
    for (const picture of pictures) {
      const alone = new Map<number, Uint8Array>();
      for (const blur of [0.01, 0.03, 0.1, 0.5]) {
        await givePicture(stage, picture());
        alone.set(blur, draw(blur));
      }
      // From the small prepared picture to the large one and back.
      await givePicture(stage, picture());
      for (const blur of [0.5, 0.03, 0.01, 0.03, 0.1, 0.5, 0.01]) {
        for (const [i, value] of draw(blur).entries()) expectNear(value, alone.get(blur)![i]!, 6, `blur ${blur}, byte ${i}`);
      }
    }
  },

  async "a new color doesn't prepare an opaque blurred picture again"() {
    const stage = openStage(120, 90);
    const [white, green]: Color[] = [[1, 1, 1, 1], [0, 0.5, 0, 0.5]];
    const opaque = () => photo(320, 160, (x) => x < 160 ? RED : WHITE);
    const partlyClear = () => photo(320, 160, (x) => x < 160 ? [255, 0, 0, 128] : WHITE);
    for (const [name, picture, fit, isPrepared, isBlurred] of [
      ["opaque", opaque, "contain", false, true], ["opaque", opaque, "cover", false, false], ["opaque", opaque, "tile", false, false],
      ["partly clear", partlyClear, "contain", true, true], ["partly clear", partlyClear, "cover", true, true],
    ] as const) {
      for (const blur of [0.02, 0.35]) {
        const draw = (color: Color) => show(stage, { ...IMAGE, fit, blur, color }, 1200, 900, 0.1);
        draw(green!);
        await givePicture(stage, picture());
        const expected = draw(green!);
        await givePicture(stage, picture());
        draw(white!);
        await new Promise((resolve) => setTimeout(resolve, 50)); // the GPU tells later whether the picture is opaque
        draw([0, 0, 1, 1]);
        const calls = countCalls(stage.gl, ["generateMipmap", "texStorage2D"]);
        const pixels = draw(green!);
        for (const [i, value] of pixels.entries()) expectNear(value, expected[i]!, 1, `${name}, ${fit}, blur ${blur}, byte ${i}`);
        expectEqual(calls.generateMipmap! > 0, isPrepared, `${name}, ${fit}, blur ${blur}: prepared again`);
        expectEqual(calls.texStorage2D! > 0, isBlurred, `${name}, ${fit}, blur ${blur}: blurred again`);
      }
    }
  },

  async "a new color shows through a single clear pixel of a blurred picture of any size"() {
    const stage = openStage(40, 40);
    const [blue, green]: Color[] = [[0, 0, 1, 1], [0, 1, 0, 1]];
    for (const [width, height, x, y] of [[1537, 1027, 768, 513], [1534, 1022, 776, 417]] as const) {
      const draw = (color: Color) => show(stage, { ...IMAGE, blur: 0.01, color }, width, height, 1, 20 - x, 20 - y);
      const picture = await photo(width, height, (column, row) => column === x && row === y ? CLEAR : RED);
      const give = () => stage.renderer.setBackgroundPicture({ request: stage.renderer.requestBackgroundPicture(), kind: "image", id: "sky", bitmap: picture, width, height });
      draw(green!);
      give();
      const expected = draw(green!);
      give();
      draw(blue!);
      await new Promise((resolve) => setTimeout(resolve, 50)); // the GPU tells later whether the picture is opaque
      draw([0, 0, 0, 1]);
      const pixels = draw(green!);
      for (const [i, value] of pixels.entries()) expectNear(value, expected[i]!, 1, `${width} x ${height}, byte ${i}`);
      picture.close();
    }
  },

  async "blurring keeps no more than it counts"() {
    const stage = openStage(60, 60);
    const { gl } = stage;
    let bound: WebGLTexture | null = null;
    const textures = new Map<WebGLTexture, number>();
    const [bind, store, remove] = [gl.bindTexture.bind(gl), gl.texStorage2D.bind(gl), gl.deleteTexture.bind(gl)];
    gl.bindTexture = (target, texture) => { bind(target, bound = texture); };
    gl.texStorage2D = (target, levels, format, width, height) => {
      store(target, levels, format, width, height);
      textures.set(bound!, width * height * (format === gl.RGBA16F ? 8 : 4) * (levels > 1 ? 4 / 3 : 1));
    };
    gl.deleteTexture = (texture) => { remove(texture); textures.delete(texture!); };
    const calls = countCalls(gl, ["createFramebuffer", "deleteFramebuffer", "createQuery", "deleteQuery"]);
    const draw = (blur: number) => show(stage, { ...IMAGE, fit: "contain", blur }, 2000, 1500, 0.03);
    draw(0);
    await givePicture(stage, photo(64, 64, () => RED));
    draw(0);
    const { textureBytes } = stage.renderer.stats;
    for (let i = 0; i < 20; i++) {
      draw([0.35, 0.01, 0.05, 1][i % 4]! + i / 1000);
      // The prepared picture and the blurred one.
      expectEqual(textures.size, 2, `textures after ${i + 1} strengths`);
      const kept = [...textures.values()].reduce((sum, bytes) => sum + bytes, 0);
      expectNear(stage.renderer.stats.textureBytes - textureBytes, kept, 2, "texture bytes");
    }
    draw(0);
    expectEqual(textures.size, 0, "textures without a blur");
    expectEqual(stage.renderer.stats.textureBytes, textureBytes, "texture bytes without a blur");
    expectEqual(calls.deleteFramebuffer, calls.createFramebuffer, "deleted framebuffer count");
    expectEqual(calls.deleteQuery, calls.createQuery, "deleted query count");
  },

  async "a picture's clear parts show its color"() {
    const stage = openStage(40, 40);
    for (const blur of [0, 0.3]) {
      const background: Background = { ...IMAGE, blur };
      show(stage, background, 40, 40);
      await givePicture(stage, photo(40, 40, () => CLEAR));
      expectPixel(stage, show(stage, background, 40, 40), 20, 20, BLUE);
      await givePicture(stage, photo(40, 40, () => [255, 0, 0, 128]));
      expectPixel(stage, show(stage, background, 40, 40), 20, 20, [128, 0, 127, 255], 2);
      expectPixel(stage, show(stage, { ...background, color: [0, 0, 0, 0] }, 40, 40), 20, 20, [128, 0, 0, 128], 2);
    }
  },

  async "blur averages linear light and goes on outside the canvas"() {
    const stage = openStage(200, 200);
    for (const [blur, edge] of [[1, 100], [0.3, 100], [1, 20], [0.05, 100]] as const) {
      const background: Background = { ...IMAGE, blur };
      show(stage, background, 200, 200);
      await givePicture(stage, photo(200, 200, (x) => x < edge ? [0, 0, 0, 255] : WHITE));
      const pixels = show(stage, background, 200, 200);
      for (let x = 0; x < 200; x += 5) {
        const expected = srgbFromLinear(gaussianBelow((x + 0.5 - edge) / (20 * blur))) * 255;
        for (const y of [0, 100, 199]) expectNear(pixels[(y * 200 + x) * 4]!, expected, 6, `blur ${blur} at ${x},${y}`);
      }
    }
  },

  async "grain has its strength, fades when shrunk and stays on the canvas"() {
    const stage = openStage(200, 200);
    const grey: Background = { kind: "solid", color: [0.5, 0.5, 0.5, 1], grain: 0.5 };
    const full = show(stage, grey, 2000, 2000);
    expectNear(spread(full).mean, 127.5, 0.5, "mean");
    expectNear(spread(full).deviation, 0.05 * 255, 0.5, "deviation");
    expectEqual(spread(full, 3).deviation, 0, "deviation of alpha");
    for (const scale of [0.7, 0.5, 0.37, 0.1]) {
      expectNear(spread(show(stage, grey, 2000, 2000, scale)).deviation, scale * 0.05 * 255, 0.5, `deviation at scale ${scale}`);
    }
    const enlarged = show(stage, grey, 2000, 2000, 4);
    for (let i = 0; i < 200; i++) expectPixel(stage, enlarged, i, i, [...enlarged.subarray((i & ~3) * 804, (i & ~3) * 804 + 4)] as unknown as Color);
    for (const scale of [1, 0.37]) {
      const before = show(stage, grey, 2000, 2000, scale, -30.3, -40.6);
      const after = show(stage, grey, 2000, 2000, scale, -37.3, -45.6);
      for (let y = 0; y < 190; y += 3) {
        for (let x = 0; x < 190; x += 3) {
          const from = ((y + 5) * 200 + x + 7) * 4;
          expectPixel(stage, after, x, y, [...before.subarray(from, from + 4)] as unknown as Color);
        }
      }
    }
  },

  async "a checkerboard shows only on screen and only through the background"() {
    const checks = (stage: Stage, background: Background) => {
      const pixels = show(stage, background, 32, 32, 1, 4, 4);
      return [6, 14].map((x) => [...pixels.subarray((6 * 40 + x) * 4, (6 * 40 + x) * 4 + 4)].join());
    };
    const clear: Background = { kind: "transparent" };
    const half: Background = { kind: "solid", color: [1, 0, 0, 0.5], grain: 0 };
    const red: Background = { ...half, color: [1, 0, 0, 1] };
    const plain = openStage(40, 40);
    expectEqual(checks(plain, clear).join(" "), "0,0,0,0 0,0,0,0", "transparent export");
    expectEqual(checks(plain, half).join(" "), "128,0,0,128 128,0,0,128", "half clear export");
    const screen = openStage(40, 40, 1, undefined, true);
    expectEqual(checks(screen, clear).join(" "), "255,255,255,255 224,224,224,255", "checkerboard");
    const mixed = show(screen, half, 32, 32, 1, 4, 4);
    expectPixel(screen, mixed, 6, 6, [255, 128, 128, 255]);
    expectPixel(screen, mixed, 14, 6, [240, 112, 112, 255]);
    expectEqual(checks(screen, red).join(" "), "255,0,0,255 255,0,0,255", "opaque on screen");
    expectPixel(screen, show(screen, clear, 32, 32, 1, 4, 4), 1, 1, CLEAR);
    const clearMesh: Background = { kind: "mesh", grain: 0, points: [{ x: 0, y: 0, color: [1, 0, 0, 0] }, { x: 1, y: 1, color: [1, 0, 0, 0] }] };
    expectEqual(checks(screen, clearMesh).join(" "), "255,255,255,255 224,224,224,255", "clear mesh on a checkerboard");
  },

  async "a new angle, color or grain uploads nothing and leaves the photos alone"() {
    const stage = openStage(100, 100);
    await stage.set("a", photo(16, 16, () => RED));
    const blurred: Background = { ...IMAGE, blur: 0.4 };
    const gradient = presetNamed("sundown") as GradientBackground & { kind: "linear-gradient" };
    stage.renderer.setCollage(collageOf(100, 100, { background: blurred }), ["a"], grid(1, 1, 20, 20));
    await givePicture(stage, photo(64, 64, (x) => x < 32 ? RED : WHITE));
    stage.renderer.draw();
    const uploads = ["texImage2D", "texStorage2D", "texSubImage2D", "texSubImage3D", "bufferData", "bufferSubData", "generateMipmap"];
    const calls = countCalls(stage.gl, [...uploads, "drawArrays", "drawArraysInstanced"]);
    const steps: Background[] = [
      { ...blurred, grain: 0.3 }, { ...blurred, grain: 0.6 }, { ...DOTS, angle: 5 }, { ...DOTS, shapeColor: [1, 0, 0, 1] },
      { kind: "solid", color: [0.2, 0.3, 0.4, 1], grain: 0.1 },
    ];
    for (const background of steps) {
      stage.renderer.setBackground(background);
      stage.renderer.draw();
    }
    for (const name of uploads) expectEqual(calls[name], 0, name);
    expectEqual(calls.drawArrays, steps.length, "background draws");
    expectEqual(calls.drawArraysInstanced, steps.length, "photo draws");
    for (const angle of [10, 20, 30]) {
      stage.renderer.setBackground({ ...gradient, angle });
      stage.renderer.setView({ scale: 1, offsetX: angle, offsetY: 0 });
      stage.renderer.draw();
    }
    expectEqual(calls.texImage2D, 1, "uploads of one gradient");
    expectPixel(stage, stage.pixels(), 35, 5, RED);
  },

  async "blur is worked out once"() {
    const stage = openStage(100, 100);
    const blurred: Background = { ...IMAGE, blur: 0.4 };
    show(stage, blurred, 400, 400);
    await givePicture(stage, photo(64, 64, (x) => x < 32 ? RED : WHITE));
    show(stage, blurred, 400, 400);
    const calls = countCalls(stage.gl, ["texStorage2D"]);
    for (let i = 0; i < 5; i++) show(stage, blurred, 400, 400, 0.25 + i / 10, i, -i);
    expectEqual(calls.texStorage2D, 0, "blur steps in five frames");
    show(stage, { ...blurred, blur: 0.5 }, 400, 400);
    if (!calls.texStorage2D) throw new Error("a new strength did not blur again");
  },

  async "a background drawn in tiles is the same as in one piece"() {
    const kinds: readonly Background[] = [
      ...["sundown", "ember", meshPresets[0]!.id].map(presetNamed), { ...DOTS, angle: 25 }, { ...DOTS, shape: "checks", size: 1 }, ...patternShapes.slice(3).map((shape) => ({ ...DOTS, shape, angle: 25 })),
      { ...IMAGE, fit: "tile" }, { ...IMAGE, blur: 0.5 }, { ...IMAGE, fit: "contain" }, ...CLEAR_ENDS, ...glowPresets.map((preset) => ({ ...preset.background, angle: 25 })),
    ].map((background) => ({ ...background, grain: 0.3 }) as Background);
    for (const scale of [1, 1.5]) {
      const [width, height] = [240 * scale, 160 * scale];
      const drawAll = async (tileWidth: number, tileHeight: number) => {
        const pictures = kinds.map(() => new Uint8Array(width * height * 4));
        const stage = openStage(tileWidth, tileHeight);
        for (const [i, background] of kinds.entries()) {
          show(stage, background, 240, 160);
          await givePicture(stage, photo(90, 60, (x, y) => [x * 2, y * 4, 128, 255]));
          for (let top = 0; top < height; top += tileHeight) {
            for (let left = 0; left < width; left += tileWidth) {
              const pixels = show(stage, background, 240, 160, scale, -left, -top);
              for (let y = 0; y < tileHeight; y++) {
                pictures[i]!.set(pixels.subarray(y * tileWidth * 4, (y + 1) * tileWidth * 4), ((top + y) * width + left) * 4);
              }
            }
          }
        }
        return pictures;
      };
      const whole = await drawAll(width, height);
      const tiled = await drawAll(width / 3, height / 2);
      for (const [i, background] of kinds.entries()) {
        try {
          expectSame(tiled[i]!, whole[i]!);
        } catch (error) {
          throw new Error(`${background.kind} at scale ${scale}: ${error}`);
        }
      }
    }
  },

  async "every surface is there in its own color or another one, and the same in tiles"() {
    const [width, height] = [240, 160];
    const drawAll = async (tileWidth: number, tileHeight: number, background: SurfaceBackground, stage: Stage) => {
      await stage.renderer.prepareSurface(background.surface);
      const picture = new Uint8Array(width * height * 4);
      for (let top = 0; top < height; top += tileHeight) for (let left = 0; left < width; left += tileWidth) {
        const pixels = show(stage, background, width, height, 1, -left, -top);
        for (let y = 0; y < tileHeight; y++) picture.set(pixels.subarray(y * tileWidth * 4, (y + 1) * tileWidth * 4), ((top + y) * width + left) * 4);
      }
      return picture;
    };
    const pictures = new Map<SurfaceBackground, Uint8Array>();
    let stage = openStage(width, height);
    for (const surface of surfaceNames) for (const color of [surfaceColors[surface], [0.2, 0.35, 0.6, 1] as const]) {
      const background: SurfaceBackground = { ...OAK, surface, color, angle: 25 };
      const picture = await drawAll(width, height, background, stage);
      pictures.set(background, picture);
      // Stones and stripes of their own colors stay, so those are only about right.
      const tolerance = surface === "terrazzo" ? 75 : surface === "tartan" ? 100 : 32;
      for (const channel of [0, 1, 2] as const) expectNear(spread(picture, channel).mean, color[channel] * 255, tolerance, `${surface}, channel ${channel}`);
      if (Math.max(...[0, 1, 2].map((channel) => spread(picture, channel).deviation)) < 1) throw new Error(`${surface} is only a color`);
    }
    stage = openStage(width / 2, height / 2);
    for (const [background, whole] of pictures) {
      const tiled = await drawAll(width / 2, height / 2, background, stage);
      const most = tiled.reduce((most, value, i) => Math.max(most, Math.abs(value - whole[i]!)), 0);
      if (most > 3) throw new Error(`${background.surface} is up to ${most} off in tiles`);
    }
  },

  async "a surface on screen is its color, then roughly there, then as good as in a file, and another color draws nothing of it again"() {
    await improvesOnScreen();
  },

  async "the same for a surface that is drawn elsewhere, where these graphics build nothing for it"() {
    const drawElsewhere = createSheetDrawing(), asked: SheetRequest[] = [];
    await improvesOnScreen((request) => {
      asked.push(request);
      return drawElsewhere(request, () => false);
    });
    expectEqual(asked.map(({ isQuick, isForScreen }) => `${isQuick} ${isForScreen}`).join(), "true true,false true,false false", "drawings: a quick one, a good one, and one for a preview");
  },

  async "where a surface can't be drawn elsewhere, these graphics do it"() {
    await improvesOnScreen(async () => "impossible");
  },

  async "a rough surface that stood on the screen goes once the fine one is there, and the fine one is then kept"() {
    let giveFine = () => {};
    const { stage, improved } = await openLastingStage(({ isQuick, side }) => new Promise((resolve) => {
      const sheet = { width: side, height: Math.round(side * 0.75), pixels: new Uint8Array(side * Math.round(side * 0.75) * 4).fill(isQuick ? 60 : 200) };
      if (isQuick) resolve(sheet);
      else giveFine = () => resolve(sheet);
    }));
    const draw = () => show(stage, OAK, 200, 150);
    const rough = improved();
    draw();
    await rough;
    const calls = countCalls(stage.gl, ["blitFramebuffer"]);
    const before = [draw(), draw(), draw(), draw()].at(-1)!;
    if (calls.blitFramebuffer! < 2) throw new Error("the rough one was not kept, so this says nothing");
    const fine = improved();
    await new Promise((resolve) => setTimeout(resolve, 400)); // It is asked for after a while.
    giveFine();
    await fine;
    const first = draw();
    if (spread(first).mean - spread(before).mean < 20) throw new Error("the rough one stays");
    const copies = calls.blitFramebuffer;
    for (let i = 0; i < 4; i++) expectSame(draw(), first);
    if (calls.blitFramebuffer === copies) throw new Error("the fine one is not kept");
    stage.renderer.dispose();
  },

  async "a surface from the screen is the same in a file of its size, stays however close a video comes, and nobody waits for one that is over"() {
    const canvas = { width: 1200, height: 800 }, background = { ...OAK, centimeter: 60, angle: 25 };
    const stage = openStage(canvas.width, canvas.height);
    await stage.renderer.prepareSurface("oak");
    const own = show(stage, background, canvas.width, canvas.height).slice();
    const drawElsewhere = createSheetDrawing(), request = { background, canvas, side: sheetSide(canvas), isQuick: false, isForScreen: true };
    expectEqual(await drawElsewhere(request, () => true), undefined, "one that is over");
    const sheet = (await drawElsewhere(request, () => false))!;
    const file = openStage(canvas.width, canvas.height);
    file.renderer.giveSurface(sheet, background, canvas);
    const calls = countCalls(file.gl, ["linkProgram", "texStorage2D"]);
    const most = show(file, background, canvas.width, canvas.height).reduce((most, value, i) => Math.max(most, Math.abs(value - own[i]!)), 0);
    if (most > 2) throw new Error(`it is up to ${most} off`);
    expectEqual(calls.texStorage2D, 0, "more drawings of it");
    // Drawn anew for each picture of a video, it would take minutes. A larger file isn't given one.
    show(file, background, canvas.width, canvas.height, 1.5);
    expectEqual(calls.texStorage2D, 0, "more drawings when it is closer");
  },

  async "every pattern over a background is there, is the same in tiles, and is under the photos"() {
    givePatternDrawings(patternDrawings);
    for (const pattern of topPatterns) {
      const patternOnTop: PatternOnTop = { pattern, strength: 1, spacing: 60, angle: 20, colors: [[1, 1, 1, 1], [1, 0, 0, 1], [0, 1, 1, 1]] };
      const draw = async (tileWidth: number, tileHeight: number, background: Background | readonly [number, number, number, number]) => {
        const picture = new Uint8Array(240 * 160 * 4);
        const stage = openStage(tileWidth, tileHeight);
        await stage.set("a", photo(16, 16, () => GREEN));
        const collage = collageOf(240, 160, { background, patternOnTop });
        await stage.renderer.preparePattern(patternOnTop);
        for (let top = 0; top < 160; top += tileHeight) for (let left = 0; left < 240; left += tileWidth) {
          stage.renderer.setCollage(collage, ["a"], Float32Array.of(100, 60, 40, 40));
          stage.renderer.setView({ scale: 1, offsetX: -left, offsetY: -top });
          const pixels = stage.pixels();
          for (let y = 0; y < tileHeight; y++) picture.set(pixels.subarray(y * tileWidth * 4, (y + 1) * tileWidth * 4), ((top + y) * 240 + left) * 4);
        }
        return picture;
      };
      const whole = await draw(240, 160, [0, 0, 0.4, 1]);
      try {
        expectSame(await draw(80, 80, [0, 0, 0.4, 1]), whole);
      } catch (error) {
        throw new Error(`${pattern}: ${error}`);
      }
      const colored = whole.filter((value, i) => i % 4 === 0 && value > 128).length / (240 * 160);
      if (colored < 0.01 || colored > 0.7) throw new Error(`${pattern} covers ${Math.round(colored * 100)} %`);
      for (let y = 62; y < 98; y++) for (let x = 102; x < 138; x++) if (whole[(y * 240 + x) * 4]) throw new Error(`${pattern} is on the photo`);
      // Without a background, only the pattern is there.
      const alone = await draw(240, 160, CLEAR);
      const [empty, full] = [0, 255].map((alpha) => alone.filter((value, i) => i % 4 === 3 && value === alpha).length);
      if (!empty || !full) throw new Error(`${pattern} alone has ${empty} empty and ${full} full pixels`);
    }
  },

  async "a pattern on top follows its strength, waits until it is built, and comes back after a lost context"() {
    givePatternDrawings(patternDrawings);
    const stage = openStage(200, 200);
    const patternOnTop: PatternOnTop = { pattern: "hearts", strength: 1, spacing: 50, angle: 0, colors: [[1, 0, 0, 1]] };
    const draw = (strength: number) => {
      stage.renderer.setCollage(collageOf(200, 200, { patternOnTop: { ...patternOnTop, strength } }), [], new Float32Array());
      stage.renderer.setView({ scale: 1, offsetX: 0, offsetY: 0 });
      return Math.max(...stage.pixels().filter((_, i) => i % 4 === 0));
    };
    expectEqual(draw(1), 0, "the red before it is built");
    await stage.renderer.preparePattern(patternOnTop);
    expectNear(draw(1), 255, 1, "the red at full strength");
    expectNear(draw(0.5), 128, 2, "the red at half strength");
    expectEqual(draw(0), 0, "the red without strength");
    await loseAndRestore(stage);
    await stage.renderer.preparePattern(patternOnTop);
    expectNear(draw(1), 255, 1, "the red after a lost context");
  },

  async "what is built ahead is never drawn on the element, which would be empty until the next frame"() {
    givePatternDrawings(patternDrawings);
    const { gl, renderer } = openStage(40, 40);
    const draw = gl.drawArrays.bind(gl);
    let count = 0, onElement = 0;
    gl.drawArrays = (...rest) => {
      count++;
      if (!gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING)) onElement++;
      draw(...rest);
    };
    for (const pattern of topPatterns) await renderer.preparePattern({ pattern, strength: 1, spacing: 60, angle: 0, colors: [[1, 1, 1, 1]] });
    if (count < topPatterns.length) throw new Error(`${count} drawings for ${topPatterns.length} patterns`);
    await renderer.prepareBackgrounds();
    await renderer.prepareGlow();
    await renderer.prepareBlur();
    expectEqual(onElement, 0, "drawings on the element");
  },

  async "neither is a preview of a surface, wherever the surface is drawn"() {
    const elsewhere = createSheetDrawing();
    const ways: Record<string, DrawSheet> = { elsewhere: (request) => elsewhere(request, () => false), here: async () => "impossible" };
    for (const [way, drawSheet] of Object.entries(ways)) {
      const { stage } = await openLastingStage(drawSheet);
      show(stage, { kind: "solid", color: [0, 0, 1, 1], grain: 0 }, 200, 150);
      const { gl, renderer } = stage;
      let count = 0;
      const onElement: string[] = [];
      for (const name of ["drawArrays", "drawArraysInstanced", "clear", "blitFramebuffer"] as const) {
        const call = gl[name].bind(gl) as (...rest: unknown[]) => void;
        Object.assign(gl, { [name]: (...rest: unknown[]) => {
          count++;
          if (!gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING)) onElement.push(name);
          call(...rest);
        } });
      }
      const collage = collageOf(300, 200, { background: { ...OAK, surface: "linen" }, photoStyle: { shadow: { strength: 0.3, softness: 20, distance: 5 }, frame: { kind: "print", width: 9 } } });
      if (!await renderer.drawApart(60, 40, collage, ["a"], Float32Array.of(50, 40, 120, 90))) throw new Error(`${way}: no preview`);
      if (count === 0) throw new Error(`${way}: nothing was drawn, so this says nothing`);
      expectEqual(onElement.join(), "", `drawings on the element, ${way}`);
      renderer.dispose();
    }
  },

  async "a finished background is drawn twice, then copied exactly while photos change"() {
    givePatternDrawings(patternDrawings);
    const stage = openStage(120, 90);
    await stage.set("a", photo(16, 16, () => GREEN));
    await stage.set("b", photo(16, 16, () => RED));
    const hearts: PatternOnTop = { pattern: "hearts", strength: 0.7, spacing: 40, angle: 10, colors: [[1, 1, 1, 1]] };
    await stage.renderer.preparePattern(hearts);
    const clear = { kind: "transparent" } as const;
    const sky = { ...IMAGE, imageId: "sky" };
    /** `width` is the photo's. */
    const draw = ([background, patternOnTop, scale = 1, offset = 0]: readonly [Background, PatternOnTop?, number?, number?], width: number) => {
      stage.renderer.setCollage(collageOf(100, 80, { background, ...(patternOnTop && { patternOnTop }) }), ["a"], Float32Array.of(20, 20, width, 30));
      stage.renderer.setView({ scale, offsetX: offset, offsetY: offset });
      return stage.pixels();
    };
    const looks: Record<string, Parameters<typeof draw>[0]> = {
      "a pattern on a color": [{ kind: "solid", color: [0, 0, 0.4, 1], grain: 0 }, hearts],
      "a mesh with a pattern": [presetNamed(meshPresets[0]!.id), hearts],
      "a glow": [glowPresets[0]!.background],
      "a glow with a pattern": [glowPresets[1]!.background, hearts],
      "a pattern as the background": [{ ...DOTS, grain: 1 }],
      "a pattern on nothing": [clear, hearts],
      "a view that is moved by part of a pixel": [DOTS, hearts, 1, 7.4],
      "a canvas larger than the element": [DOTS, hearts, 3, -31.3],
    };
    for (const [name, look] of Object.entries(looks)) {
      const before = [draw(look, 30), draw(look, 60)];
      const calls = countCalls(stage.gl, ["drawArrays", "blitFramebuffer"]);
      const after = [draw(look, 30), draw(look, 60)];
      if (calls.blitFramebuffer !== 2) throw new Error(`${name}: ${calls.blitFramebuffer} copies`);
      try {
        for (const i of [0, 1]) expectSame(after[i]!, before[i]!);
      } catch (error) {
        throw new Error(`${name}: ${error}`);
      }
      delete (stage.gl as { drawArrays?: unknown }).drawArrays;
      delete (stage.gl as { blitFramebuffer?: unknown }).blitFramebuffer;
    }

    expectEqual(stage.renderer.stats.finishedBackgroundBytes, 120 * 90 * 4, "bytes kept");

    // Whatever changes the background is seen at once, also right after a copy.
    const usual = looks["a pattern on a color"]!;
    const differs = (what: string, change: () => Uint8Array) => {
      draw([DOTS], 30); // Nothing is kept after it.
      const expected = change();
      let copied = draw(usual, 30);
      for (let i = 0; i < 2; i++) copied = draw(usual, 30);
      const changed = change();
      if (!changed.some((value, i) => value !== copied[i])) throw new Error(`${what} isn't seen`);
      expectSame(changed, expected);
      draw(usual, 30);
      expectSame(draw(usual, 30), copied);
    };
    differs("another color", () => draw([{ kind: "solid", color: [0.4, 0, 0, 1], grain: 0 }, hearts], 30));
    for (const [what, change] of Object.entries({ strength: 0.2, angle: 50, spacing: 60, pattern: "dots", colors: [[1, 0, 0, 1]] })) {
      const other = { ...hearts, [what]: change } as PatternOnTop;
      await stage.renderer.preparePattern(other);
      differs(`another ${what}`, () => draw([usual[0], other], 30));
    }
    differs("no pattern", () => draw([usual[0]], 30));
    differs("another place", () => draw([usual[0], hearts, 1, 3], 30));
    differs("another scale", () => draw([usual[0], hearts, 0.8], 30));

    // The picture of the background comes, is replaced and goes.
    const look = [sky, undefined] as const;
    const seen = (color: Color) => { for (let i = 0; i < 4; i++) expectPixel(stage, draw(look, 30), 5, 5, color); };
    seen(BLUE);
    await givePicture(stage, photo(16, 16, () => RED));
    seen(RED);
    await givePicture(stage, photo(16, 16, () => GREEN));
    seen(GREEN);
    stage.renderer.setBackgroundPicture(undefined);
    seen(BLUE);

    // A photo in the background is gone with its thumbnail.
    const ofPhoto = [{ kind: "photo", photoId: "b", blur: 0, color: [0, 0, 1, 1], grain: 0 }] as const;
    draw(ofPhoto, 30);
    await givePicture(stage, photo(16, 16, () => RED), "photo", "b");
    for (let i = 0; i < 3; i++) expectPixel(stage, draw(ofPhoto, 30), 5, 5, RED);
    stage.renderer.removeThumbnail("b");
    expectPixel(stage, draw(ofPhoto, 30), 5, 5, BLUE);

    // It neither goes into a picture drawn apart nor is changed by one.
    const asLarge = collageOf(120, 90, { background: DOTS, patternOnTop: hearts });
    stage.renderer.setCollage(asLarge, [], new Float32Array());
    stage.renderer.setView({ scale: 1, offsetX: 0, offsetY: 0 });
    const large = [stage.pixels(), stage.pixels(), stage.pixels()][2]!;
    for (let i = 0; i < 2; i++) expectSame(new Uint8Array((await stage.renderer.drawApart(120, 90, asLarge, [], new Float32Array()))!.data), large);
    const onScreen = [draw(usual, 30), draw(usual, 30), draw(usual, 30)][2]!;
    await stage.renderer.drawApart(120, 90, collageOf(100, 80, { background: RED.map((value) => value / 255) as never }), [], new Float32Array());
    expectSame(draw(usual, 30), onScreen);
    await loseAndRestore(stage);
    await stage.renderer.preparePattern(hearts);
    const above = 15 * 120 * 4; // The photo is below.
    expectSame(draw(usual, 30).subarray(0, above), onScreen.subarray(0, above));
    await stage.set("a", photo(16, 16, () => GREEN));
    for (let i = 0; i < 4; i++) expectSame(draw(usual, 30), onScreen);
  },

  async "while the view moves, a costly background is moved with it, and drawn sharp once it rests"() {
    givePatternDrawings(patternDrawings);
    let restCount = 0;
    const stage = openStage(200, 150, 1, undefined, false, { onRest: () => void restCount++ });
    const hearts: PatternOnTop = { pattern: "hearts", strength: 0.7, spacing: 40, angle: 10, colors: [[1, 1, 1, 1]] };
    await stage.renderer.preparePattern(hearts);
    const looks: Record<string, readonly [Background, PatternOnTop?]> = {
      "a pattern on a color": [{ kind: "solid", color: [0, 0, 0.4, 1], grain: 0 }, hearts],
      "a mesh": [{ ...presetNamed(meshPresets[0]!.id), grain: 0.5 } as Background],
      "a glow": [glowPresets[0]!.background],
    };
    const calls = countCalls(stage.gl, ["drawArrays", "blitFramebuffer"]);
    const drawn = () => { const count = calls.drawArrays!; calls.drawArrays = 0; return count; };
    /** The largest difference of one value, and the mean. */
    const difference = (a: Uint8Array, b: Uint8Array) => {
      let [most, sum] = [0, 0];
      a.forEach((value, i) => { most = Math.max(most, Math.abs(value - b[i]!)); sum += Math.abs(value - b[i]!); });
      return { most, mean: sum / a.length };
    };
    const rested = async (before: number) => {
      for (let i = 0; i < 100 && restCount === before; i++) await new Promise((resolve) => setTimeout(resolve, 20));
      expectEqual(restCount > before, true, "asked for a sharp one");
    };
    for (const [name, [background, patternOnTop]] of Object.entries(looks)) {
      const collage = collageOf(300, 260, { background, ...(patternOnTop && { patternOnTop }) });
      const at = (...[scale, offsetX, offsetY]: readonly [number, number, number]) => {
        stage.renderer.setCollage(collage, [], new Float32Array());
        stage.renderer.setView({ scale, offsetX, offsetY });
        return stage.pixels();
      };
      /** As without anything kept. */
      const fresh = (...view: readonly [number, number, number]) => {
        stage.renderer.setBackground([1, 0, 0, 1]);
        stage.pixels();
        return at(...view);
      };
      try {
        for (const view of [[1, -30, -20], [1, -4.4, -16.7], [1, 40, 30], [1.3, -60, -40], [0.8, -20, -20], [0.5, 10, 10]] as readonly (readonly [number, number, number])[]) {
          const expected = fresh(...view);
          const start = [1, -10, -25] as const;
          fresh(...start);
          at(...start);
          drawn();
          const waiting = restCount;
          const moving = at(...view);
          const count = drawn();
          const { most, mean } = difference(moving, expected);
          // Half a value may be rounded another way where only a part is drawn.
          if (view[0] === 1 && view[1] !== -4.4 ? most > 1 : mean > 12) throw new Error(`${view} moving differs by ${most}, on average ${mean}`);
          if (view[0] === 1.3 && count > 0) throw new Error(`${count} drawings while zooming in`);
          // So much of this one is new that all of it is drawn at once.
          if (view[1] !== 40) await rested(waiting);
          expectSame(at(...view), expected);
          drawn();
          expectSame(at(...view), expected);
          expectEqual(drawn(), view[1] === -4.4 ? 4 : 0, "drawings at rest"); // Its four edges are faded.
        }
        // Zooming out, and in and out again, step by step. The canvas ends where it should.
        fresh(2, -200, -200);
        at(2, -200, -200);
        drawn();
        for (let scale = 1.95; scale > 0.3; scale *= 0.96) {
          const view = [scale, 100 - 150 * scale, 75 - 130 * scale] as const;
          const moving = at(...view);
          expectEqual(stage.renderer.stats.finishedBackgroundBytes, 200 * 150 * 4, "bytes kept");
          const [left, top] = [100 - 150 * scale, 75 - 130 * scale];
          for (const [x, y] of [[0, 0], [199, 0], [0, 149], [199, 149], [100, 75]] as const) {
            const isInside = x >= left + 1 && x < 200 - left - 2 && y >= top + 1 && y < 150 - top - 2;
            const isOutside = x < left - 1 || x > 200 - left || y < top - 1 || y > 150 - top;
            const alpha = moving[(y * 200 + x) * 4 + 3]!;
            if ((isInside && alpha !== 255) || (isOutside && alpha !== 0)) throw new Error(`${x},${y} has opacity ${alpha} at ${scale}`);
          }
        }
        // Who reads the picture gets a sharp one at once, also of the view that is shown already, and none is asked for later.
        const expected = fresh(1.3, -60, -40);
        fresh(1, -10, -25);
        at(1, -10, -25);
        drawn();
        at(1.3, -60, -40);
        expectEqual(drawn(), 0, "drawings while it is only moved");
        const before = restCount;
        expectSame(stage.pixels(true), expected);
        await new Promise((resolve) => setTimeout(resolve, 400));
        expectEqual(restCount, before, "times it was asked for");
        // Another look is there at once.
        stage.renderer.setBackground([1, 0, 0, 1]);
        expectPixel(stage, stage.pixels(), 100, 75, RED);
        expectEqual(stage.renderer.stats.finishedBackgroundBytes, 0, "bytes kept for one color");
      } catch (error) {
        throw new Error(`${name}: ${error}`);
      }
    }
  },

  async "without room to keep a finished background it is drawn anew, and asked for only once"() {
    const draw = (stage: Stage) => show(stage, DOTS, 60, 60);
    const expected = draw(openStage(60, 60));
    const stage = openStage(60, 60);
    const calls = countCalls(stage.gl, ["blitFramebuffer"]);
    const make = stage.gl.renderbufferStorage.bind(stage.gl);
    let asked = 0;
    stage.gl.renderbufferStorage = (target, format) => {
      asked++;
      make(target, format, 2 ** 30, 2 ** 30); // As if the graphics had no memory left.
    };
    for (let i = 0; i < 5; i++) expectSame(draw(stage), expected);
    expectEqual(asked, 1, "times it was asked for");
    expectEqual(calls.blitFramebuffer, 0, "copies");
    expectEqual(stage.gl.getError(), 0, "errors left");

    // An element that would take too much isn't kept either.
    const other = openStage(60, 60);
    const finished = createFinishedBackground(other.gl, 60 * 60 - 1);
    for (let i = 0; i < 3; i++) finished.drawn("a", "a", { scale: 1, offsetX: 0, offsetY: 0 }, { x: 0, y: 0, width: 60, height: 60 }, false);
    expectEqual(finished.show("a"), false, "shown");
    expectEqual(finished.bytes, 0, "bytes");
  },

  async "no background shows beside a photo at the canvas edge"() {
    const stage = openStage(60, 60);
    await stage.set("a", photo(16, 16, () => RED));
    const draw = (background: Background) => {
      stage.renderer.setCollage(collageOf(50, 50, { background }), ["a"], grid(1, 1, 50, 50));
      stage.renderer.setView({ scale: 1, offsetX: 3.4, offsetY: 4.7 });
      return stage.pixels();
    };
    const plain = draw({ kind: "solid", color: [0, 0, 1, 1], grain: 0 });
    for (const background of [presetNamed("sundown"), { ...DOTS, grain: 1 }]) {
      // Dithering may move a partly covered pixel by one step.
      const different = draw(background).findIndex((value, i) => Math.abs(value - plain[i]!) > 1);
      if (different >= 0) throw new Error(`${background.kind} shows at byte ${different}`);
    }
  },

  async "backgrounds return after a lost context"() {
    const stage = openStage(60, 60);
    const image = () => photo(60, 60, (x) => x < 30 ? RED : GREEN);
    const blurred: Background = { ...IMAGE, blur: 0.4 };
    show(stage, blurred, 60, 60);
    await givePicture(stage, image());
    const before = show(stage, blurred, 60, 60);
    const gradient = show(stage, presetNamed("sundown"), 60, 60);
    show(stage, blurred, 60, 60);
    await loseAndRestore(stage, async () => { await givePicture(stage, image()); });
    expectSame(show(stage, presetNamed("sundown"), 60, 60), gradient);
    expectPixel(stage, show(stage, blurred, 60, 60), 30, 30, BLUE);
    await givePicture(stage, image());
    expectSame(show(stage, blurred, 60, 60), before);
  },

  async "preparing backgrounds and their blur draws once in each turn, changes nothing on screen, and leaves nothing to build or free"() {
    const blurred: Background = { ...IMAGE, blur: 0.4 };
    const image = () => photo(60, 60, (x) => x < 30 ? [255, 0, 0, 128] : GREEN); // See-through, which a browser is tried out with once.
    const unprepared = openStage(60, 60);
    show(unprepared, blurred, 60, 60);
    await givePicture(unprepared, image());
    const expected = show(unprepared, blurred, 60, 60);
    const stage = openStage(60, 60);
    const plain = show(stage, { kind: "solid", color: [0, 0, 1, 1], grain: 0 }, 60, 60);
    const kinds = ["Framebuffer", "Renderbuffer", "Texture"];
    const calls = countCalls(stage.gl, ["linkProgram", "deleteSync", "fenceSync", ...kinds.flatMap((kind) => [`create${kind}`, `delete${kind}`])]);
    const asked = turnsOf(stage.gl);
    const prepare = async () => {
      await stage.renderer.prepareBackgrounds();
      await stage.renderer.prepareBlur();
    };
    await prepare();
    expectEqual(asked().join(), Array(6).fill("background").join(), "drawn before each wait");
    await prepare();
    expectEqual(asked().length, 6, "turns, also when asked again");
    expectEqual(calls.deleteSync, calls.fenceSync, "deleted fences");
    for (const kind of kinds) expectEqual(calls[`delete${kind}`], calls[`create${kind}`], `deleted ${kind}s`);
    expectSame(show(stage, { kind: "solid", color: [0, 0, 1, 1], grain: 0 }, 60, 60), plain);
    const linked = calls.linkProgram;
    show(stage, blurred, 60, 60);
    await givePicture(stage, image());
    expectSame(show(stage, blurred, 60, 60), expected);
    // Also with the picture there.
    await prepare();
    expectSame(show(stage, blurred, 60, 60), expected);
    expectEqual(calls.linkProgram, linked, "programs built by then");
    await loseAndRestore(stage, prepare);
    await prepare();
    expectEqual(asked().length, 12, "turns after the context returned");
  },

  async "a renderer that starts without photos draws them all the same"() {
    const build = (startsWithoutPhotos: boolean) => {
      const element = document.createElement("canvas");
      const linked = countCalls(element.getContext("webgl2", { antialias: false, depth: false, stencil: false })!, ["linkProgram"]);
      const renderer = createRenderer(element, { startsWithoutPhotos, onRestored() {} });
      return { element, linked: linked.linkProgram, renderer };
    };
    const [usual, without] = [build(false), build(true)];
    expectEqual(without.linked, usual.linked! - 1, "programs at the start");
    const pictures: string[] = [];
    for (const { element, renderer } of [usual, without]) {
      renderer.resize(40, 40, 1);
      renderer.setThumbnail("a", await photo(4, 4, () => RED));
      renderer.setCollage(collageOf(40, 40), ["a"], grid(1, 1, 20, 20));
      renderer.setView({ scale: 1, offsetX: 0, offsetY: 0 });
      renderer.draw();
      pictures.push(element.toDataURL());
      renderer.dispose();
    }
    expectEqual(pictures[1], pictures[0], "the picture");
  },
};
