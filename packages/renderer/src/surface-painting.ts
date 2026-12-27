import { surfaceColors, wholeCanvas as canvasWithFrame } from "@quilto/engine";
import type { CanvasSize, Collage, PageAmong, SurfaceBackground, SurfaceName } from "@quilto/engine";
import type { CanvasPlace } from "./background-drawing.ts";
import { createTexture, startBackgroundProgram, type ProgramWithUniforms } from "./program.ts";
import { turnOf } from "./turn.ts";

/** It is drawn some rows at a time, as many as take about this long, so that everything else moves on meanwhile. */
const STRIP_MS = 10;
/** The same in a worker, where only other drawings wait. Shorter ones spend most of their time on waiting. */
const WORKER_STRIP_MS = 30;
const [FEWEST_ROWS, MOST_ROWS] = [8, 256];
/** With fewer pixels in a centimeter, each is worked out four times. With more, all edges are smooth without that. */
const FINE_PIXELS_PER_CENTIMETER = 90;

export interface Waiting {
  /** Until the program can be used without waiting, or nobody needs it any more. */
  linked(program: WebGLProgram, isStillNeeded: () => boolean): Promise<void>;
  /** Until the graphics have done everything so far. False when the context was lost. */
  finished(): Promise<boolean>;
}

/** The light that surfaces leave, before they get another color. */
export interface SurfaceSheet {
  readonly width: number;
  readonly height: number;
  /** Red, green, blue as in sRGB, and which share takes another color. */
  readonly pixels: Uint8Array<ArrayBuffer>;
}

/** What a surface covers. As one of several pages it shows its part of a surface that goes on across all of them. */
export interface SurfaceCanvas extends CanvasSize {
  readonly pageAmong?: PageAmong | undefined;
}
export function surfaceCanvas(collage: Collage): SurfaceCanvas {
  const { width, height } = canvasWithFrame(collage);
  return { width, height, pageAmong: collage.pageAmong };
}
/** Tells apart all that change what a surface looks like, other than its color. */
export const surfaceKey = ({ surface, centimeter, angle }: SurfaceBackground, { width, height, pageAmong }: SurfaceCanvas) =>
  [surface, centimeter, angle, width, height, pageAmong?.index ?? 0, pageAmong?.count ?? 1].join();

/** All of a canvas, this long at its longer side. */
export interface SheetRequest {
  readonly background: SurfaceBackground;
  readonly canvas: SurfaceCanvas;
  readonly side: number;
  /** There sooner, and not smooth everywhere. */
  readonly isQuick: boolean;
  /** The newest of these ends the ones before. */
  readonly isForScreen: boolean;
}

