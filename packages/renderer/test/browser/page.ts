import { noAdjustments, fitView, placePhotos, type Collage, type PhotoCrop } from "@quilto/engine";
import { createRenderer, THUMBNAIL_SIZE, type RendererStats, type SharperCopy } from "../../src/index.ts";
import { backgroundChecks } from "./backgrounds.ts";
import { photoAdjustmentChecks } from "./photo-adjustments.ts";
import { photoStyleChecks } from "./photo-styles.ts";
import {
  BLUE, CLEAR, collageOf, countCalls, disposeStage, expectEqual, expectPixel, expectSame, giveCopy, GREEN, grid, ids, loseAndRestore, openStage,
  photo, RED, turnsOf, WHITE, YELLOW, type Color, type Stage,
} from "./stage.ts";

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
  /** One turned tile moves: a new `setCollage` with angles, and a draw. */
  readonly medianDragFrameMs: number;
  readonly slowestDragFrameMs: number;
  /** One photo is zoomed and moved in its frame: a new `setCollage` with crops, and a draw. */
  readonly medianCropFrameMs: number;
  readonly slowestCropFrameMs: number;
  readonly restoreMs: number;
  /** `updateSharperCopies` with every photo needing more pixels than its thumbnail has. */
  readonly slowestSharperUpdateMs: number;
}

/** Mean difference from the originals per channel, thumbnails then sharper copies. */
const sharpness: string[] = [];

type Original = OffscreenCanvas;

function original(width: number, height: number, paint: (context: OffscreenCanvasRenderingContext2D) => void): Original {
  const canvas = new OffscreenCanvas(width, height);
  paint(canvas.getContext("2d")!);
  return canvas;
}

/** Large and small text, circles and fine lines, on a background that differs by photo. */
const detailedOriginal = (width: number, height: number, hue: number) => original(width, height, (context) => {
  context.fillStyle = `hsl(${hue} 60% 85%)`;
  context.fillRect(0, 0, width, height);
  context.fillStyle = context.strokeStyle = `hsl(${hue} 60% 15%)`;
  for (let y = 0; y < height; y += 500) {
    for (let x = 0; x < width; x += 800) {
      context.font = "bold 220px sans-serif";
      context.fillText("UP", x + 30, y + 220);
      context.font = "70px sans-serif";
      context.fillText("small text", x + 30, y + 330);
      context.lineWidth = 10;
      context.beginPath();
      context.arc(x + 600, y + 200, 120, 0, Math.PI * 2);
      context.stroke();
      for (let line = 0; line < 8; line++) context.fillRect(x + 30 + line * 40, y + 380, 14, 90);
    }
  }
});

/** Colours that change slowly, so any shift or stretch shows as a difference and any resolution looks the same. */
const smoothOriginal = (width: number, height: number, opacity = 1) => original(width, height, (context) => {
  context.fillRect(0, 0, width, height);
  context.globalCompositeOperation = "lighter";
  // A panorama's thumbnail is only a few pixels high, so its colours change less that way.
  const range = (side: number) => Math.round(255 * Math.min(1, side * 2 / Math.max(width, height)));
  for (const [toX, toY, color] of [[width, 0, `${range(width)} 0 0`], [0, height, `0 0 ${range(height)}`]] as const) {
    const gradient = context.createLinearGradient(0, 0, toX, toY);
    gradient.addColorStop(0, "black");
    gradient.addColorStop(1, `rgb(${color})`);
    context.fillStyle = gradient;
    context.fillRect(0, 0, width, height);
  }
  context.globalCompositeOperation = "destination-in";
  context.fillStyle = `rgb(0 0 0 / ${opacity})`;
  context.fillRect(0, 0, width, height);
});

/** The same way the app makes a thumbnail. */
async function setOriginal(stage: Stage, photoId: string, photo: Original): Promise<void> {
  const shrink = Math.min(1, THUMBNAIL_SIZE / Math.max(photo.width, photo.height));
  await stage.set(photoId, createImageBitmap(photo, {
    resizeWidth: Math.max(1, Math.round(photo.width * shrink)), resizeHeight: Math.max(1, Math.round(photo.height * shrink)),
    resizeQuality: "high",
  }), { width: photo.width, height: photo.height });
}

/** The same way the app must do it: cropping and shrinking in one createImageBitmap call skips pixels in Chromium. */
function copyOf(photo: Original, { x, y, width, height, copyWidth, copyHeight }: SharperCopy): ImageBitmap {
  const canvas = new OffscreenCanvas(copyWidth, copyHeight);
  const context = canvas.getContext("2d")!;
  context.imageSmoothingQuality = "high";
  context.drawImage(photo, x, y, width, height, 0, 0, copyWidth, copyHeight);
  return canvas.transferToImageBitmap();
}

/** Makes every copy the renderer asks for, until it has them all. Returns how many. */
async function sharpen(stage: Stage, originalOf: (photoId: string) => Original): Promise<number> {
  let made = 0;
  for (let round = 0; ; round++) {
    const missing = stage.renderer.updateSharperCopies();
    if (missing.length === 0) return made;
    if (round === 5) throw new Error(`still asks for ${missing.length} copies, first ${JSON.stringify(missing[0])}`);
    for (const copy of missing) {
      const bitmap = copyOf(originalOf(copy.photoId), copy);
      await giveCopy(stage.renderer, copy, bitmap);
      bitmap.close();
      made++;
    }
  }
}

function meanDifference(actual: Uint8Array, expected: ArrayLike<number>): number {
  let total = 0;
  for (let i = 0; i < actual.length; i++) total += Math.abs(actual[i]! - expected[i]!);
  return total / actual.length;
}

const WINDOW = { width: 1100, height: 800 };
const roomyCollage = collageOf(4000, 3000, { gap: 12, margin: 24, background: [1, 1, 1, 1] });

