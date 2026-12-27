import type { Collage, Thumbnail } from "@quilto/engine";
import { createRenderer, type Renderer, type SharperCopy } from "../../src/index.ts";

export type Color = readonly [number, number, number, number];
export const RED: Color = [255, 0, 0, 255];
export const GREEN: Color = [0, 255, 0, 255];
export const BLUE: Color = [0, 0, 255, 255];
export const YELLOW: Color = [255, 255, 0, 255];
export const WHITE: Color = [255, 255, 255, 255];
export const CLEAR: Color = [0, 0, 0, 0];

export function photo(width: number, height: number, colorAt: (x: number, y: number) => Color): Promise<ImageBitmap> {
  const image = new ImageData(width, height);
  for (let i = 0; i < width * height; i++) image.data.set(colorAt(i % width, Math.floor(i / width)), i * 4);
  return createImageBitmap(image);
}

export function collageOf(width: number, height: number, changes: Partial<Collage> = {}): Collage {
  return {
    canvas: { width, height }, layout: { kind: "grid", columns: "auto" },
    margin: 0, gap: 0, cornerRadius: 0, background: [0, 0, 0, 1], ...changes,
  };
}

export function grid(count: number, columns: number, cellWidth: number, cellHeight: number, gap = 0): Float32Array {
  return Float32Array.from({ length: count * 4 }, (_, i) => {
    const index = Math.floor(i / 4);
    return [(index % columns) * (cellWidth + gap), Math.floor(index / columns) * (cellHeight + gap), cellWidth, cellHeight][i % 4]!;
  });
}

export const ids = (count: number, prefix = "photo") => Array.from({ length: count }, (_, i) => `${prefix}-${i}`);

export interface Stage {
  readonly element: HTMLCanvasElement;
  readonly renderer: Renderer;
  readonly gl: WebGL2RenderingContext;
  readonly restored: Promise<void>;
  /** Also gives it again after a lost context, as the renderer asks. */
  set(photoId: string, bitmap: Promise<ImageBitmap>, photoSize?: { width: number; height: number }, sample?: Thumbnail): Promise<boolean>;
  /** Draws and returns every pixel, top row first, premultiplied. `isRead` as in `Renderer.draw`. */
  pixels(isRead?: boolean): Uint8Array;
}

/** All parts of it. */
export async function giveCopy(renderer: Renderer, copy: SharperCopy, bitmap: ImageBitmap): Promise<void> {
  while (renderer.setSharperCopy(copy, bitmap)) await new Promise((resolve) => setTimeout(resolve));
}

let openRenderer: Renderer | undefined;
let openContext: WebGL2RenderingContext | undefined;

export function disposeStage(): void {
  openRenderer?.dispose();
  openRenderer = undefined;
}

export function openStage(
  width: number, height: number, pixelRatio = 1, element = document.createElement("canvas"), showsCheckerboard = false,
  { onRest, onShapeReady }: { readonly onRest?: () => void; readonly onShapeReady?: () => void } = {},
): Stage {
  disposeStage();
  // The browser allows only so many contexts, and an old one would otherwise wait for garbage collection.
  if (openContext?.canvas !== element) openContext?.getExtension("WEBGL_lose_context")?.loseContext();
  element.style.cssText = `display: block; width: ${width}px; height: ${height}px`;
  document.body.replaceChildren(element);
  const thumbnails = new Map<string, Parameters<Renderer["setThumbnail"]>>();
  let noteRestored = () => {};
  const restored = new Promise<void>((resolve) => { noteRestored = resolve; });
  const renderer = createRenderer(element, {
    showsCheckerboard, ...(onRest && { onRest }), ...(onShapeReady && { onShapeReady }),
    onRestored() {
      for (const thumbnail of thumbnails.values()) renderer.setThumbnail(...thumbnail);
      noteRestored();
    },
  });
  openRenderer = renderer;
  renderer.resize(width, height, pixelRatio);
  const gl = element.getContext("webgl2")!;
  openContext = gl;
  let shown: Uint8Array | undefined;
  return {
    element, renderer, gl, restored,
    async set(photoId, bitmap, photoSize, sample) {
      thumbnails.set(photoId, [photoId, await bitmap, photoSize, sample]);
      return renderer.setThumbnail(photoId, await bitmap, photoSize, sample);
    },
    pixels(isRead = false) {
      const { isUpToDate } = renderer;
      renderer.draw(isRead);
      const stride = element.width * 4;
      const bottomFirst = new Uint8Array(stride * element.height);
      gl.readPixels(0, 0, element.width, element.height, gl.RGBA, gl.UNSIGNED_BYTE, bottomFirst);
      const topFirst = new Uint8Array(bottomFirst.length);
      for (let y = 0; y < element.height; y++) {
        topFirst.set(bottomFirst.subarray(y * stride, (y + 1) * stride), (element.height - 1 - y) * stride);
      }
      if (isUpToDate && !isRead && shown) expectSame(topFirst, shown);
      shown = renderer.isUpToDate ? topFirst.slice() : undefined;
      return topFirst;
    },
  };
}

export function expectPixel(stage: Stage, pixels: Uint8Array, x: number, y: number, color: Color, tolerance = 1): void {
  const at = (y * stage.element.width + x) * 4;
  for (let channel = 0; channel < 4; channel++) {
    if (Math.abs(pixels[at + channel]! - color[channel]!) > tolerance) {
      throw new Error(`pixel ${x},${y} is ${pixels.subarray(at, at + 4)}, expected ${color}`);
    }
  }
}

export function expectSame(actual: Uint8Array, expected: Uint8Array): void {
  const different = actual.findIndex((value, i) => value !== expected[i]);
  if (different >= 0) throw new Error(`pictures differ at byte ${different}: ${actual[different]} and ${expected[different]}`);
}

export function expectEqual(actual: unknown, expected: unknown, what: string): void {
  if (actual !== expected) throw new Error(`${what} is ${actual}, expected ${expected}`);
}

export function countCalls(gl: WebGL2RenderingContext, names: readonly string[]): Record<string, number> {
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
export async function loseAndRestore(stage: Stage, whileLost?: () => Promise<void>): Promise<number> {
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

export function expectNear(actual: number, expected: number, tolerance: number, what: string): void {
  if (!(Math.abs(actual - expected) <= tolerance)) throw new Error(`${what} is ${actual}, expected ${expected} within ${tolerance}`);
}

/** What is drawn from now on, up to each time the renderer waits for the graphics. */
export function turnsOf(gl: WebGL2RenderingContext): () => string[] {
  const turns: string[] = [];
  let drawn: string[] = [];
  const methods = gl as unknown as Record<string, (...args: unknown[]) => unknown>;
  for (const [name, what] of [["drawArrays", "background"], ["drawArraysInstanced", "photos"], ["fenceSync", undefined]] as const) {
    const method = methods[name]!;
    methods[name] = (...args) => {
      if (what) drawn.push(what);
      else if (drawn.length > 0) turns.push(drawn.splice(0).join(" "));
      return method.apply(gl, args);
    };
  }
  return () => turns;
}