/** Draws surfaces with this context, which others can use in between. */
export function createSurfacePainting(gl: WebGL2RenderingContext, unit: number, { linked, finished }: Waiting, stripMs = STRIP_MS) {
  const programs = new Map<SurfaceName, ProgramWithUniforms>();
  const preparations = new Map<SurfaceName, Promise<void>>();
  /** Those that could not be loaded the last time. */
  const missing = new Set<SurfaceName>();
  let hasStopped = false;
  const isGone = () => hasStopped || gl.isContextLost();

  function prepare(surface: SurfaceName): Promise<void> {
    if (programs.has(surface) || isGone()) return Promise.resolve();
    let preparation = preparations.get(surface);
    if (!preparation) {
      missing.delete(surface);
      preparation = build(surface).catch((error) => {
        missing.add(surface);
        throw error;
      }).finally(() => preparations.delete(surface));
      preparations.set(surface, preparation);
    }
    return preparation;
  }

  async function build(surface: SurfaceName): Promise<void> {
    const { surfaceFragmentShader } = await import("./surface-shaders.ts"); // Only for those who use one.
    if (isGone()) return;
    const program = startBackgroundProgram(gl, surfaceFragmentShader(surface));
    // Asking the graphics anything about the program holds up the page for as long as they still have other work.
    if (!(await finished())) return;
    await linked(program.program, () => !isGone());
    if (isGone()) return;
    // Graphics drivers finish building when something is first drawn with it.
    const pixel = { width: 1, height: 1 };
    const background: SurfaceBackground = { kind: "surface", surface, centimeter: 1, angle: 0, color: surfaceColors[surface], grain: 0 };
    gl.deleteTexture(drawAll(program, background, pixel, pixel, { scale: 1, offsetX: 0, offsetY: 0 }, 1));
    if (await finished() && !isGone()) programs.set(surface, program);
  }

  function emptyTexture({ width, height }: CanvasSize, hasSmaller: boolean): WebGLTexture {
    const texture = createTexture(gl, unit, hasSmaller ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    // Holds linear light: the GPU converts it when it reads, averages and writes.
    gl.texStorage2D(gl.TEXTURE_2D, hasSmaller ? Math.floor(Math.log2(Math.max(width, height))) + 1 : 1, gl.SRGB8_ALPHA8, width, height);
    return texture;
  }

  function drawRows(
    program: ProgramWithUniforms, texture: WebGLTexture, { centimeter, angle }: SurfaceBackground, canvas: SurfaceCanvas, { width, height }: CanvasSize,
    { scale, offsetX, offsetY }: CanvasPlace, sampleCount: number, top: number, rows: number,
  ): void {
    const { uniform } = program;
    const { index, count } = canvas.pageAmong ?? { index: 0, count: 1 };
    const framebuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    gl.viewport(0, 0, width, height);
    gl.enable(gl.SCISSOR_TEST);
    const left = Math.max(0, Math.floor(offsetX));
    gl.scissor(left, top, Math.max(0, Math.min(width, Math.ceil(offsetX + canvas.width * scale)) - left), rows);
    gl.disable(gl.BLEND);
    program.use();
    gl.uniform2f(uniform("startPx"), index * canvas.width * scale - offsetX, -offsetY);
    gl.uniform1f(uniform("scale"), scale);
    gl.uniform2f(uniform("canvasSize"), canvas.width * count, canvas.height);
    gl.uniform2fv(uniform("turn"), turnOf(angle));
    gl.uniform1f(uniform("centimeter"), centimeter);
    gl.uniform1i(uniform("sampleCount"), sampleCount);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(framebuffer);
  }

  /** At once, for a target of its own. */
  function drawAll(program: ProgramWithUniforms, background: SurfaceBackground, canvas: SurfaceCanvas, size: CanvasSize, place: CanvasPlace, sampleCount: number): WebGLTexture {
    const texture = emptyTexture(size, false);
    // Only the pixels that the canvas touches. The last tile of a file has many others.
    const end = Math.min(size.height, Math.ceil(place.offsetY + canvas.height * place.scale));
    for (let top = Math.max(0, Math.floor(place.offsetY)); top < end; top += MOST_ROWS) {
      drawRows(program, texture, background, canvas, size, place, sampleCount, top, Math.min(MOST_ROWS, end - top));
      gl.flush(); // The system stops graphics that work on one thing for seconds.
    }
    return texture;
  }

  /** Paced by the graphics. Gives nothing once `isOver` or the context was lost. */
  async function drawInStrips(background: SurfaceBackground, canvas: SurfaceCanvas, { size, place }: WholeCanvas, sampleCount: number, hasSmaller: boolean, isOver: () => boolean): Promise<WebGLTexture | undefined> {
    const program = programs.get(background.surface)!;
    const texture = emptyTexture(size, hasSmaller);
    let top = 0;
    let rows = FEWEST_ROWS;
    while (top < size.height) {
      const startedAt = performance.now();
      drawRows(program, texture, background, canvas, size, place, sampleCount, top, rows);
      if (!(await finished())) return undefined;
      if (isOver()) return void gl.deleteTexture(texture);
      top += rows;
      const took = performance.now() - startedAt;
      if (took < stripMs) rows = Math.min(MOST_ROWS, rows * 2);
      else if (took > stripMs * 2) rows = Math.max(FEWEST_ROWS, rows / 2);
    }
    return texture;
  }

  return {
    programs, prepare, drawAll, drawInStrips, isGone, emptyTexture,
    /** Whether drawing again after `prepare` would show nothing else. */
    isSettled: (surface: SurfaceName) => programs.has(surface) || missing.has(surface),
    isMissing: (surface: SurfaceName) => missing.has(surface),
    /** For when the context was lost. A new one takes its place. */
    stop(): void {
      hasStopped = true;
    },
    dispose(): void {
      hasStopped = true;
      for (const { program } of programs.values()) gl.deleteProgram(program);
    },
  };
}

export interface WholeCanvas {
  readonly size: CanvasSize;
  readonly place: CanvasPlace;
}

/** All of the canvas, this long at its longer side. */
export function wholeCanvas(canvas: CanvasSize, side: number): WholeCanvas {
  const scale = side / Math.max(canvas.width, canvas.height);
  const sideOf = (length: number) => Math.max(1, Math.round(length * scale));
  return { size: { width: sideOf(canvas.width), height: sideOf(canvas.height) }, place: { scale, offsetX: 0, offsetY: 0 } };
}

/** With fewer pixels in a centimeter, each is worked out four times. */
export const samplesFor = (pixelsPerCentimeter: number) => (pixelsPerCentimeter < FINE_PIXELS_PER_CENTIMETER ? 4 : 1);

/** The graphics started anew while something was drawn. Another drawing has to be created. */
export class GraphicsLost extends Error {}

/**
 * Draws surfaces for others, in a worker. There it can wait for the graphics, which would hold up a page. Throws without WebGL2, and
 * rejects with `GraphicsLost`. A drawing that `isOver` says nobody needs any more gives nothing.
 */
export function createSheetDrawing(): (request: SheetRequest, isOver: () => boolean) => Promise<SurfaceSheet | undefined> {
  const gl = new OffscreenCanvas(1, 1).getContext("webgl2", { antialias: false, depth: false, stencil: false, powerPreference: "high-performance" });
  if (!gl) throw new Error("WebGL2 is unavailable");
  const painting = createSurfacePainting(gl, 0, {
    linked: async () => {},
    async finished() {
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
      await new Promise((resolve) => setTimeout(resolve)); // Another request can come.
      return !gl.isContextLost();
    },
  }, WORKER_STRIP_MS);
  gl.bindVertexArray(gl.createVertexArray());
  return async ({ background, canvas, side, isQuick }, isOver) => {
    const orLost = () => {
      if (gl.isContextLost()) throw new GraphicsLost("The graphics stopped while a surface was drawn");
    };
    await painting.prepare(background.surface);
    if (isOver()) return undefined;
    orLost();
    const whole = wholeCanvas(canvas, side), { width, height } = whole.size;
    const texture = await painting.drawInStrips(background, canvas, whole, isQuick ? 1 : samplesFor(whole.place.scale * background.centimeter), false, isOver);
    orLost();
    if (!texture) return undefined;
    const framebuffer = gl.createFramebuffer(), pixels = new Uint8Array(width * height * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(framebuffer);
    gl.deleteTexture(texture);
    orLost();
    return { width, height, pixels };
  };
}