/** Opens the fitted view of `originals`, repeated up to `count` photos. */
async function openFitted(originals: readonly Original[], count: number, pixelRatio: number) {
  const stage = openStage(WINDOW.width, WINDOW.height, pixelRatio);
  const originalOf = (photoId: string) => originals[Number(photoId.split("-")[1]) % originals.length]!;
  const photoIds = ids(count);
  for (const id of photoIds) await setOriginal(stage, id, originalOf(id));
  const placements = placePhotos(photoIds.map((id) => ({ id, width: originalOf(id).width, height: originalOf(id).height })), roomyCollage);
  const view = fitView(roomyCollage.canvas, WINDOW, 24);
  stage.renderer.setCollage(roomyCollage, photoIds, placements);
  stage.renderer.setView(view);
  return { stage, originalOf, photoIds, placements, view };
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

  async "photos lose their sides equally, a third of the lost height at the top but at most 8% of the photo, and are never stretched"() {
    // 16 px stripes. A square cell shows 64 px, which is 4 whole stripes: the middle of the wide photo, the tall one from 8 px down, which is its second stripe.
    const stripes = (position: number) => [RED, GREEN, BLUE, YELLOW][Math.floor(position / 16) % 4]!;
    const stage = openStage(200, 100);
    await stage.set("wide", photo(128, 64, (x) => stripes(x)));
    await stage.set("tall", photo(64, 100, (_, y) => stripes(y + 8)));
    stage.renderer.setCollage(collageOf(200, 100), ["wide", "tall"], grid(2, 2, 100, 100));
    const pixels = stage.pixels();
    [BLUE, YELLOW, RED, GREEN].forEach((color, i) => {
      for (const inStripe of [3, 21]) expectPixel(stage, pixels, i * 25 + inStripe, 50, color);
    });
    [GREEN, BLUE, YELLOW, RED].forEach((color, i) => {
      for (const inStripe of [3, 21]) expectPixel(stage, pixels, 150, i * 25 + inStripe, color);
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

  async "removed photos give their memory back, and the others stay as they are"() {
    const stage = openStage(320, 320);
    stage.renderer.setCollage(collageOf(320, 320), ids(600), grid(600, 25, 12.8, 12.8));
    for (const id of ids(256)) await stage.set(id, quadrants(128, 100));
    const before = stage.pixels();
    const { textureBytes } = stage.renderer.stats;
    for (let round = 0; round < 3; round++) {
      for (let i = 256; i < 600; i++) await stage.set(`photo-${i}`, photo(30, 20, () => BLUE));
      if (stage.renderer.stats.textureBytes <= textureBytes) throw new Error("the atlas did not grow");
      for (let i = 256; i < 600; i++) stage.renderer.removeThumbnail(`photo-${i}`);
      expectEqual(stage.renderer.stats.textureBytes, textureBytes, "texture bytes");
      expectSame(stage.pixels(), before);
    }
    for (const id of ids(256)) stage.renderer.removeThumbnail(id);
    expectEqual(stage.renderer.stats.textureBytes, 0, "texture bytes without photos");
    await stage.set("photo-0", photo(20, 20, () => GREEN));
    expectPixel(stage, stage.pixels(), 6, 6, GREEN);
  },

  async "without memory for more, photos are refused until others are removed or the graphics start anew"() {
    const stage = openStage(320, 320);
    // Room for 24 layers of 64 thumbnails. A fake, because no real graphics can be filled up here.
    const { gl } = stage;
    const layersOf = new Map<WebGLTexture, number>();
    let room = 24, isOut = false, tries = 0;
    const [storage, remove, error] = [gl.texStorage3D.bind(gl), gl.deleteTexture.bind(gl), gl.getError.bind(gl)];
    gl.texStorage3D = (target, levels, format, width, height, layers) => {
      tries++;
      if (layers > room) return void (isOut = true);
      room -= layers;
      layersOf.set(gl.getParameter(gl.TEXTURE_BINDING_2D_ARRAY) as WebGLTexture, layers);
      storage(target, levels, format, width, height, layers);
    };
    gl.deleteTexture = (texture) => {
      room += layersOf.get(texture!) ?? 0;
      remove(texture);
    };
    gl.getError = () => {
      if (!isOut) return error();
      isOut = false;
      return gl.OUT_OF_MEMORY;
    };
    stage.renderer.setCollage(collageOf(320, 320), ids(1700), grid(1700, 42, 7.6, 7.6));
    const fill = async () => {
      const taken = [];
      for (const id of ids(1700)) taken.push(await stage.set(id, photo(4, 4, () => RED)));
      return taken;
    };
    const taken = await fill();
    expectEqual(taken.indexOf(false), 24 * 64, "photos taken");
    expectEqual(taken.lastIndexOf(true), 24 * 64 - 1, "last photo taken");
    expectEqual(stage.renderer.stats.thumbnailCount, 24 * 64, "thumbnail count");
    if (tries > 10) throw new Error(`it asked for memory ${tries} times`);
    expectPixel(stage, stage.pixels(), 4, 4, RED);
    expectPixel(stage, stage.pixels(), Math.floor(19.5 * 7.6), Math.floor(39.5 * 7.6), [36, 36, 38, 255], 2);
    expectEqual(await stage.set("photo-0", photo(4, 4, () => GREEN)), true, "replacing one that is there");
    for (const id of ids(256)) stage.renderer.removeThumbnail(id);
    expectEqual(await stage.set("photo-1699", photo(4, 4, () => BLUE)), true, "one more after others were removed");
    expectPixel(stage, stage.pixels(), Math.floor(19.5 * 7.6), Math.floor(40.5 * 7.6), BLUE);
    room = 100;
    await loseAndRestore(stage);
    expectEqual(stage.renderer.stats.thumbnailCount, 1700, "thumbnails after a new start with more memory");
  },

  async "a replacement with another shape gets its own crop"() {
    const stage = openStage(100, 100);
    stage.renderer.setCollage(collageOf(100, 100), ["a"], grid(1, 1, 100, 100));
    await stage.set("a", quadrants(128, 32));
    expectPixel(stage, stage.pixels(), 20, 20, RED);
    await stage.set("a", quadrants(32, 48));
    const pixels = stage.pixels();
    expectPixel(stage, pixels, 20, 20, RED);
    expectPixel(stage, pixels, 80, 20, GREEN);
    expectPixel(stage, pixels, 20, 80, BLUE);
    expectPixel(stage, pixels, 80, 80, YELLOW);
  },

  async "few photos are as sharp as drawn straight from the originals"() {
    const originals = [detailedOriginal(4032, 3024, 20), detailedOriginal(9000, 1500, 200), detailedOriginal(3024, 4032, 120)];
    for (const count of [1, 2, 12, 40]) {
      for (const pixelRatio of [1, 2]) {
        const { stage, originalOf, photoIds, placements, view } = await openFitted(originals, count, pixelRatio);
        const reference = new OffscreenCanvas(stage.element.width, stage.element.height).getContext("2d", { willReadFrequently: true })!;
        reference.imageSmoothingQuality = "high";
        const scale = view.scale * pixelRatio;
        // The panorama and one ordinary photo, or the only photo.
        const compared = photoIds.slice(0, 2).map((id, i) => {
          const [x, y, width, height] = placements.subarray(i * 4, i * 4 + 4) as unknown as [number, number, number, number];
          const photo = originalOf(id);
          const shown = Math.min(photo.width / width, photo.height / height);
          reference.drawImage(photo, (photo.width - width * shown) / 2, (photo.height - height * shown) / 3, width * shown, height * shown,
            view.offsetX * pixelRatio + x * scale, view.offsetY * pixelRatio + y * scale, width * scale, height * scale);
          return [view.offsetX * pixelRatio + x * scale, view.offsetY * pixelRatio + y * scale, width * scale, height * scale]
            .map((length, side) => Math.round(length) + (side < 2 ? 3 : -6)) as [number, number, number, number];
        });
        const differences = () => {
          stage.renderer.draw();
          return compared.map(([x, y, width, height]) => {
            const drawn = new Uint8Array(width * height * 4);
            const bottomFirst = new Uint8Array(drawn.length);
            stage.gl.readPixels(x, stage.element.height - y - height, width, height, stage.gl.RGBA, stage.gl.UNSIGNED_BYTE, bottomFirst);
            for (let row = 0; row < height; row++) drawn.set(bottomFirst.subarray(row * width * 4, (row + 1) * width * 4), (height - 1 - row) * width * 4);
            return meanDifference(drawn, reference.getImageData(x, y, width, height).data);
          });
        };
        const before = differences();
        await sharpen(stage, originalOf);
        const after = differences();
        sharpness.push(`${count} photos, pixel ratio ${pixelRatio}: ${before.map((value, i) => `${value.toFixed(1)} -> ${after[i]!.toFixed(1)}`).join(", ")}, ${stage.renderer.stats.sharperCopyCount} copies`);
        after.forEach((value, i) => {
          if (value > Math.max(3, before[i]! / 2)) throw new Error(`photo ${i} of ${count} at pixel ratio ${pixelRatio} differs by ${value.toFixed(1)}, ${before[i]!.toFixed(1)} from its thumbnail`);
        });
      }
    }
  },

  async "a sharper copy does not move, recolour or flash anything"() {
    for (const opacity of [1, 0.5]) {
      const originals = [smoothOriginal(4032, 3024, opacity), smoothOriginal(9001, 700, opacity), smoothOriginal(701, 4000, opacity)];
      for (const count of [1, 2, 12, 40]) {
        const { stage, originalOf, photoIds, view } = await openFitted(originals, count, 1.25);
        const expectClose = (before: Uint8Array, after: Uint8Array, what: string) => {
          const worst = after.reduce((most, value, i) => Math.max(most, Math.abs(value - before[i]!)), 0);
          if (worst > 6) throw new Error(`${what} changed pixel ${((at) => [at % stage.element.width, Math.floor(at / stage.element.width)])(Math.floor(after.findIndex((value, i) => Math.abs(value - before[i]!) === worst) / 4))} of ${count} photos by up to ${worst} at opacity ${opacity}`);
        };
        const before = stage.pixels();
        for (const copy of stage.renderer.updateSharperCopies()) {
          const bitmap = copyOf(originalOf(copy.photoId), copy);
          await giveCopy(stage.renderer, copy, bitmap);
          if (count < 12) expectClose(before, stage.pixels(), "one copy");
        }
        expectClose(before, stage.pixels(), "all copies");
        // Cells of another shape show more than the copies hold, before new copies arrive.
        const otherShape = { ...roomyCollage, canvas: { width: 5000, height: 1800 } };
        const photos = photoIds.map((id) => ({ id, width: originalOf(id).width, height: originalOf(id).height }));
        stage.renderer.setCollage(otherShape, photoIds, placePhotos(photos, otherShape));
        stage.renderer.setView({ ...view, scale: view.scale * 0.8 });
        const reshaped = stage.pixels();
        await sharpen(stage, originalOf);
        expectClose(reshaped, stage.pixels(), "a new cell shape");
      }
    }
  },

  async "sharper copies stay with their photo and within the budget while zooming, panning and rearranging"() {
    const colors = ids(60).map((_, i): Color => [i % 4 * 80, Math.floor(i / 4) % 4 * 80, 60 + Math.floor(i / 16) * 50, 255]);
    const originals = colors.map(([red, green, blue], i) => original(i % 3 ? 2400 : 3600, i % 3 ? 1800 : 600, (context) => {
      context.fillStyle = `rgb(${red} ${green} ${blue})`;
      context.fillRect(0, 0, 3600, 1800);
    }));
    const { stage, originalOf, photoIds, view } = await openFitted(originals, 60, 2);
    const thumbnailBytes = stage.renderer.stats.textureBytes;
    let copiesMade = 0;
    let mostCopies = 0;
    for (const [zoom, panX, panY, columns] of [
      [1, 0, 0, 8], [3, 0.4, 0.3, 8], [9, 0.8, 0.1, 8], [4, 0.7, 0.2, 8], [1.6, 0.2, 0.2, 8], [1, 0, 0, 8], [1, 0, 0, 4],
      [2.5, 0.5, 0.5, 4], [6, 0.1, 0.9, 4], [1, 0, 0, 12], [2, 0.9, 0.9, 12], [20, 0.5, 0.5, 12], [1, 0, 0, 12],
    ] as const) {
      const collage: Collage = { ...roomyCollage, layout: { kind: "grid", columns } };
      const placements = placePhotos(photoIds.map((id) => ({ id, width: 1, height: 1 })), collage);
      stage.renderer.setCollage(collage, photoIds, placements);
      const scale = view.scale * zoom;
      const now = {
        scale, offsetX: view.offsetX - panX * (4000 * scale - 4000 * view.scale), offsetY: view.offsetY - panY * (3000 * scale - 3000 * view.scale),
      };
      stage.renderer.setView(now);
      const checkColors = () => {
        const pixels = stage.pixels();
        for (let i = 0; i < 60; i++) {
          const [x, y, width, height] = placements.subarray(i * 4, i * 4 + 4) as unknown as [number, number, number, number];
          for (const [u, v] of [[0.03, 0.03], [0.5, 0.5], [0.97, 0.97], [0.97, 0.5]] as const) {
            const pixelX = Math.floor((now.offsetX + (x + width * u) * scale) * 2);
            const pixelY = Math.floor((now.offsetY + (y + height * v) * scale) * 2);
            if (pixelX < 0 || pixelY < 0 || pixelX >= stage.element.width || pixelY >= stage.element.height) continue;
            expectPixel(stage, pixels, pixelX, pixelY, colors[i]!, 2);
          }
        }
      };
      stage.renderer.updateSharperCopies();
      checkColors(); // what was kept, moved or shrunk
      copiesMade += await sharpen(stage, originalOf);
      checkColors();
      mostCopies = Math.max(mostCopies, stage.renderer.stats.sharperCopyCount);
      const extraBytes = stage.renderer.stats.textureBytes - thumbnailBytes;
      if (extraBytes > 90e6) throw new Error(`sharper copies take ${extraBytes} bytes`);
    }
    if (copiesMade < 60 || mostCopies < 20) throw new Error(`only ${copiesMade} copies made, ${mostCopies} at once`);
    stage.renderer.setView({ ...view, scale: view.scale / 16 });
    expectEqual(stage.renderer.updateSharperCopies().length, 0, "copies asked for when zoomed far out");
    expectEqual(stage.renderer.stats.sharperCopyCount, 0, "copies kept when zoomed far out");
    expectEqual(stage.renderer.stats.textureBytes, thumbnailBytes, "texture bytes when zoomed far out");
    stage.renderer.draw();
    stage.renderer.setView(view); // nothing may point at the copies that are gone
    const placements = placePhotos(photoIds.map((id) => ({ id, width: 1, height: 1 })), { ...roomyCollage, layout: { kind: "grid", columns: 12 } });
    expectPixel(stage, stage.pixels(), Math.floor((view.offsetX + (placements[0]! + placements[2]! / 2) * view.scale) * 2),
      Math.floor((view.offsetY + (placements[1]! + placements[3]! / 2) * view.scale) * 2), colors[0]!, 2);
  },

  async "zooming back out makes room by shrinking a large copy, without changing the picture"() {
    const { stage, originalOf, view } = await openFitted([smoothOriginal(4032, 3024)], 12, 2);
    stage.renderer.setView({ scale: view.scale * 8, offsetX: 0, offsetY: 0 });
    await sharpen(stage, originalOf);
    expectEqual(stage.renderer.stats.sharperCopyCount, 1, "copies when zoomed in");
    stage.renderer.setView(view);
    const before = stage.pixels();
    const calls = countCalls(stage.gl, ["blitFramebuffer", "texSubImage2D"]);
    stage.renderer.updateSharperCopies();
    if (!calls.blitFramebuffer) throw new Error("the large copy was not shrunk");
    expectEqual(stage.renderer.stats.sharperCopyCount, 1, "copies after zooming out");
    const after = stage.pixels();
    const worst = after.reduce((most, value, i) => Math.max(most, Math.abs(value - before[i]!)), 0);
    if (worst > 6) throw new Error(`the picture changed by up to ${worst}`);
  },

  async "sharper copies upload nothing while panning, and late ones are ignored"() {
    const { stage, originalOf, view } = await openFitted([smoothOriginal(1600, 1200)], 6, 1);
    await sharpen(stage, originalOf);
    stage.renderer.draw();
    const calls = countCalls(stage.gl, ["bufferData", "texSubImage2D", "texSubImage3D", "texStorage2D", "blitFramebuffer", "drawArraysInstanced"]);
    for (let i = 1; i <= 20; i++) {
      stage.renderer.setView({ scale: view.scale * (1 + i / 10), offsetX: view.offsetX - i * 9, offsetY: view.offsetY - i * 5 });
      stage.renderer.draw();
    }
    expectEqual(calls.drawArraysInstanced, 20, "draw calls");
    const [missing] = stage.renderer.updateSharperCopies();
    if (!missing) throw new Error("zooming in to 3x should need sharper copies");
    const bitmap = copyOf(originalOf(missing.photoId), missing);
    stage.renderer.removeThumbnail(missing.photoId);
    await giveCopy(stage.renderer, missing, bitmap); // removed
    stage.renderer.setView({ ...view, scale: view.scale / 10 });
    stage.renderer.updateSharperCopies();
    await giveCopy(stage.renderer, { ...missing, photoId: "photo-1" }, bitmap); // no longer needed
    stage.renderer.dispose();
    await giveCopy(stage.renderer, { ...missing, photoId: "photo-1" }, bitmap);
    expectEqual(stage.renderer.updateSharperCopies().length, 0, "copies asked for after dispose");
    expectEqual(stage.renderer.stats.sharperCopyCount, 0, "sharper copies");
    for (const name of ["texSubImage2D", "texSubImage3D", "texStorage2D", "blitFramebuffer"]) expectEqual(calls[name], 0, name);
  },

  async "only the latest request for a photo is accepted"() {
    const { stage, view } = await openFitted([smoothOriginal(3200, 2400)], 1, 1);
    const { renderer } = stage;
    const [red, blue] = [RED, BLUE].map((color) => original(3200, 2400, (context) => {
      context.fillStyle = `rgb(${color[0]} 0 ${color[2]})`;
      context.fillRect(0, 0, 3200, 2400);
    })) as [Original, Original];
    const next = () => renderer.updateSharperCopies()[0]!;
    // The photo is replaced, or removed and added again, while its copy is being made.
    await setOriginal(stage, "photo-0", red);
    const redCopy = next();
    const deliverRed = async () => {
      await giveCopy(renderer, redCopy, copyOf(red, redCopy));
      expectEqual(renderer.stats.sharperCopyCount, 0, "copies of the earlier photo");
    };
    await setOriginal(stage, "photo-0", blue);
    await deliverRed();
    next();
    await deliverRed();
    renderer.removeThumbnail("photo-0");
    await setOriginal(stage, "photo-0", blue);
    await deliverRed();
    expectPixel(stage, stage.pixels(), 550, 400, BLUE);
    // The same request keeps its number, so it is not made twice.
    const small = next();
    renderer.setView({ ...view, offsetX: view.offsetX + 5 });
    expectEqual(next().request, small.request, "request after a small pan");
    // A larger copy overtakes a smaller one.
    renderer.setView({ ...view, scale: view.scale * 2.5 });
    const large = next();
    if (large.copyWidth <= small.copyWidth) throw new Error("zooming in should need a larger copy");
    const calls = countCalls(stage.gl, ["texStorage2D"]); // For the parts of a large one.
    for (const copy of [small, large, small, large]) await giveCopy(renderer, copy, copyOf(blue, copy));
    expectEqual(calls.texStorage2D, 1, "uploads, only the large one once");
    expectEqual(renderer.updateSharperCopies().length, 0, "copies asked for after the large one");
  },

  async "a large copy comes in parts, and the photo looks as before until all are in"() {
    for (const isSeeThrough of [false, true]) {
      const photo = detailedOriginal(4032, 3024, 40);
      if (isSeeThrough) photo.getContext("2d")!.clearRect(1000, 1000, 200, 100);
      const { stage, originalOf } = await openFitted([photo], 1, 1);
      const { renderer } = stage;
      await sharpen(stage, originalOf);
      renderer.setView({ scale: 1, offsetX: -900, offsetY: -700 });
      const [copy] = renderer.updateSharperCopies();
      if (!copy || copy.copyWidth <= 2048) throw new Error(`a copy ${copy?.copyWidth} pixels wide, not a large one`);
      const bitmap = copyOf(originalOf(copy.photoId), copy);
      const [before, { textureBytes }] = [stage.pixels(), renderer.stats];
      const uploaded: number[] = [];
      const { texSubImage2D } = stage.gl;
      stage.gl.texSubImage2D = (...args: unknown[]) => {
        const { width, height } = args.length === 9 ? { width: Number(args[4]), height: Number(args[5]) } : (args.at(-1) as ImageData);
        uploaded.push(width * height);
        (texSubImage2D as (...args: unknown[]) => void).apply(stage.gl, args);
      };
      for (let calls = 1; renderer.setSharperCopy(copy, bitmap); calls++) {
        if (calls % 4 === 1) expectSame(stage.pixels(), before);
        if (calls === 2) renderer.updateSharperCopies(); // The same goes on after the view moved a little.
        await new Promise(requestAnimationFrame);
      }
      if (Math.max(...uploaded) > 2 ** 20) throw new Error(`a part has ${Math.max(...uploaded)} pixels`);
      expectEqual(uploaded.reduce((sum, pixels) => sum + pixels, 0), copy.copyWidth * copy.copyHeight, "pixels uploaded");
      expectEqual(renderer.stats.textureBytes, textureBytes, "texture bytes once all are in");
      expectEqual(renderer.updateSharperCopies().length, 0, "copies asked for after it");
      const { width, height } = stage.element;
      const expected = new OffscreenCanvas(width, height).getContext("2d")!;
      expected.fillStyle = "white";
      expected.fillRect(0, 0, width, height);
      expected.imageSmoothingQuality = "high";
      // Between margins of 24, as wide as all of the photo.
      const scale = (4000 - 48) / photo.width;
      expected.drawImage(photo, 24 - 900, 24 - 700 - (photo.height * scale - (3000 - 48)) / 3, photo.width * scale, photo.height * scale);
      const wanted = expected.getImageData(0, 0, width, height).data;
      const [was, is] = [meanDifference(before, wanted), meanDifference(stage.pixels(), wanted)];
      sharpness.push(`large copy ${copy.copyWidth} x ${copy.copyHeight} : ${was.toFixed(2)} -> ${is.toFixed(2)}`);
      if (is > was / 4) throw new Error(`the copy differs by ${is.toFixed(2)}, and before it was ${was.toFixed(2)}`);
    }
  },

  async "the parts of a large copy that isn't needed any more are let go"() {
    const { stage, originalOf, view } = await openFitted([smoothOriginal(4032, 3024)], 1, 1);
    const { renderer } = stage;
    const begin = () => {
      renderer.setView({ scale: 1, offsetX: 0, offsetY: 0 });
      const { textureBytes } = renderer.stats;
      const copy = renderer.updateSharperCopies()[0]!;
      const bitmap = copyOf(originalOf(copy.photoId), copy);
      const expected = Math.max(textureBytes, renderer.stats.textureBytes);
      expectEqual(renderer.setSharperCopy(copy, bitmap), true, "whether there is more");
      return { copy, bitmap, expected };
    };
    const first = begin();
    renderer.setView(view);
    await sharpen(stage, originalOf);
    expectEqual(renderer.stats.textureBytes, first.expected, "texture bytes after zooming out");
    const second = begin();
    await setOriginal(stage, "photo-0", originalOf("photo-0"));
    expectEqual(renderer.setSharperCopy(second.copy, second.bitmap), false, "whether there is more of a photo that is replaced");
    expectEqual(renderer.stats.textureBytes, second.expected, "texture bytes after replacing the photo");
  },

  async "a late copy that is too large now is ignored, and removing a photo removes its copy"() {
    const { stage, originalOf, view } = await openFitted([smoothOriginal(4032, 3024)], 12, 2);
    stage.renderer.setView({ scale: view.scale * 6, offsetX: 0, offsetY: 0 });
    const tooLarge = stage.renderer.updateSharperCopies()[0]!;
    stage.renderer.setView(view);
    await sharpen(stage, originalOf);
    expectEqual(stage.renderer.stats.sharperCopyCount, 12, "copies at the fitted view");
    await giveCopy(stage.renderer, tooLarge, copyOf(originalOf(tooLarge.photoId), tooLarge));
    expectEqual(stage.renderer.stats.sharperCopyCount, 12, "copies after a late large one");
    expectEqual(stage.renderer.updateSharperCopies().length, 0, "copies asked for after a late large one");
    stage.renderer.removeThumbnail("photo-3");
    expectEqual(stage.renderer.stats.sharperCopyCount, 11, "copies after removing a photo");
  },

  async "panning away and back is sharp at once"() {
    const { stage, originalOf, view } = await openFitted([detailedOriginal(1600, 1200, 60)], 12, 1);
    const at = (offsetX: number) => stage.renderer.setView({ scale: view.scale * 3, offsetX, offsetY: 0 });
    const say = (what: string, a: Uint8Array, b: Uint8Array) => { let [n, most] = [0, 0]; a.forEach((v, i) => { const d = Math.abs(v - b[i]!); if (d) n++; most = Math.max(most, d); }); sharpness.push(`large copy ${what}: ${n} values differ, by up to ${most}`); };
    for (let round = 0; round < 4; round++) {
    at(0);
    const sizes = stage.renderer.updateSharperCopies().map((c) => c.copyWidth + "x" + c.copyHeight).join(" ");
    await sharpen(stage, originalOf);
    const before = stage.pixels();
    at(1); stage.pixels(); at(0);
    say(`round ${round} ${sizes} moved by 1 and back`, stage.pixels(), before);
    at(-1500); stage.pixels(); at(0);
    say("panned without new copies", stage.pixels(), before);
    at(-1500);
    await sharpen(stage, originalOf);
    at(0); stage.renderer.updateSharperCopies();
    say("panned with new copies", stage.pixels(), before);
    }
  },

  async "a photo that shows more than its copy holds has no visible line inside"() {
    // The copy is white and the thumbnail black, so the way one turns into the other can be measured.
    const stage = openStage(600, 600);
    const [black, white] = ["black", "white"].map((color) => original(2400, 600, (context) => {
      context.fillStyle = color;
      context.fillRect(0, 0, 2400, 600);
    })) as [Original, Original];
    await setOriginal(stage, "a", black);
    const collage = collageOf(600, 600);
    stage.renderer.setCollage(collage, ["a"], Float32Array.of(0, 0, 300, 600));
    await sharpen(stage, () => white);
    stage.renderer.setCollage(collage, ["a"], Float32Array.of(0, 0, 600, 600));
    const row = stage.pixels().filter((_, i) => i % 4 === 0).slice(300 * 600, 301 * 600);
    expectEqual(row[300], 255, "middle");
    expectEqual(row[2], 0, "side");
    const steepest = row.reduce((most, value, x) => Math.max(most, Math.abs(value - (row[x - 1] ?? value))), 0);
    if (steepest > 6) throw new Error(`a step of ${steepest} from one pixel to the next`);
  },

  async "a renderer created while the context is lost asks for copies later"() {
    const element = document.createElement("canvas");
    const extension = element.getContext("webgl2")!.getExtension("WEBGL_lose_context")!;
    const lost = new Promise((resolve) => element.addEventListener("webglcontextlost", (event) => {
      event.preventDefault();
      resolve(undefined);
    }, { once: true }));
    extension.loseContext();
    await lost;
    const stage = openStage(400, 400, 1, element);
    const large = smoothOriginal(1600, 1600);
    await setOriginal(stage, "a", large);
    stage.renderer.setCollage(collageOf(400, 400), ["a"], grid(1, 1, 400, 400));
    expectEqual(stage.renderer.updateSharperCopies().length, 0, "copies asked for while lost");
    await new Promise((resolve) => setTimeout(resolve));
    extension.restoreContext();
    await stage.restored;
    expectEqual(await sharpen(stage, () => large), 1, "copies made");
  },

  async "sharper copies are asked for again after a lost context"() {
    const { stage, originalOf } = await openFitted([detailedOriginal(1600, 1200, 60)], 2, 1);
    await sharpen(stage, originalOf);
    const before = stage.pixels();
    await loseAndRestore(stage, async () => {
      expectEqual(stage.renderer.updateSharperCopies().length, 0, "copies asked for while lost");
    });
    expectEqual(await sharpen(stage, originalOf), 2, "copies made again");
    expectSame(stage.pixels(), before);
  },

  async "a replaced photo does not keep the old sharper copy"() {
    const { stage, originalOf } = await openFitted([smoothOriginal(1600, 1200)], 1, 1);
    await sharpen(stage, originalOf);
    stage.renderer.draw();
    await stage.set("photo-0", photo(128, 96, () => GREEN), { width: 1600, height: 1200 });
    expectPixel(stage, stage.pixels(), 550, 400, GREEN);
  },

  async "turned tiles show the right part of the right photo everywhere, and later tiles cover earlier ones"() {
    // Red grows along the photo and blue down it, so every point of every photo has its own colour.
    const originals = [smoothOriginal(1600, 1200), smoothOriginal(1200, 1600), smoothOriginal(1500, 1500)];
    for (const [pixelRatio, gap] of [[1, 0], [2, 3]] as const) {
      const stage = openStage(400, 300, pixelRatio);
      const photoIds = ids(6);
      const originalOf = (photoId: string) => originals[Number(photoId.split("-")[1]) % 3]!;
      for (const id of photoIds) await setOriginal(stage, id, originalOf(id));
      // Overlapping, hanging over every side of the canvas, one nearly straight and two quarter turns.
      const placements = Float32Array.of(
        20, 20, 150, 90, 100, 60, 90, 140, -40, 150, 120, 80, 250, -30, 100, 110, 200, 120, 160, 70, 290, 200, 130, 90);
      const angles = Float32Array.of(30, -75, 160, 90, 0.2, -90);
      stage.renderer.setCollage(collageOf(360, 260, { gap }), photoIds, placements, angles);
      const view = { scale: 1.07, offsetX: 7.3, offsetY: 11.6 };
      stage.renderer.setView(view);
      const compare = () => {
        const pixels = stage.pixels();
        let compared = 0;
        for (let pixelY = 0; pixelY < stage.element.height; pixelY++) {
          for (let pixelX = 0; pixelX < stage.element.width; pixelX++) {
            const x = ((pixelX + 0.5) / pixelRatio - view.offsetX) / view.scale;
            const y = ((pixelY + 0.5) / pixelRatio - view.offsetY) / view.scale;
            if (Math.min(Math.abs(x), Math.abs(y), Math.abs(x - 360), Math.abs(y - 260)) < 1) continue;
            let color: Color | undefined = x < 0 || y < 0 || x > 360 || y > 260 ? CLEAR : [0, 0, 0, 255];
            for (let i = 0; i < 6 && color[3] > 0; i++) {
              const [left, top, width, height] = placements.subarray(i * 4, i * 4 + 4) as unknown as [number, number, number, number];
              const angle = angles[i]! * Math.PI / 180;
              const fromCenterX = x - left - width / 2, fromCenterY = y - top - height / 2;
              const across = fromCenterX * Math.cos(angle) + fromCenterY * Math.sin(angle);
              const down = fromCenterY * Math.cos(angle) - fromCenterX * Math.sin(angle);
              const outside = Math.max(Math.abs(across) - width / 2, Math.abs(down) - height / 2);
              if (Math.abs(outside) < 1) {
                color = undefined; // on a smoothed edge, unless a later tile covers it
                break;
              }
              if (outside > 0) continue;
              const { width: photoWidth, height: photoHeight } = originalOf(photoIds[i]!);
              const scale = Math.max(width / photoWidth, height / photoHeight);
              const centerInPhoto = Math.min((photoHeight - height / scale) / 3, photoHeight * 0.08) + height / 2 / scale; // the tile's center in the photo
              // Each colour reaches 255 across the whole photo.
              color = [255 * (0.5 + across / scale / photoWidth), 0, 255 * (centerInPhoto + down / scale) / photoHeight, 255];
            }
            if (!color) continue;
            expectPixel(stage, pixels, pixelX, pixelY, color, 4);
            compared++;
          }
        }
        if (compared < stage.element.width * stage.element.height * 0.85) throw new Error(`only ${compared} pixels compared`);
      };
      compare();
      if (await sharpen(stage, originalOf) < (pixelRatio === 2 ? 6 : 1)) throw new Error("turned tiles need sharper copies too");
      compare();
    }
  },

  async "a zoomed and moved photo shows the chosen part and fills its frame, also turned, moved past its sharper copy or at the limits"() {
    // Red grows along the photo and blue down it. Green never shows, so an empty edge would.
    const originals = [smoothOriginal(1600, 1200), smoothOriginal(1200, 1600), smoothOriginal(3000, 500), smoothOriginal(500, 3000)];
    const originalOf = (photoId: string) => originals[Number(photoId.split("-")[1]) % 4]!;
    const crops: (PhotoCrop | undefined)[] = [
      { zoom: 2 }, { zoom: 3, x: 0.3, y: 0.7 }, { zoom: 1, x: 0.1 }, { zoom: 1, y: 0.9 },
      { zoom: 8, x: 0, y: 1 }, { zoom: 1000, x: 0.62, y: 0.5 }, { zoom: 1.4, x: 9, y: -9 }, undefined,
      { zoom: 5, x: 0.5, y: 0.2 }, { zoom: NaN, x: NaN }, { zoom: 0.1, x: 0.8, y: 0.2 }, { zoom: 2.2, x: 1, y: 0.4 },
    ];
    const placements = grid(12, 4, 90, 80, 30).map((value, i) => i % 4 === 3 && i % 8 === 3 ? 60 : i % 4 < 2 ? value + 15 : value);
    const turns = Float32Array.from(crops, (_, i) => [0, 25, 90, -140][(i + (i >> 2)) % 4]!);
    for (const [pixelRatio, angles] of [[1, undefined], [2, undefined], [2, turns]] as const) {
      const stage = openStage(500, 350, pixelRatio);
      const photoIds = ids(12);
      for (const id of photoIds) await setOriginal(stage, id, originalOf(id));
      const show = (shown: typeof crops) =>
        stage.renderer.setCollage(collageOf(500, 350, { gap: 1, background: [0, 1, 0, 1] }), photoIds, placements, angles, shown);
      stage.renderer.setView({ scale: 1, offsetX: 0, offsetY: 0 });
      const compare = (shown: typeof crops) => {
        show(shown);
        const pixels = stage.pixels();
        for (let i = 0; i < 12; i++) {
          const [left, top, width, height] = placements.subarray(i * 4, i * 4 + 4) as unknown as [number, number, number, number];
          const { width: photoWidth, height: photoHeight } = originalOf(photoIds[i]!);
          const crop = shown[i];
          const zoom = Math.min(8, Math.max(1, crop?.zoom || 1));
          const scale = Math.max(width / photoWidth, height / photoHeight) * zoom;
          const centerOf = (whole: number, part: number, loss: number, point: number | undefined) =>
            point === undefined || Number.isNaN(point) ? (whole - part) * loss + part / 2 : Math.min(whole - part / 2, Math.max(part / 2, point * whole));
          const topLoss = Math.min(1 / 3, (0.08 * photoHeight) / Math.max(1e-9, photoHeight - (height / scale) * zoom));
          const centerX = centerOf(photoWidth, width / scale, 1 / 2, crop?.x), centerY = centerOf(photoHeight, height / scale, topLoss, crop?.y);
          const angle = (angles?.[i] ?? 0) * Math.PI / 180;
          const range = (side: number) => 255 * Math.min(1, side * 2 / Math.max(photoWidth, photoHeight));
          for (let y = -height / 2 + 1.25; y < height / 2 - 1; y += 3.5) {
            for (let x = -width / 2 + 1.25; x < width / 2 - 1; x += 3.5) {
              const pixelX = Math.floor((left + width / 2 + x * Math.cos(angle) - y * Math.sin(angle)) * pixelRatio);
              const pixelY = Math.floor((top + height / 2 + x * Math.sin(angle) + y * Math.cos(angle)) * pixelRatio);
              const color: Color = [
                range(photoWidth) * (centerX + x / scale) / photoWidth, 0, range(photoHeight) * (centerY + y / scale) / photoHeight, 255];
              try {
                expectPixel(stage, pixels, pixelX, pixelY, color, 5);
              } catch (error) {
                throw new Error(`photo ${i}, ${JSON.stringify(crop)}, turned ${angles?.[i]}, ratio ${pixelRatio}: ${error}`);
              }
            }
          }
        }
      };
      compare(crops);
      if (await sharpen(stage, originalOf) < 8) throw new Error("zoomed photos need sharper copies");
      compare(crops);
      // Dragged with the old copies still there: some show partly, some not at all.
      const calls = countCalls(stage.gl, ["texSubImage2D", "texSubImage3D"]);
      for (const by of [0.03, -0.05, 0.12, -0.4, 0.5]) {
        compare(crops.map((crop) => crop && { ...crop, x: (crop.x || 0.5) + by, y: (crop.y || 0.5) - by * 0.7 }));
      }
      expectEqual(calls.texSubImage2D! + calls.texSubImage3D!, 0, "uploads while dragging");
    }
  },

  async "a zoomed photo is sharp once its copy arrives, and a small drag keeps it sharp"() {
    const large = detailedOriginal(4000, 3000, 210);
    const stage = openStage(600, 400, 2);
    await setOriginal(stage, "a", large);
    stage.renderer.setView({ scale: 1, offsetX: 0, offsetY: 0 });
    const differenceAt = (x: number) => {
      const [zoom, y] = [4, 0.45];
      stage.renderer.setCollage(collageOf(600, 400), ["a"], Float32Array.of(0, 0, 600, 400), undefined, [{ zoom, x, y }]);
      const reference = new OffscreenCanvas(1200, 800).getContext("2d")!;
      reference.imageSmoothingQuality = "high";
      reference.drawImage(large, x * 4000 - 500, y * 3000 - 1000 / 3, 1000, 2000 / 3, 0, 0, 1200, 800);
      return meanDifference(stage.pixels(), reference.getImageData(0, 0, 1200, 800).data);
    };
    const blurry = differenceAt(0.4);
    expectEqual(await sharpen(stage, () => large), 1, "copies made");
    const sharp = differenceAt(0.4), moved = differenceAt(0.415), movedFar = differenceAt(0.5);
    sharpness.push(`zoomed 4 times: ${[blurry, sharp, moved, movedFar].map((value) => value.toFixed(2)).join(", then ")}`);
    if (!(sharp < blurry / 4 && moved < blurry / 4)) throw new Error(`thumbnail ${blurry}, copy ${sharp}, after a small drag ${moved}`);
    if (!(movedFar < blurry)) throw new Error(`the copy should still help where it reaches: ${movedFar}`);
    differenceAt(0.402);
    expectEqual(stage.renderer.updateSharperCopies().length, 0, "copies asked for within the spare edge");
    differenceAt(0.5);
    expectEqual(await sharpen(stage, () => large), 1, "copies made after a large drag");
    if (!(differenceAt(0.5) < blurry / 4)) throw new Error("the new copy should show the new part");
  },

  async "what hangs over the canvas shows only while asked for, also at an edge between two pixels"() {
    const stage = openStage(100, 100);
    await stage.set("a", photo(64, 64, () => RED));
    stage.renderer.setView({ scale: 1, offsetX: 20.5, offsetY: 20.5 });
    const show = (showsOutside?: boolean) => {
      const placement = [-15, 10, 80, 20] as const;
      stage.renderer.setCollage(collageOf(50, 50), ["a"], Float32Array.from(placement), undefined, undefined, showsOutside ? { index: 0, placement } : undefined);
      return stage.pixels();
    };
    const clipped = show();
    expectPixel(stage, clipped, 45, 40, RED);
    for (const x of [10, 80]) expectPixel(stage, clipped, x, 40, [0, 0, 0, 0]);
    const whole = show(true);
    for (const x of [10, 20, 45, 70, 80]) expectPixel(stage, whole, x, 40, RED);
    expectPixel(stage, whole, 10, 25, [0, 0, 0, 0]); // The background stays on the canvas.
    expectSame(show(), clipped);
  },

  async "what hangs over the canvas looks and ends as it does on a canvas that holds it all"() {
    const stage = openStage(200, 200);
    await stage.set("a", photo(64, 64, (x, y) => [x * 4, y * 4, 128, 255]));
    const show = (canvasAt: number, canvasSize: number, angle: number, gap: number) => {
      stage.renderer.setView({ scale: 1, offsetX: canvasAt, offsetY: canvasAt });
      const collage = collageOf(canvasSize, canvasSize, { gap, cornerRadius: gap, background: [0, 0, 0, 0] });
      const placement = [50 - canvasAt, 60 - canvasAt, 100, 80] as const;
      stage.renderer.setCollage(collage, ["a"], Float32Array.from(placement), Float32Array.of(angle), undefined, { index: 0, placement });
      return stage.pixels();
    };
    for (const angle of [0, 90, 30]) {
      for (const gap of [0, 8]) {
        const whole = show(0, 200, angle, gap);
        expectPixel(stage, whole, 100, 100, [128, 128, 128, 255], 12);
        expectSame(show(80, 40, angle, gap), whole);
      }
    }
  },

  async "a photo dragged past its sharper copy turns blurry little by little, not a wide strip at once"() {
    const large = detailedOriginal(4000, 3000, 210);
    for (const zoom of [1.5, 4]) {
      const stage = openStage(400, 300);
      await setOriginal(stage, "a", large);
      stage.renderer.setView({ scale: 1, offsetX: 0, offsetY: 0 });
      const show = (dragged: number) => stage.renderer.setCollage(collageOf(400, 300), ["a"], Float32Array.of(0, 0, 400, 300), undefined,
        [{ zoom, x: 0.45 + dragged / (400 * zoom), y: 0.45 }]);
      const reference = new OffscreenCanvas(400, 300).getContext("2d", { willReadFrequently: true })!;
      reference.imageSmoothingQuality = "high";
      /** How far the 80 pixels at the right are from the original. */
      const blurAt = (dragged: number) => {
        show(dragged);
        const width = 4000 / zoom, height = 3000 / zoom;
        reference.drawImage(large, (0.45 + dragged / (400 * zoom)) * 4000 - width / 2, 0.45 * 3000 - height / 2, width, height, 0, 0, 400, 300);
        const expected = reference.getImageData(0, 0, 400, 300).data;
        const pixels = stage.pixels();
        let total = 0;
        for (let i = 0; i < pixels.length; i++) if (i % 1600 >= 1280) total += Math.abs(pixels[i]! - expected[i]!);
        return total / (80 * 300 * 4);
      };
      show(0);
      await sharpen(stage, () => large);
      const blur = Array.from({ length: 60 }, (_, i) => blurAt(i * 2));
      sharpness.push(`dragged at zoom ${zoom}, blur per 12 px: ${blur.filter((_, i) => i % 6 === 0).map((value) => value.toFixed(1)).join(", ")}`);
      const largestStep = Math.max(...blur.slice(1).map((value, i) => value - blur[i]!));
      if (!(blur[59]! > blur[0]! + 5)) throw new Error("the drag should run past the copy");
      if (largestStep > (blur[59]! - blur[0]!) / 5) throw new Error(`zoom ${zoom}: one step adds ${largestStep} of ${blur[59]! - blur[0]!}`);
    }
  },

  async "turned tiles have smooth edges and keep their size, also without a gap"() {
    const stage = openStage(200, 200);
    await stage.set("a", photo(64, 64, () => WHITE));
    for (const [cornerRadius, angle] of [[0, 1], [0, 30], [0, 45], [0, -100], [15, 30], [15, 200], [500, 77]] as const) {
      for (const shift of [0, 0.25, 0.5]) {
        stage.renderer.setCollage(collageOf(200, 200, { cornerRadius }), ["a"], Float32Array.of(50 + shift, 60 + shift, 100, 70), Float32Array.of(angle));
        const pixels = stage.pixels();
        let area = 0, centerX = 0, centerY = 0, partlyCovered = 0;
        for (let i = 0; i < 200 * 200; i++) {
          const covered = pixels[i * 4]! / 255;
          area += covered;
          centerX += covered * (i % 200 + 0.5);
          centerY += covered * (Math.floor(i / 200) + 0.5);
          if (covered > 0.02 && covered < 0.98) partlyCovered++;
        }
        const radius = Math.min(cornerRadius, 35);
        const expected = 100 * 70 - (4 - Math.PI) * radius ** 2;
        const what = `radius ${cornerRadius}, angle ${angle}, shift ${shift}`;
        if (Math.abs(area - expected) > expected * 0.003) throw new Error(`${what}: covers ${area} px, expected ${expected}`);
        if (Math.hypot(centerX / area - 100 - shift, centerY / area - 95 - shift) > 0.03) throw new Error(`${what}: center at ${centerX / area}, ${centerY / area}`);
        if (partlyCovered < 150) throw new Error(`${what}: only ${partlyCovered} smooth edge pixels`);
      }
    }
  },

  async "hexagons and circles have smooth edges and their exact size, also turned or stretched"() {
    const stage = openStage(200, 200);
    await stage.set("a", photo(64, 64, () => WHITE));
    for (const [outline, width, height, partOfBox] of [
      ["hexagon", 100, 115.5, 0.75], ["hexagon", 130, 60, 0.75], ["circle", 110, 110, Math.PI / 4], ["circle", 120, 60, (1 + Math.PI / 4) / 2],
    ] as const) {
      for (const angle of [0, 17, 90]) {
        for (const shift of [0, 0.3]) {
          stage.renderer.setCollage(collageOf(200, 200, { outline, gap: 3 }), ["a"], Float32Array.of(35 + shift, 40 + shift, width, height), Float32Array.of(angle));
          const pixels = stage.pixels();
          let area = 0, partlyCovered = 0;
          for (let i = 0; i < pixels.length; i += 4) {
            const covered = pixels[i]! / 255;
            area += covered;
            if (covered > 0.02 && covered < 0.98) partlyCovered++;
          }
          const expected = width * height * partOfBox;
          const what = `${outline} ${width} x ${height}, angle ${angle}, shift ${shift}`;
          if (Math.abs(area - expected) > expected * 0.004) throw new Error(`${what}: covers ${area} px, expected ${expected}`);
          if (partlyCovered < 100) throw new Error(`${what}: only ${partlyCovered} smooth edge pixels`);
        }
      }
    }
  },

  async "no line shows between hexagons without a gap, at any zoom"() {
    const stage = openStage(240, 240);
    for (const id of ids(23)) await stage.set(id, photo(64, 64, () => WHITE));
    const collage = collageOf(240, 240, { layout: { kind: "honeycomb" } });
    const placements = placePhotos(ids(23).map((id) => ({ id, width: 64, height: 64 })), collage);
    stage.renderer.setCollage(collage, ids(23), placements);
    for (const scale of [0.37, 1, 1.61]) {
      stage.renderer.setView({ scale, offsetX: 0.4, offsetY: 0.7 });
      const pixels = stage.pixels();
      // Between the leftmost and rightmost photo of each middle row there is nothing but photos.
      const [, top, width, height] = placements as unknown as [number, number, number, number];
      const rows = Math.round((240 - top * 2 - height) / (height * 0.75));
      for (let row = 1; row < rows; row++) {
        for (let y = Math.ceil((top + row * height * 0.75) * scale + 1); y < (top + height * (row * 0.75 + 0.25)) * scale; y++) {
          for (let x = Math.ceil(width * 1.6 * scale); x < Math.min(239, (240 - width * 1.6) * scale); x++) expectPixel(stage, pixels, x, y, WHITE, 2);
        }
      }
    }
  },

  async "a tile that only its turn brings on screen gets a sharper copy"() {
    const stage = openStage(300, 300);
    const large = smoothOriginal(1600, 1200);
    await setOriginal(stage, "a", large);
    const copiesAt = (angle: number) => {
      stage.renderer.setCollage(collageOf(1000, 1000), ["a"], Float32Array.of(-50, 350, 400, 60), Float32Array.of(angle));
      return stage.renderer.updateSharperCopies().length;
    };
    expectEqual(copiesAt(0), 0, "copies asked for while it is below the screen");
    expectEqual(copiesAt(80), 1, "copies asked for once it reaches in");
  },

  async "corners turn with their tile"() {
    const stage = openStage(200, 200);
    await stage.set("a", photo(64, 64, () => WHITE));
    // 40 x 120 with round ends, turned to lie flat: the ends are round at the left and right.
    stage.renderer.setCollage(collageOf(200, 200, { cornerRadius: 20 }), ["a"], Float32Array.of(80, 40, 40, 120), Float32Array.of(90));
    const pixels = stage.pixels();
    for (const [x, y] of [[42, 100], [157, 100], [100, 81], [100, 118], [62, 82]] as const) expectPixel(stage, pixels, x, y, WHITE);
    for (const [x, y] of [[42, 84], [157, 116], [100, 78], [100, 122], [37, 100]] as const) expectPixel(stage, pixels, x, y, [0, 0, 0, 255]);
  },

  async "covered tiles and the background never show through at the canvas edge"() {
    const stage = openStage(120, 120);
    await stage.set("red", photo(16, 16, () => RED));
    await stage.set("blue", photo(16, 16, () => BLUE));
    for (const gap of [0, 4]) {
      for (const angle of [0, 30]) {
        for (const opacity of [0, 0.5, 1]) {
          for (const below of [0, 1, 4]) {
            const photoIds = [...Array(below).fill("blue"), "red"];
            const placements = Float32Array.from({ length: photoIds.length * 4 }, (_, i) => i % 4 < 2 ? -50 : 200);
            stage.renderer.setCollage(collageOf(100, 100, { gap, background: [0, 1, 0, opacity] }), photoIds, placements, new Float32Array(photoIds.length).fill(angle));
            stage.renderer.setView({ scale: 1, offsetX: 9.5, offsetY: 9.75 });
            const pixels = stage.pixels();
            for (const [x, y, covered] of [[9, 60, 0.5], [109, 60, 0.5], [60, 9, 0.25], [60, 109, 0.75], [9, 9, 0.125], [109, 109, 0.375], [60, 60, 1], [8, 60, 0], [60, 110, 0]] as const) {
              expectPixel(stage, pixels, x, y, [255 * covered, 0, 0, 255 * covered]);
            }
          }
        }
      }
    }
  },

  async "a turned tile cut off at the canvas edge shows no background there"() {
    const stage = openStage(120, 120);
    await stage.set("a", photo(64, 64, () => RED));
    // A nearly straight side ends 0.4 px inside the canvas. Its first pixel is 25% canvas and shows what is just inside:
    // 60% tile, though the middle of the pixel is outside the tile.
    stage.renderer.setCollage(collageOf(100.25, 100.25, { background: [0, 1, 0, 1] }), ["a"], Float32Array.of(0.4, 20, 60, 60), Float32Array.of(0.5));
    stage.renderer.setView({ scale: 1, offsetX: 9.75, offsetY: 9.75 });
    expectPixel(stage, stage.pixels(), 9, 59, [38, 26, 0, 64], 6);
    for (const angle of [20, 45, 90, -160]) {
      for (const gap of [0, 4]) {
        for (const opacity of [0, 1]) {
          // The canvas covers 25% of its first pixel and 50% of its last. The tile covers all of the canvas but its corners.
          stage.renderer.setCollage(collageOf(100.25, 100.25, { gap, background: [0, 1, 0, opacity] }), ["a"], Float32Array.of(-10, -10, 120, 120), Float32Array.of(angle));
          stage.renderer.setView({ scale: 1, offsetX: 9.75, offsetY: 9.75 });
          const pixels = stage.pixels();
          for (const [at, covered] of [[8, 0], [9, 0.25], [10, 1], [109, 1], [110, 0], [111, 0]] as const) {
            for (const along of [50, 60, 70]) {
              expectPixel(stage, pixels, at, along, [255 * covered, 0, 0, 255 * covered], 4);
              expectPixel(stage, pixels, along, at, [255 * covered, 0, 0, 255 * covered], 4);
            }
          }
        }
      }
    }
  },

  async "tiles that are not turned look exactly the same with angles, and quarter turns show no lines between them"() {
    for (const gap of [0, 5]) {
      const { stage, originalOf, photoIds, view } = await openFitted([detailedOriginal(1600, 1200, 60), detailedOriginal(2400, 500, 200)], 12, 1.25);
      const collage = { ...roomyCollage, gap, cornerRadius: gap * 4 };
      const placements = placePhotos(photoIds.map((id) => ({ id, width: 4, height: 3 })), collage);
      const draw = (angles?: Float32Array) => {
        stage.renderer.setCollage(collage, photoIds, placements, angles);
        stage.renderer.setView(view);
        return stage.pixels();
      };
      for (const isSharp of [false, true]) {
        const withoutAngles = draw();
        for (const angle of [0, 360, -720, NaN]) expectSame(draw(new Float32Array(12).fill(angle)), withoutAngles);
        if (!isSharp) await sharpen(stage, originalOf);
      }
    }
    const stage = openStage(300, 300);
    await stage.set("a", photo(64, 48, () => WHITE));
    const turns = Float32Array.from({ length: 400 }, (_, i) => (i * 7 % 4 - 1) * 90);
    stage.renderer.setCollage(collageOf(1000, 1000), Array(400).fill("a"), grid(400, 20, 50, 50), turns);
    for (const [scale, offset] of [[0.271, 3.3], [0.293, 4.77], [2.13, -500.4]] as const) {
      stage.renderer.setView({ scale, offsetX: offset, offsetY: offset });
      const pixels = stage.pixels();
      const end = Math.min(300, Math.floor(offset + 1000 * scale));
      for (let y = Math.max(0, Math.ceil(offset)); y < end; y++) for (let x = Math.max(0, Math.ceil(offset)); x < end; x++) expectPixel(stage, pixels, x, y, WHITE);
    }
  },

  async "a collage without angles is not turned, also right after one with angles"() {
    const placements = Float32Array.of(20, 30, 90, 40, 80, 60, 50, 80);
    const setUp = async () => {
      const stage = openStage(160, 160);
      await stage.set("a", quadrants(90, 40));
      await stage.set("b", quadrants(50, 80));
      return stage;
    };
    const setCollage = (stage: Stage, angles?: Float32Array) =>
      stage.renderer.setCollage(collageOf(160, 160), ["a", "b"], placements, angles);
    const straight = await setUp();
    setCollage(straight);
    const expected = straight.pixels();
    const stage = await setUp();
    setCollage(stage, Float32Array.of(25, 90));
    if (stage.pixels().every((value, i) => value === expected[i])) throw new Error("the angles should turn the tiles");
    setCollage(stage);
    expectSame(stage.pixels(), expected);
  },

  async "a placeholder is turned like the photo that replaces it"() {
    const stage = openStage(200, 200);
    for (const [cornerRadius, angle] of [[0, 30], [0, 90], [12, -70], [12, 180]] as const) {
      stage.renderer.setCollage(
        collageOf(200, 200, { cornerRadius, background: CLEAR }), ["a"], Float32Array.of(30, 70, 140, 50), Float32Array.of(angle));
      const placeholder = stage.pixels();
      await stage.set("a", photo(28, 10, () => WHITE));
      const thumbnail = stage.pixels();
      for (let i = 0; i < thumbnail.length; i += 4) {
        const covered = thumbnail[i + 3]!;
        expectPixel(stage, placeholder, i / 4 % 200, Math.floor(i / 800), [0.14 * covered, 0.14 * covered, 0.15 * covered, 0.28 * covered], 1.5);
      }
      stage.renderer.removeThumbnail("a");
    }
  },

  async "a quarter turn covers the last pixel of the canvas like a tile that is not turned"() {
    const stage = openStage(140, 140);
    await stage.set("a", photo(64, 64, () => RED));
    for (const [gap, opacity] of [[0, 1], [0, 0], [4, 1]] as const) {
      const collage = collageOf(100, 80, { gap, background: [0, 1, 0, opacity] });
      for (const scale of [1, 1.137]) {
        // The canvas ends inside a pixel at every side, by a different part each time.
        for (let offset = 9.05; offset < 10; offset += 0.1) {
          const pixelsAt = (angle: number) => {
            // Each covers exactly the canvas once it is turned.
            const placement = angle % 180 === 0 ? [0, 0, 100, 80] : [10, -10, 80, 100];
            stage.renderer.setCollage(collage, ["a"], Float32Array.from(placement), Float32Array.of(angle));
            stage.renderer.setView({ scale, offsetX: offset, offsetY: offset + 0.35 });
            return stage.pixels();
          };
          const straight = pixelsAt(0);
          for (const angle of [90, 180, 270]) {
            const turned = pixelsAt(angle);
            const different = turned.findIndex((value, i) => Math.abs(value - straight[i]!) > 1);
            if (different >= 0) {
              const at = Math.floor(different / 4);
              throw new Error(`gap ${gap}, opacity ${opacity}, scale ${scale}, offset ${offset}, angle ${angle}: pixel ${at % 140},${Math.floor(at / 140)} `
                + `is ${turned.subarray(at * 4, at * 4 + 4)}, not turned ${straight.subarray(at * 4, at * 4 + 4)}`);
            }
          }
        }
      }
    }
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

  async "panning and zooming upload nothing and draw all photos at once"() {
    const stage = openStage(300, 300);
    stage.renderer.setCollage(collageOf(1000, 1000), ids(1000), grid(1000, 32, 30, 30), Float32Array.from({ length: 1000 }, (_, i) => i % 3 * 20));
    await stage.set("photo-3", photo(8, 8, () => RED));
    stage.renderer.draw();
    const calls = countCalls(stage.gl, ["bufferData", "bufferSubData", "texSubImage3D", "texStorage3D", "drawArraysInstanced"]);
    for (let i = 0; i < 20; i++) {
      stage.renderer.setView({ scale: 0.3 + i / 10, offsetX: i, offsetY: -i });
      stage.renderer.draw();
      if (stage.renderer.stats.drawCalls > 5) throw new Error(`${stage.renderer.stats.drawCalls} draw calls, more than the photos and four edges`);
    }
    expectEqual(calls.drawArraysInstanced, 20, "photo draws");
    stage.renderer.setView({ scale: 0.25, offsetX: 5, offsetY: 5 });
    stage.renderer.draw();
    expectEqual(stage.renderer.stats.drawCalls, 1, "draw calls when the canvas ends on whole pixels");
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

  async "drawApart gives another collage, upright and with its own colors, and leaves the element as it is"() {
    const stage = openStage(40, 30);
    await stage.set("a", photo(4, 4, (_, y) => y < 2 ? RED : GREEN));
    await stage.set("b", photo(4, 4, () => BLUE));
    const collage = collageOf(40, 30, { background: [1, 1, 1, 1] });
    stage.renderer.setCollage(collage, ["b"], new Float32Array([4, 4, 20, 20]));
    stage.renderer.setView({ scale: 1, offsetX: 6, offsetY: 2 });
    stage.renderer.draw();
    const [before, stats] = [stage.pixels(), JSON.stringify({ ...stage.renderer.stats })];
    const clear = collageOf(40, 20, { background: { kind: "transparent" } });
    const reading = stage.renderer.drawApart(80, 40, clear, ["a", "b"], new Float32Array([0, 0, 20, 20, 20, 0, 20, 10]));
    expectEqual(JSON.stringify({ ...stage.renderer.stats }), stats, "statistics");
    expectSame(stage.pixels(), before);
    stage.renderer.draw();
    expectSame(stage.pixels(), before);
    const image = (await reading)!;
    expectEqual(`${image.width} x ${image.height}`, "80 x 40", "size, larger than the element");
    for (const [x, y, color] of [[6, 4, RED], [6, 35, GREEN], [60, 10, BLUE], [60, 30, CLEAR]] as const) {
      const at = (y * 80 + x) * 4;
      if (color.some((value, channel) => Math.abs(image.data[at + channel]! - value) > 1)) throw new Error(`pixel ${x},${y} is ${image.data.subarray(at, at + 4)}, expected ${color}`);
    }
    const orange = collageOf(40, 30, { background: [1, 0.5, 0, 0.5] });
    const seeThrough = (await stage.renderer.drawApart(4, 3, orange, [], new Float32Array()))!.data;
    if ([255, 128, 0, 128].some((value, channel) => Math.abs(seeThrough[channel]! - value) > 2)) throw new Error(`half see-through orange is ${seeThrough}`);
  },

  async "drawApart reads only once the graphics have done what they were asked for meanwhile"() {
    const stage = openStage(40, 30);
    await stage.set("a", photo(4, 4, () => RED));
    stage.renderer.setCollage(collageOf(40, 30), ["a"], new Float32Array([4, 4, 20, 20]));
    await stage.renderer.prepareBackgrounds();
    const gl = stage.gl as unknown as Record<string, (...input: unknown[]) => unknown>;
    let asked: string[] = [];
    for (const name of ["drawArraysInstanced", "texSubImage3D", "fenceSync", "getBufferSubData"]) {
      const call = gl[name]!;
      gl[name] = (...input) => (asked.push(name), call.apply(gl, input));
    }
    for (const more of [() => stage.renderer.draw(), () => stage.set("b", photo(4, 4, () => BLUE))]) {
      asked = [];
      const reading = stage.renderer.drawApart(40, 30, collageOf(40, 30), ["a"], new Float32Array([0, 0, 40, 30]));
      const before = asked.length;
      await more();
      if (asked.length === before) throw new Error("nothing was asked for meanwhile");
      await reading;
      expectEqual(asked.slice(-2).join(), "fenceSync,getBufferSubData", "at the end");
    }
  },

  async "drawApart gives nothing for a lost context, and frees what it made"() {
    const stage = openStage(40, 30);
    await stage.renderer.prepareBackgrounds();
    const kinds = ["Buffer", "Framebuffer", "Renderbuffer"];
    const calls = countCalls(stage.gl, ["fenceSync", "deleteSync", ...kinds.flatMap((kind) => [`create${kind}`, `delete${kind}`])]);
    const collage = collageOf(40, 30);
    const drawApart = () => stage.renderer.drawApart(40, 30, collage, [], new Float32Array());
    await drawApart();
    expectEqual(calls.deleteSync, calls.fenceSync, "deleted fences");
    for (const kind of kinds) {
      expectEqual(calls[`create${kind}`], 1, `${kind}s for one picture`);
      expectEqual(calls[`delete${kind}`], 1, `deleted ${kind}s`);
    }
    const reading = drawApart();
    await loseAndRestore(stage, async () => expectEqual(await drawApart(), undefined, "while lost"));
    expectEqual(await reading, undefined, "begun before the loss");
    expectEqual((await drawApart())?.width, 40, "width after the context returned");
  },

  async "drawApart builds what is missing first, a program at a time, and the graphics are free in between"() {
    const stage = openStage(40, 30);
    await stage.set("a", photo(4, 4, () => RED));
    const look = { background: { kind: "pattern", shape: "dots", color: [1, 1, 1, 1], shapeColor: [0, 0, 1, 1], spacing: 8, size: 0.5, angle: 0, grain: 0 }, photoStyle: { shadow: { strength: 0.5, softness: 16, distance: 6 } } } as const;
    const drawApart = () => stage.renderer.drawApart(40, 30, collageOf(40, 30, look), ["a"], new Float32Array([4, 4, 20, 20]));
    const asked = turnsOf(stage.gl);
    const [first, second] = [(await drawApart())!, (await drawApart())!];
    expectEqual(asked().join(), "background,background,photos,background photos,background photos", "drawn before each wait");
    expectSame(new Uint8Array(first.data), new Uint8Array(second.data));
  },

  async "drawApart keeps the element's blurred background"() {
    const stage = openStage(40, 30);
    const background = { kind: "image", imageId: "i", fit: "cover", blur: 0.3, color: [0, 0, 0, 1], grain: 0 } as const;
    stage.renderer.setCollage(collageOf(40, 30, { background }), [], new Float32Array());
    const request = stage.renderer.requestBackgroundPicture();
    const bitmap = await photo(40, 30, (x) => x < 20 ? RED : BLUE);
    stage.renderer.setBackgroundPicture({ request, kind: "image", id: "i", bitmap, width: 40, height: 30 });
    stage.renderer.draw();
    const before = stage.pixels();
    const calls = countCalls(stage.gl, ["createTexture"]);
    await stage.renderer.drawApart(20, 15, collageOf(40, 30), [], new Float32Array());
    stage.renderer.draw();
    expectSame(stage.pixels(), before);
    expectEqual(calls.createTexture, 0, "textures for a new blur");
  },

  async "says when drawing would change nothing"() {
    const stage = openStage(200, 100);
    const { renderer } = stage;
    const original = detailedOriginal(1600, 1600, 40);
    await setOriginal(stage, "a", original);
    const collage = collageOf(200, 100);
    const show = () => renderer.setCollage(collage, ["a"], Float32Array.of(0, 0, 200, 100));
    const changes: Record<string, () => unknown> = {
      collage: show, view: () => renderer.setView({ scale: 0.9, offsetX: 3, offsetY: 0 }), size: () => renderer.resize(200, 100, 4),
      background: () => renderer.setBackground([1, 0, 0, 1]), copies: () => sharpen(stage, () => original), thumbnail: () => setOriginal(stage, "a", original),
      "no photo": () => renderer.removeThumbnail("a"),
    };
    for (const [name, change] of Object.entries(changes)) {
      await change();
      expectEqual(renderer.isUpToDate, false, `after another ${name}, isUpToDate`);
      stage.pixels();
      expectEqual(renderer.isUpToDate, true, `isUpToDate once the other ${name} is drawn`);
    }
    renderer.setView({ scale: 0.9, offsetX: 3, offsetY: 0 });
    renderer.updateSharperCopies();
    await renderer.drawApart(20, 10, collage, ["a"], Float32Array.of(0, 0, 200, 100));
    expectEqual(renderer.isUpToDate, true, "isUpToDate after the same view and a small picture");
  },

  async "dispose frees every GPU object"() {
    const getContext = HTMLCanvasElement.prototype.getContext;
    const kinds = ["Texture", "Buffer", "VertexArray", "Program", "Shader", "Framebuffer", "Query"];
    let calls: Record<string, number> | undefined;
    disposeStage();
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: never) {
      const gl = getContext.apply(this, args) as unknown as WebGL2RenderingContext;
      calls ??= countCalls(gl, kinds.flatMap((kind) => [`create${kind}`, `delete${kind}`]));
      return gl;
    } as unknown as typeof getContext;
    try {
      const stage = openStage(50, 50);
      for (const id of ids(300)) await stage.set(id, photo(4, 4, () => RED));
      const large = smoothOriginal(400, 400);
      await setOriginal(stage, "large", large);
      stage.renderer.setCollage(collageOf(300, 300), ["large"], grid(1, 1, 300, 300));
      expectEqual(await sharpen(stage, () => large), 1, "sharper copies made");
      stage.renderer.setBackground({ kind: "photo", photoId: "large", blur: 0.5, color: [0, 0, 0, 1], grain: 0 });
      stage.renderer.setBackgroundPicture({ request: stage.renderer.requestBackgroundPicture(), kind: "photo", id: "large", bitmap: await photo(8, 8, () => RED), width: 400, height: 400 });
      stage.renderer.draw();
      stage.renderer.setBackground({ kind: "mesh", points: [{ x: 0, y: 0, color: [1, 0, 0, 1] }, { x: 1, y: 1, color: [0, 0, 1, 1] }], grain: 0 });
      stage.renderer.draw();
      stage.renderer.setCollage(
        collageOf(300, 300, { photoStyle: { shadow: { strength: 0.3, softness: 20, distance: 5 }, frame: { kind: "print", width: 9 } } }), ["large"], grid(1, 1, 200, 200));
      stage.renderer.draw();
      stage.renderer.setCollage(collageOf(300, 300, { adjustments: { ...noAdjustments, warmth: 50 } }), ["large"], grid(1, 1, 200, 200));
      stage.renderer.draw();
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

async function runChecks(): Promise<CheckResult[]> {
  const results: CheckResult[] = [];
  for (const [name, check] of Object.entries({ ...checks, ...backgroundChecks, ...photoStyleChecks, ...photoAdjustmentChecks })) {
    if (!/panning away/.test(name)) continue;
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
  ids(photos).forEach((id, i) => stage.renderer.setThumbnail(id, bitmaps[i % 40]!, { width: 4032, height: 3024 }));
  const setThumbnailMs = (performance.now() - startedAt) / photos;
  stage.pixels(); // waits for the uploads above
  const importTimes: number[] = [];
  for (let i = 0; i < 60; i++) {
    await new Promise(requestAnimationFrame);
    const frameStartedAt = performance.now();
    for (let j = 0; j < 8; j++) stage.renderer.setThumbnail(`photo-${i * 8 + j}`, bitmaps[(i + j) % 40]!, { width: 4032, height: 3024 });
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
  const dragged = grid(photos, columns, 46, 46, 4);
  const angles = new Float32Array(photos).fill(12);
  const dragCollage = collageOf(columns * 50, Math.ceil(photos / columns) * 50, { gap: 4, cornerRadius: 6 });
  const photoIds = ids(photos);
  const dragTimes: number[] = [];
  for (let i = 0; i < 120; i++) {
    await new Promise(requestAnimationFrame);
    dragged[0] = i;
    angles[0] = i;
    const frameStartedAt = performance.now();
    stage.renderer.setCollage(dragCollage, photoIds, dragged, angles);
    stage.renderer.draw();
    dragTimes.push(performance.now() - frameStartedAt);
  }
  dragTimes.sort((a, b) => a - b);
  const cropTimes: number[] = [];
  for (let i = 0; i < 120; i++) {
    await new Promise(requestAnimationFrame);
    const crops = photoIds.map((_, photo) => photo === 0 ? { zoom: 1 + i / 40, x: i / 120, y: 0.4 } : photo % 3 ? undefined : { zoom: 2, x: 0.3, y: 0.6 });
    const frameStartedAt = performance.now();
    stage.renderer.setCollage(dragCollage, photoIds, dragged, angles, crops);
    stage.renderer.draw();
    cropTimes.push(performance.now() - frameStartedAt);
  }
  cropTimes.sort((a, b) => a - b);
  let slowestSharperUpdateMs = 0;
  for (const scale of [0.5, 4, 8, 16]) {
    stage.renderer.setView({ scale, offsetX: 0, offsetY: 0 });
    const updateStartedAt = performance.now();
    stage.renderer.updateSharperCopies();
    slowestSharperUpdateMs = Math.max(slowestSharperUpdateMs, performance.now() - updateStartedAt);
  }
  const restoreMs = await loseAndRestore(stage);
  return {
    photos, setThumbnailMs, medianImportFrameMs: importTimes[30]!, slowestImportFrameMs: importTimes[59]!,
    medianPanDrawMs: drawTimes[30]!, slowestPanDrawMs: drawTimes[59]!,
    medianDragFrameMs: dragTimes[60]!, slowestDragFrameMs: dragTimes[119]!,
    medianCropFrameMs: cropTimes[60]!, slowestCropFrameMs: cropTimes[119]!, restoreMs, slowestSharperUpdateMs, ...stats,
  };
}

/** The longest step of uploading one copy, and the time to have it and one draw finished, by size. The first also waits for the new texture. */
async function measureCopies(): Promise<Record<string, string>> {
  const times: Record<string, string> = {};
  const large = detailedOriginal(4096, 4096, 40);
  for (const size of [512, 1024, 2048, 4096]) {
    const stage = openStage(1000, 700);
    await setOriginal(stage, "a", large);
    await setOriginal(stage, "b", large);
    const side = size / 1.2;
    for (const id of ["a", "b"]) {
      stage.renderer.setView({ scale: 1, offsetX: id === "a" ? 0 : -side - 1, offsetY: 0 });
      stage.renderer.setCollage(collageOf(side * 2, side), [id], Float32Array.of(id === "a" ? 0 : side, 0, side, side));
      const [copy] = stage.renderer.updateSharperCopies();
      const bitmap = copyOf(large, copy!);
      stage.pixels();
      const startedAt = performance.now();
      let longest = 0;
      for (let isMore = true; isMore;) {
        const partAt = performance.now();
        isMore = stage.renderer.setSharperCopy(copy!, bitmap);
        longest = Math.max(longest, performance.now() - partAt);
        if (size > 1024) times[`steps ${size}${id}`] = `${times[`steps ${size}${id}`] ?? ""} ${(performance.now() - partAt).toFixed(0)}`;
        if (isMore) await new Promise(requestAnimationFrame);
      }
      stage.pixels();
      times[`${copy!.copyWidth} x ${copy!.copyHeight}${id === "a" ? " first" : ""}`] = `${longest.toFixed(1)} / ${(performance.now() - startedAt).toFixed(1)} ms`;
      bitmap.close();
    }
  }
  return times;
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

Object.assign(window, { measureCopies, sharpness, runChecks, measure, showSample });
