import { fitView, placePhotos, type Collage } from "@quilto/engine";
import { createRenderer, type Renderer, type RendererStats } from "../../src/index.ts";

export interface CheckResult {
  readonly name: string;
  /** Empty when the check passed. */
  readonly problem: string;
}

export interface Measurement extends RendererStats {
  readonly photos: number;
  readonly setThumbnailMs: number;
  /** Eight new thumbnails and a draw, once per animation frame. */
  readonly medianImportFrameMs: number;
  readonly slowestImportFrameMs: number;
  readonly medianPanDrawMs: number;
  readonly slowestPanDrawMs: number;
  readonly restoreMs: number;
}

type Color = readonly [number, number, number, number];
const RED: Color = [255, 0, 0, 255];
const GREEN: Color = [0, 255, 0, 255];
const BLUE: Color = [0, 0, 255, 255];
const YELLOW: Color = [255, 255, 0, 255];
const WHITE: Color = [255, 255, 255, 255];
const CLEAR: Color = [0, 0, 0, 0];

function photo(width: number, height: number, colorAt: (x: number, y: number) => Color): Promise<ImageBitmap> {
  const image = new ImageData(width, height);
  for (let i = 0; i < width * height; i++) image.data.set(colorAt(i % width, Math.floor(i / width)), i * 4);
  return createImageBitmap(image);
}

function collageOf(width: number, height: number, changes: Partial<Collage> = {}): Collage {
  return {
    canvas: { width, height }, layout: { kind: "grid", columns: "auto" },
    margin: 0, gap: 0, cornerRadius: 0, background: [0, 0, 0, 1], ...changes,
  };
}

function grid(count: number, columns: number, cellWidth: number, cellHeight: number, gap = 0): Float32Array {
  return Float32Array.from({ length: count * 4 }, (_, i) => {
    const index = Math.floor(i / 4);
    return [(index % columns) * (cellWidth + gap), Math.floor(index / columns) * (cellHeight + gap), cellWidth, cellHeight][i % 4]!;
  });
}

const ids = (count: number, prefix = "photo") => Array.from({ length: count }, (_, i) => `${prefix}-${i}`);

interface Stage {
  readonly element: HTMLCanvasElement;
  readonly renderer: Renderer;
  readonly gl: WebGL2RenderingContext;
  readonly restored: Promise<void>;
  set(photoId: string, bitmap: Promise<ImageBitmap>): Promise<void>;
  /** Draws and returns every pixel, top row first, premultiplied. */
  pixels(): Uint8Array;
}

let openRenderer: Renderer | undefined;

function openStage(width: number, height: number, pixelRatio = 1, element = document.createElement("canvas")): Stage {
  openRenderer?.dispose();
  element.style.cssText = `display: block; width: ${width}px; height: ${height}px`;
  document.body.replaceChildren(element);
  let onRestored = () => {};
  const restored = new Promise<void>((resolve) => { onRestored = resolve; });
  const renderer = createRenderer(element, { onRestored });
  openRenderer = renderer;
  renderer.resize(width, height, pixelRatio);
  const gl = element.getContext("webgl2")!;
  return {
    element, renderer, gl, restored,
    async set(photoId, bitmap) {
      const thumbnail = await bitmap;
      renderer.setThumbnail(photoId, thumbnail);
      thumbnail.close();
    },
    pixels() {
      renderer.draw();
      const stride = element.width * 4;
      const bottomFirst = new Uint8Array(stride * element.height);
      gl.readPixels(0, 0, element.width, element.height, gl.RGBA, gl.UNSIGNED_BYTE, bottomFirst);
      const topFirst = new Uint8Array(bottomFirst.length);
      for (let y = 0; y < element.height; y++) {
        topFirst.set(bottomFirst.subarray(y * stride, (y + 1) * stride), (element.height - 1 - y) * stride);
      }
      return topFirst;
    },
  };
}

function expectPixel(stage: Stage, pixels: Uint8Array, x: number, y: number, color: Color, tolerance = 1): void {
  const at = (y * stage.element.width + x) * 4;
  for (let channel = 0; channel < 4; channel++) {
    if (Math.abs(pixels[at + channel]! - color[channel]!) > tolerance) {
      throw new Error(`pixel ${x},${y} is ${pixels.subarray(at, at + 4)}, expected ${color}`);
    }
  }
}

function expectSame(actual: Uint8Array, expected: Uint8Array): void {
  const different = actual.findIndex((value, i) => value !== expected[i]);
  if (different >= 0) throw new Error(`pictures differ at byte ${different}: ${actual[different]} and ${expected[different]}`);
}

function expectEqual(actual: unknown, expected: unknown, what: string): void {
  if (actual !== expected) throw new Error(`${what} is ${actual}, expected ${expected}`);
}

const quadrants = (width: number, height: number) => photo(width, height, (x, y) =>
  y < height / 2 ? (x < width / 2 ? RED : GREEN) : (x < width / 2 ? BLUE : YELLOW));

const checks: Record<string, () => Promise<void>> = {
  async "photos are upright and not mirrored"() {
    const stage = openStage(100, 100);
    await stage.set("a", quadrants(128, 128));
    stage.renderer.setCollage(collageOf(100, 100), ["a"], grid(1, 1, 100, 100));
    const pixels = stage.pixels();
    expectPixel(stage, pixels, 20, 20, RED);
    expectPixel(stage, pixels, 80, 20, GREEN);
    expectPixel(stage, pixels, 20, 80, BLUE);
    expectPixel(stage, pixels, 80, 80, YELLOW);
  },

  async "photos are cropped around the center and never stretched"() {
    // 16 px stripes. A square cell shows the middle 64 px, which is 4 whole stripes.
    const stripes = (position: number) => [RED, GREEN, BLUE, YELLOW][Math.floor(position / 16) % 4]!;
    const stage = openStage(200, 100);
    await stage.set("wide", photo(128, 64, (x) => stripes(x)));
    await stage.set("tall", photo(64, 128, (_, y) => stripes(y)));
    stage.renderer.setCollage(collageOf(200, 100), ["wide", "tall"], grid(2, 2, 100, 100));
    const pixels = stage.pixels();
    [BLUE, YELLOW, RED, GREEN].forEach((color, i) => {
      for (const inStripe of [3, 21]) {
        expectPixel(stage, pixels, i * 25 + inStripe, 50, color);
        expectPixel(stage, pixels, 150, i * 25 + inStripe, color);
      }
    });
  },

  async "no colour leaks between photos at any zoom"() {
    const colors = [RED, GREEN, BLUE, YELLOW, WHITE];
    const sizes = [[128, 128], [128, 85], [85, 128], [128, 20], [3, 128]] as const;
    const stage = openStage(640, 640);
    const count = 320;
    // Neighbours differ along atlas rows (step 1) and columns (step 8).
    const colorOf = (i: number) => colors[i % 5]!;
    for (const [i, id] of ids(count).entries()) {
      const [width, height] = sizes[Math.floor(i / 5) % 5]!;
      await stage.set(id, photo(width, height, () => colorOf(i)));
    }
    const cells = grid(count, 20, 100, 100);
    for (const scale of [0.02, 0.07, 0.16, 0.32, 0.4, 0.9, 1.28, 3, 9]) {
      stage.renderer.setCollage(collageOf(2000, 1600), ids(count), cells);
      stage.renderer.setView({ scale, offsetX: 0, offsetY: 0 });
      const pixels = stage.pixels();
      for (let y = 0; y < Math.min(640, Math.floor(1600 * scale)); y++) {
        for (let x = 0; x < Math.min(640, Math.floor(2000 * scale)); x++) {
          const column = (x + 0.5) / scale / 100;
          const row = (y + 0.5) / scale / 100;
          // A pixel center exactly on a shared edge may belong to either photo.
          if (Math.abs(column - Math.round(column)) < 1e-2 || Math.abs(row - Math.round(row)) < 1e-2) continue;
          expectPixel(stage, pixels, x, y, colorOf(Math.floor(row) * 20 + Math.floor(column)));
        }
      }
    }
  },

  async "photos that touch show no lines between them"() {
    const stage = openStage(400, 400);
    await stage.set("a", photo(128, 96, () => WHITE));
    stage.renderer.setCollage(collageOf(1000, 1000), Array(900).fill("a"), grid(900, 30, 1000 / 30, 1000 / 30));
    for (const [scale, offset] of [[0.391, 3.3], [0.377, 7.77], [2.13, -500.4]] as const) {
      stage.renderer.setView({ scale, offsetX: offset, offsetY: offset });
      const pixels = stage.pixels();
      const start = Math.max(0, Math.ceil(offset));
      const end = Math.min(400, Math.floor(offset + 1000 * scale));
      for (let y = start; y < end; y++) for (let x = start; x < end; x++) expectPixel(stage, pixels, x, y, WHITE);
    }
  },

  async "photos reach the edge of the canvas without a line of background"() {
    // Fitted views whose edges fall between pixels. The first one ends on a half pixel.
    for (const [width, height, pixelRatio, canvasWidth, canvasHeight] of [
      [1200, 801, 1, 4000, 4000], [801, 1200, 1, 4000, 4000], [555, 403, 1.25, 1920, 1080], [431, 777, 2, 1080, 1350],
    ] as const) {
      for (const gap of [0, 4]) {
        const stage = openStage(width, height, pixelRatio);
        await stage.set("red", photo(16, 16, () => RED));
        const collage = collageOf(canvasWidth, canvasHeight, { gap, background: [1, 1, 1, 1] });
        const photos = ids(100).map((id) => ({ id, width: 100, height: 100 }));
        const view = fitView(collage.canvas, { width, height }, 24);
        stage.renderer.setCollage(collage, Array(100).fill("red"), placePhotos(photos, collage));
        stage.renderer.setView(view);
        const pixels = stage.pixels();
        const columnCount = stage.element.width;
        const isDrawn = (x: number, y: number) => pixels[(y * columnCount + x) * 4 + 3]! > 0;
        const start = [view.offsetX, view.offsetY].map((offset) => Math.floor(offset * pixelRatio + 1e-3)) as [number, number];
        const end = [view.offsetX + canvasWidth * view.scale, view.offsetY + canvasHeight * view.scale]
          .map((edge) => Math.ceil(edge * pixelRatio - 1e-3) - 1) as [number, number];
        // Well inside the first photo of the row or column.
        const inPhotoX = Math.round(start[0] + (end[0] - start[0]) * 0.04);
        const inPhotoY = Math.round(start[1] + (end[1] - start[1]) * 0.04);
        for (const [x, y] of [[start[0], inPhotoY], [end[0], inPhotoY], [inPhotoX, start[1]], [inPhotoX, end[1]]] as const) {
          const at = (y * columnCount + x) * 4;
          if (isDrawn(x, y) && pixels[at + 1]! > 3) {
            throw new Error(`${width}x${height} gap ${gap}: background shows at ${x},${y}: ${pixels.subarray(at, at + 4)}`);
          }
        }
      }
    }
  },

  async "a canvas that ends inside a pixel fades there, on any background"() {
    // Covers 25% of its first pixel and 50% of its last, both ways. The photo leaves the lower half empty.
    const stage = openStage(20, 20);
    await stage.set("a", photo(16, 16, () => RED));
    stage.renderer.setView({ scale: 1, offsetX: 2.75, offsetY: 2.75 });
    for (const gap of [0, 4]) {
      for (const opacity of [0, 1]) {
        const background = opacity * 255;
        stage.renderer.setCollage(collageOf(12.75, 12.75, { gap, background: [0, 0, 1, opacity] }), ["a"], new Float32Array([0, 0, 12.75, 6.25]));
        const pixels = stage.pixels();
        for (const [x, covered] of [[1, 0], [2, 0.25], [3, 1], [14, 1], [15, 0.5], [16, 0]] as const) {
          expectPixel(stage, pixels, x, 5, [255 * covered, 0, 0, 255 * covered], 2);
          expectPixel(stage, pixels, 5, x, x < 8 ? [255 * covered, 0, 0, 255 * covered] : [0, 0, background * covered, background * covered], 2);
          expectPixel(stage, pixels, x, 12, [0, 0, background * covered, background * covered], 2);
        }
        expectPixel(stage, pixels, 2, 2, [16, 0, 0, 16], 2);
      }
    }
  },

  async "slow panning and zooming move everything smoothly and keep photo sizes"() {
    const stage = openStage(200, 40);
    await stage.set("a", photo(16, 16, () => WHITE));
    stage.renderer.setCollage(collageOf(164, 20, { gap: 4 }), Array(7).fill("a"), grid(7, 7, 20, 20, 4));
    const moves = Array.from({ length: 41 }, (_, i) => ({ scale: 1, offsetX: 5 + i / 20, offsetY: 8 }));
    const zooms = Array.from({ length: 41 }, (_, i) => ({ scale: 1 + i / 2000, offsetX: 5.3, offsetY: 8 }));
    let worst = "";
    let worstPx = 0;
    for (const view of [...moves, ...zooms]) {
      stage.renderer.setView(view);
      const row = stage.pixels().subarray(18 * 200 * 4, 19 * 200 * 4);
      const canvasPoint = (x: number) => view.offsetX + x * view.scale;
      const sum = (channel: number, from: number, to: number, weight: (x: number) => number) => {
        let total = 0;
        for (let x = Math.round(from); x < Math.round(to); x++) total += row[x * 4 + channel]! / 255 * weight(x + 0.5);
        return total;
      };
      const errors = {
        "canvas width": sum(3, 0, 200, () => 1) - 164 * view.scale,
        "canvas center": sum(3, 0, 200, (x) => x) / sum(3, 0, 200, () => 1) - canvasPoint(82),
        ...Object.fromEntries([0, 3, 6].flatMap((i) => {
          const from = canvasPoint(i * 24 - 2);
          const to = canvasPoint(i * 24 + 22);
          const width = sum(0, from, to, () => 1);
          return [
            [`photo ${i} width`, width - 20 * view.scale],
            [`photo ${i} center`, sum(0, from, to, (x) => x) / width - canvasPoint(i * 24 + 10)],
          ];
        })),
      };
      for (const [what, error] of Object.entries(errors)) {
        if (Math.abs(error) <= worstPx) continue;
        worstPx = Math.abs(error);
        worst = `${what} is off by ${error.toFixed(3)} px at offset ${view.offsetX}, scale ${view.scale}`;
      }
    }
    if (worstPx > 0.05) throw new Error(worst);
  },

  async "minified detail averages out instead of flickering"() {
    const stage = openStage(10, 10);
    await stage.set("a", photo(128, 128, (x) => x % 4 < 2 ? WHITE : [0, 0, 0, 255]));
    stage.renderer.setCollage(collageOf(10, 10), ["a"], grid(1, 1, 10, 10));
    const pixels = stage.pixels();
    for (let i = 0; i < 100; i++) expectPixel(stage, pixels, i % 10, Math.floor(i / 10), [128, 128, 128, 255], 2);
  },

  async "corners are round, smooth and limited to half the cell"() {
    const stage = openStage(120, 120);
    await stage.set("a", photo(128, 128, () => WHITE));
    const placements = Float32Array.of(10, 10, 100, 60);
    for (const [cornerRadius, radius] of [[20, 20], [500, 30]] as const) {
      for (const gap of [0, 4]) {
        stage.renderer.setCollage(collageOf(120, 120, { cornerRadius, gap }), ["a"], placements);
        const pixels = stage.pixels();
        let area = 0;
        let partlyCovered = 0;
        for (let y = 10; y < 10 + radius; y++) {
          for (let x = 10; x < 10 + radius; x++) {
            const covered = pixels[(y * 120 + x) * 4]! / 255;
            area += covered;
            if (covered > 0.02 && covered < 0.98) partlyCovered++;
          }
        }
        const quarterCircle = Math.PI * radius ** 2 / 4;
        if (Math.abs(area - quarterCircle) > quarterCircle * 0.01) throw new Error(`corner covers ${area} px, expected ${quarterCircle}`);
        if (partlyCovered < radius) throw new Error(`only ${partlyCovered} smooth edge pixels`);
        for (const [x, y] of [[10, 10], [109, 10], [10, 69], [109, 69]] as const) expectPixel(stage, pixels, x, y, [0, 0, 0, 255]);
        for (const [x, y] of [[60, 10], [60, 69]] as const) expectPixel(stage, pixels, x, y, WHITE);
      }
    }
  },

  async "see-through photos blend correctly on clear and solid backgrounds"() {
    const stage = openStage(64, 64);
    await stage.set("half", photo(64, 64, () => [255, 0, 0, 128]));
    stage.renderer.setCollage(collageOf(64, 64, { background: [0, 1, 0, 0] }), ["half"], grid(1, 1, 64, 64));
    expectPixel(stage, stage.pixels(), 32, 32, [128, 0, 0, 128]);
    stage.renderer.setCollage(collageOf(64, 64, { background: [1, 1, 1, 1] }), ["half"], grid(1, 1, 64, 64));
    expectPixel(stage, stage.pixels(), 32, 32, [255, 127, 127, 255]);
  },

  async "cut-out photos have no dark or coloured fringe"() {
    const stage = openStage(200, 200);
    // White disc; the see-through part hides black.
    await stage.set("disc", photo(128, 128, (x, y) => Math.hypot(x - 63.5, y - 63.5) < 50 ? WHITE : CLEAR));
    stage.renderer.setCollage(collageOf(200, 200, { background: [1, 1, 1, 1] }), ["disc"], grid(1, 1, 200, 200));
    for (const scale of [1, 0.37, 0.1]) {
      stage.renderer.setView({ scale, offsetX: 0, offsetY: 0 });
      const pixels = stage.pixels();
      const size = Math.floor(200 * scale);
      for (let i = 0; i < size ** 2; i++) expectPixel(stage, pixels, i % size, Math.floor(i / size), WHITE);
    }
  },

  async "the background fills the canvas only, and missing thumbnails show a placeholder"() {
    const stage = openStage(100, 100);
    const placements = Float32Array.of(10, 10, 20, 20, 50, 10, 100, 20);
    stage.renderer.setCollage(collageOf(60, 40, { background: [1, 0, 0, 0.5] }), ["missing", "also missing"], placements);
    stage.renderer.setView({ scale: 1, offsetX: 20, offsetY: 30 });
    const pixels = stage.pixels();
    expectPixel(stage, pixels, 20, 30, [128, 0, 0, 128]);
    expectPixel(stage, pixels, 79, 69, [128, 0, 0, 128]);
    for (const [x, y] of [[19, 30], [20, 29], [80, 69], [79, 70], [80, 45]] as const) expectPixel(stage, pixels, x, y, CLEAR);
    expectPixel(stage, pixels, 40, 50, [128, 36, 38, 163], 2);
  },

  async "resize follows the pixel ratio"() {
    const stage = openStage(100, 80, 2);
    expectEqual(`${stage.element.width}x${stage.element.height}`, "200x160", "element size");
    await stage.set("a", photo(8, 8, () => RED));
    stage.renderer.setCollage(collageOf(50, 50), ["a"], grid(1, 1, 50, 50));
    stage.renderer.setView({ scale: 1, offsetX: 10, offsetY: 10 });
    const pixels = stage.pixels();
    expectPixel(stage, pixels, 20, 20, RED);
    expectPixel(stage, pixels, 119, 119, RED);
    expectPixel(stage, pixels, 19, 19, CLEAR);
    expectPixel(stage, pixels, 120, 120, CLEAR);
  },

  async "the atlas grows without changing what is already drawn"() {
    const stage = openStage(320, 320);
    stage.renderer.setCollage(collageOf(320, 320), ids(600), grid(600, 25, 12.8, 12.8));
    for (const id of ids(256)) await stage.set(id, quadrants(128, 100));
    const before = stage.pixels();
    const { textureBytes } = stage.renderer.stats;
    for (const id of ids(300, "outside the collage")) await stage.set(id, photo(128, 128, () => WHITE));
    if (stage.renderer.stats.textureBytes <= textureBytes) throw new Error("the atlas did not grow");
    expectSame(stage.pixels(), before);
    await stage.set("photo-599", photo(10, 10, () => BLUE));
    expectPixel(stage, stage.pixels(), Math.floor(24.5 * 12.8), Math.floor(23.5 * 12.8), BLUE);
    expectEqual(stage.renderer.stats.thumbnailCount, 557, "thumbnail count");
  },

  async "freed space is reused, and replaced photos leave nothing behind"() {
    const stage = openStage(256, 256);
    stage.renderer.setCollage(collageOf(256, 256), ids(256), grid(256, 16, 16, 16));
    for (const id of ids(256)) await stage.set(id, photo(128, 128, () => RED));
    expectPixel(stage, stage.pixels(), 8, 8, RED);
    const { textureBytes } = stage.renderer.stats;
    for (let round = 0; round < 3; round++) {
      for (let i = 0; i < 256; i += 2) stage.renderer.removeThumbnail(`photo-${i}`);
      expectEqual(stage.renderer.stats.thumbnailCount, 128, "thumbnail count");
      const afterRemoving = stage.pixels();
      expectPixel(stage, afterRemoving, 8, 8, [36, 36, 38, 255], 2);
      expectPixel(stage, afterRemoving, 24, 8, RED);
      for (let i = 0; i < 256; i += 2) await stage.set(`photo-${i}`, photo(30, 60, () => GREEN));
    }
    await stage.set("photo-1", photo(60, 30, () => BLUE));
    expectEqual(stage.renderer.stats.textureBytes, textureBytes, "texture bytes");
    const pixels = stage.pixels();
    for (let i = 0; i < 256 * 256; i++) {
      const index = Math.floor(i / 256 / 16) * 16 + Math.floor(i % 256 / 16);
      expectPixel(stage, pixels, i % 256, Math.floor(i / 256), index === 1 ? BLUE : index % 2 ? RED : GREEN);
    }
  },

  async "a replacement with another shape gets its own crop"() {
    const stage = openStage(100, 100);
    stage.renderer.setCollage(collageOf(100, 100), ["a"], grid(1, 1, 100, 100));
    await stage.set("a", quadrants(128, 32));
    expectPixel(stage, stage.pixels(), 20, 20, RED);
    await stage.set("a", quadrants(32, 128));
    const pixels = stage.pixels();
    expectPixel(stage, pixels, 20, 20, RED);
    expectPixel(stage, pixels, 80, 20, GREEN);
    expectPixel(stage, pixels, 20, 80, BLUE);
    expectPixel(stage, pixels, 80, 80, YELLOW);
  },

  async "everything comes back after a lost context"() {
    const stage = openStage(320, 320);
    stage.renderer.setCollage(collageOf(320, 320, { gap: 2, cornerRadius: 4 }), ids(300), grid(300, 20, 14, 14, 2));
    for (const id of ids(299)) await stage.set(id, quadrants(128, 90));
    const before = stage.pixels();
    await loseAndRestore(stage);
    expectSame(stage.pixels(), before);
  },

  async "thumbnails set while the context is lost appear after it returns"() {
    const stage = openStage(100, 100);
    stage.renderer.setCollage(collageOf(100, 100), ["a"], grid(1, 1, 100, 100));
    await loseAndRestore(stage, async () => {
      await stage.set("a", photo(128, 128, () => GREEN));
      stage.renderer.draw();
    });
    expectPixel(stage, stage.pixels(), 50, 50, GREEN);
  },

  async "panning and zooming upload nothing and take one draw call"() {
    const stage = openStage(300, 300);
    stage.renderer.setCollage(collageOf(1000, 1000), ids(1000), grid(1000, 32, 30, 30));
    await stage.set("photo-3", photo(8, 8, () => RED));
    stage.renderer.draw();
    const calls = countCalls(stage.gl, ["bufferData", "bufferSubData", "texSubImage3D", "texStorage3D", "drawArraysInstanced"]);
    for (let i = 0; i < 20; i++) {
      stage.renderer.setView({ scale: 0.3 + i / 10, offsetX: i, offsetY: -i });
      stage.renderer.draw();
      expectEqual(stage.renderer.stats.drawCalls, 1, "draw calls");
    }
    expectEqual(calls.drawArraysInstanced, 20, "counted draw calls");
    expectEqual(calls.bufferData! + calls.bufferSubData! + calls.texSubImage3D! + calls.texStorage3D!, 0, "uploads");
  },

  async "a disposed renderer leaves the next one on the same element alone"() {
    const first = openStage(50, 50);
    const second = openStage(50, 50, 1, first.element);
    const collage = collageOf(50, 50);
    second.renderer.setCollage(collage, ["a"], grid(1, 1, 50, 50));
    await second.set("a", photo(8, 8, () => BLUE));
    const calls = countCalls(second.gl, ["createTexture", "texSubImage3D", "bufferData", "clear", "drawArraysInstanced"]);
    await first.set("late", photo(8, 8, () => GREEN));
    first.renderer.setCollage(collage, ["late"], grid(1, 1, 50, 50));
    first.renderer.resize(20, 20, 1);
    first.renderer.draw();
    first.renderer.dispose();
    for (const [name, count] of Object.entries(calls)) expectEqual(count, 0, `${name} calls after dispose`);
    expectEqual(first.renderer.stats.thumbnailCount, 0, "thumbnail count after dispose");
    expectEqual(second.element.width, 50, "element width");
    expectPixel(second, second.pixels(), 25, 25, BLUE);
  },

  async "dispose frees every GPU object"() {
    const getContext = HTMLCanvasElement.prototype.getContext;
    const kinds = ["Texture", "Buffer", "VertexArray", "Program", "Shader"];
    let calls: Record<string, number> | undefined;
    openRenderer?.dispose();
    openRenderer = undefined;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: never) {
      const gl = getContext.apply(this, args) as unknown as WebGL2RenderingContext;
      calls ??= countCalls(gl, kinds.flatMap((kind) => [`create${kind}`, `delete${kind}`]));
      return gl;
    } as unknown as typeof getContext;
    try {
      const stage = openStage(50, 50);
      for (const id of ids(300)) await stage.set(id, photo(4, 4, () => RED));
      stage.renderer.dispose();
      for (const kind of kinds) {
        if (!calls?.[`create${kind}`]) throw new Error(`no ${kind} was created`);
        expectEqual(calls[`delete${kind}`], calls[`create${kind}`], `deleted ${kind} count`);
      }
      expectEqual(stage.renderer.stats.textureBytes, 0, "texture bytes");
    } finally {
      HTMLCanvasElement.prototype.getContext = getContext;
    }
  },
};

function countCalls(gl: WebGL2RenderingContext, names: readonly string[]): Record<string, number> {
  const calls: Record<string, number> = {};
  const methods = gl as unknown as Record<string, (...args: unknown[]) => unknown>;
  for (const name of names) {
    calls[name] = 0;
    const method = methods[name]!;
    methods[name] = (...args) => {
      calls[name]!++;
      return method.apply(gl, args);
    };
  }
  return calls;
}

/** Returns how long the renderer took to restore itself, in ms. */
async function loseAndRestore(stage: Stage, whileLost?: () => Promise<void>): Promise<number> {
  const lost = new Promise((resolve) => stage.element.addEventListener("webglcontextlost", resolve, { once: true }));
  const extension = stage.gl.getExtension("WEBGL_lose_context")!;
  extension.loseContext();
  await lost;
  await whileLost?.();
  await new Promise((resolve) => setTimeout(resolve)); // restoring is not allowed inside the lost event
  let startedAt = 0;
  // Capturing on the window runs before the renderer's own listener.
  window.addEventListener("webglcontextrestored", () => { startedAt = performance.now(); }, { once: true, capture: true });
  const restoredAt = stage.restored.then(() => performance.now());
  extension.restoreContext();
  return await restoredAt - startedAt;
}

async function runChecks(): Promise<CheckResult[]> {
  const results: CheckResult[] = [];
  for (const [name, check] of Object.entries(checks)) {
    let problem = "";
    try {
      await check();
    } catch (error) {
      problem = String(error);
    }
    results.push({ name, problem });
  }
  return results;
}

/** Gradient photos with a dark round subject, so stretching and blur are easy to see. */
function samplePhoto(i: number): Promise<ImageBitmap> {
  const [width, height] = [[128, 85], [85, 128], [128, 128], [128, 72]][i % 4] as [number, number];
  const context = new OffscreenCanvas(width, height).getContext("2d")!;
  const sky = context.createLinearGradient(0, 0, width, height);
  sky.addColorStop(0, `hsl(${i * 47 % 360} 80% 72%)`);
  sky.addColorStop(1, `hsl(${(i * 47 + 60) % 360} 70% 42%)`);
  context.fillStyle = sky;
  context.fillRect(0, 0, width, height);
  context.fillStyle = `hsl(${i * 47 % 360} 40% 20%)`;
  context.beginPath();
  context.arc(width / 2, height / 2, 24, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = "white";
  context.font = "bold 22px sans-serif";
  context.textAlign = "center";
  context.fillText(String(i), width / 2, height / 2 + 8);
  return createImageBitmap(context.canvas);
}

async function measure(photos: number): Promise<Measurement> {
  const stage = openStage(1000, 700);
  const columns = Math.ceil(Math.sqrt(photos * 1.4));
  stage.renderer.setCollage(
    collageOf(columns * 50, Math.ceil(photos / columns) * 50, { gap: 4, cornerRadius: 6 }), ids(photos), grid(photos, columns, 46, 46, 4));
  const bitmaps = await Promise.all(Array.from({ length: 40 }, (_, i) => samplePhoto(i)));
  const startedAt = performance.now();
  ids(photos).forEach((id, i) => stage.renderer.setThumbnail(id, bitmaps[i % 40]!));
  const setThumbnailMs = (performance.now() - startedAt) / photos;
  stage.pixels(); // waits for the uploads above
  const importTimes: number[] = [];
  for (let i = 0; i < 60; i++) {
    await new Promise(requestAnimationFrame);
    const frameStartedAt = performance.now();
    for (let j = 0; j < 8; j++) stage.renderer.setThumbnail(`photo-${i * 8 + j}`, bitmaps[(i + j) % 40]!);
    stage.renderer.draw();
    importTimes.push(performance.now() - frameStartedAt);
  }
  importTimes.sort((a, b) => a - b);
  bitmaps.forEach((bitmap) => bitmap.close());
  const drawTimes: number[] = [];
  for (let i = 0; i < 60; i++) {
    await new Promise(requestAnimationFrame);
    stage.renderer.setView({ scale: 0.3 + i / 200, offsetX: -i, offsetY: -i });
    stage.renderer.draw();
    drawTimes.push(stage.renderer.stats.drawMs);
  }
  drawTimes.sort((a, b) => a - b);
  const { stats } = stage.renderer;
  const restoreMs = await loseAndRestore(stage);
  return {
    photos, setThumbnailMs, medianImportFrameMs: importTimes[30]!, slowestImportFrameMs: importTimes[59]!,
    medianPanDrawMs: drawTimes[30]!, slowestPanDrawMs: drawTimes[59]!, restoreMs, ...stats,
  };
}

/** 1,000 small photos, with a few missing, for looking at. */
async function showSample(): Promise<void> {
  const stage = openStage(1000, 700);
  const collage = collageOf(1900, 1350, { gap: 6, cornerRadius: 8, background: [0.97, 0.94, 0.88, 1] });
  stage.renderer.setCollage(collage, ids(1000), grid(1000, 38, 44, 44, 6).map((value, i) => i % 4 < 2 ? value + 3 : value));
  for (const [i, id] of ids(1000).entries()) if (i % 37) await stage.set(id, samplePhoto(i));
  stage.renderer.setView({ scale: 0.5, offsetX: 20, offsetY: 12 });
  stage.renderer.draw();
}

Object.assign(window, { runChecks, measure, showSample });
