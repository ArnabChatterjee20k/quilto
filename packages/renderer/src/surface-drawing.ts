import { surfaceColors } from "@quilto/engine";
import type { CanvasSize, SurfaceBackground, SurfaceName } from "@quilto/engine";
import type { CanvasPlace } from "./background-drawing.ts";
import { createTexture, startBackgroundProgram, type ProgramWithUniforms } from "./program.ts";
import { turnOf } from "./turn.ts";

/** Longest sides of the good drawing that stands for a surface on screen. The larger one takes up to 22 MB of GPU memory. */
const [SMALL_SIDE, LARGE_SIDE] = [1024, 2048];
/** For canvases that take at most this many pixels, the small one is enough. */
const SMALL_CANVAS_PX = 700;
/** Of the drawing that is there at once, also in every step of a slider. The second one is for slow graphics. */
const QUICK_SIDES = [512, 224] as const;
/** Graphics that take longer for the first one are slow. */
const QUICK_MS = 40;
/** The good drawing starts once nothing changed for this long. */
const STILL_FOR_MS = 200;
/** It is drawn some rows at a time, as many as take about this long, so that everything else moves on meanwhile. */
const STRIP_MS = 10;
const [FEWEST_ROWS, MOST_ROWS] = [8, 256];
/** With fewer pixels in a centimeter, each is worked out four times. With more, all edges are smooth without that. */
const FINE_PIXELS_PER_CENTIMETER = 90;

export interface Waiting {
  /** Until the program can be used without waiting, or nobody needs it any more. */
  linked(program: WebGLProgram, isStillNeeded: () => boolean): Promise<void>;
  /** Until the graphics have done everything so far. False when the context was lost. */
  finished(): Promise<boolean>;
}

/** A part of the canvas, drawn as linear light. */
interface Drawn {
  readonly key: string;
  readonly texture: WebGLTexture;
  readonly size: CanvasSize;
  readonly isGood: boolean;
  /** Scale and start of a canvas pixel in it. */
  readonly area: readonly [number, number, number, number];
}

/**
 * Surfaces take many times as long to work out as patterns. With `onImproved`, one is drawn once and shown from then on: roughly at
 * once, then well, a little at a time. `onImproved` is called when something better can be shown. Without it, as for a file, `update`
 * draws every pixel that is needed as well as it can be. Until its program is built, a surface is only its color.
 */
export function createSurfaceDrawing(gl: WebGL2RenderingContext, unit: number, { linked, finished }: Waiting, onImproved: (() => void) | undefined) {
  const programs = new Map<SurfaceName, ProgramWithUniforms>();
  const preparations = new Map<SurfaceName, Promise<void>>();
  /** Those that could not be loaded the last time. */
  const missing = new Set<SurfaceName>();
  let hasStopped = false;
  const isGone = () => hasStopped || gl.isContextLost();
  let shown: Drawn | undefined;
  /** For a preview, which leaves what the element shows as it is. */
  let apart: Drawn | undefined;
  let inUse: Drawn | undefined;
  /** What the good drawing that waits or is being made is for. */
  let improving: string | undefined;
  let quickSide: number = QUICK_SIDES[0];

  function free(drawn: Drawn | undefined): undefined {
    if (drawn) gl.deleteTexture(drawn.texture);
    return undefined;
  }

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
    program: ProgramWithUniforms, texture: WebGLTexture, { centimeter, angle }: SurfaceBackground, canvas: CanvasSize, { width, height }: CanvasSize,
    { scale, offsetX, offsetY }: CanvasPlace, sampleCount: number, top: number, rows: number,
  ): void {
    const { uniform } = program;
    const framebuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    gl.viewport(0, 0, width, height);
    gl.enable(gl.SCISSOR_TEST);
    const left = Math.max(0, Math.floor(offsetX));
    gl.scissor(left, top, Math.max(0, Math.min(width, Math.ceil(offsetX + canvas.width * scale)) - left), rows);
    gl.disable(gl.BLEND);
    program.use();
    gl.uniform2f(uniform("startPx"), -offsetX, -offsetY);
    gl.uniform1f(uniform("scale"), scale);
    gl.uniform2f(uniform("canvasSize"), canvas.width, canvas.height);
    gl.uniform2fv(uniform("turn"), turnOf(angle));
    gl.uniform1f(uniform("centimeter"), centimeter);
    gl.uniform1i(uniform("sampleCount"), sampleCount);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(framebuffer);
  }

  function drawAll(program: ProgramWithUniforms, background: SurfaceBackground, canvas: CanvasSize, size: CanvasSize, place: CanvasPlace, sampleCount: number): WebGLTexture {
    const texture = emptyTexture(size, false);
    // Only the pixels that the canvas touches. The last tile of a file has many others.
    const end = Math.min(size.height, Math.ceil(place.offsetY + canvas.height * place.scale));
    for (let top = Math.max(0, Math.floor(place.offsetY)); top < end; top += MOST_ROWS) {
      drawRows(program, texture, background, canvas, size, place, sampleCount, top, Math.min(MOST_ROWS, end - top));
      gl.flush(); // The system stops graphics that work on one thing for seconds.
    }
    return texture;
  }

  /** All of the canvas, this long at its longer side. */
  function wholeCanvas(canvas: CanvasSize, side: number): { readonly size: CanvasSize; readonly place: CanvasPlace } {
    const scale = side / Math.max(canvas.width, canvas.height);
    const sideOf = (length: number) => Math.max(1, Math.round(length * scale));
    return { size: { width: sideOf(canvas.width), height: sideOf(canvas.height) }, place: { scale, offsetX: 0, offsetY: 0 } };
  }

  const areaOf = ({ width, height }: CanvasSize, { scale, offsetX, offsetY }: CanvasPlace) => [scale / width, scale / height, offsetX / width, offsetY / height] as const;

  async function improve(program: ProgramWithUniforms, background: SurfaceBackground, canvas: CanvasSize, key: string, side: number): Promise<void> {
    const wanted = improving = `${key} ${side}`;
    const isOver = () => improving !== wanted || isGone();
    const askedAt = performance.now();
    if (!(await finished()) || isOver()) return;
    if (performance.now() - askedAt > QUICK_MS) quickSide = QUICK_SIDES[1];
    await new Promise((resolve) => setTimeout(resolve, STILL_FOR_MS));
    if (isOver()) return;
    const { size, place } = wholeCanvas(canvas, side);
    const texture = emptyTexture(size, true);
    let top = 0;
    let rows = FEWEST_ROWS;
    while (top < size.height) {
      const startedAt = performance.now();
      drawRows(program, texture, background, canvas, size, place, 1, top, rows);
      if (!(await finished())) return;
      if (isOver()) return gl.deleteTexture(texture);
      top += rows;
      const took = performance.now() - startedAt;
      if (took < STRIP_MS) rows = Math.min(MOST_ROWS, rows * 2);
      else if (took > STRIP_MS * 2) rows = Math.max(FEWEST_ROWS, rows / 2);
    }
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.generateMipmap(gl.TEXTURE_2D);
    free(shown);
    shown = { key, texture, size, isGood: true, area: areaOf(size, place) };
    improving = undefined;
    onImproved?.();
  }

  return {
    prepare,
    /** Whether drawing again after `prepare` would show nothing else. */
    isSettled: (surface: SurfaceName) => programs.has(surface) || missing.has(surface),

    get textureBytes() {
      const bytesOf = (drawn: Drawn | undefined) => (drawn ? Math.round(drawn.size.width * drawn.size.height * 4 * (drawn.isGood ? 4 / 3 : 1)) : 0);
      return bytesOf(shown) + bytesOf(apart);
    },

    /** Draws what `show` needs, in its own render target. `target` is the size of what is drawn to afterwards. */
    update(background: SurfaceBackground, canvas: CanvasSize, place: CanvasPlace, target: CanvasSize, isApart: boolean): void {
      inUse = undefined;
      if (canvas.width <= 0 || canvas.height <= 0) return;
      const { surface, centimeter, angle } = background;
      const program = programs.get(surface);
      if (!program) {
        if (onImproved && !missing.has(surface)) prepare(surface).then(onImproved, (error) => console.warn("The surface was not drawn:", error));
        return;
      }
      const key = [surface, centimeter, angle, canvas.width, canvas.height].join();
      if (shown?.key === key) inUse = shown;
      if (!onImproved || isApart) {
        if (inUse?.isGood) return;
        free(apart);
        const texture = drawAll(program, background, canvas, target, place, place.scale * centimeter < FINE_PIXELS_PER_CENTIMETER ? 4 : 1);
        inUse = apart = { key, texture, size: target, isGood: false, area: areaOf(target, place) };
        return;
      }
      apart = free(apart);
      if (!inUse) {
        free(shown);
        const { size, place: whole } = wholeCanvas(canvas, quickSide);
        inUse = shown = { key, texture: drawAll(program, background, canvas, size, whole, 1), size, isGood: false, area: areaOf(size, whole) };
      }
      const side = Math.max(canvas.width, canvas.height) * place.scale > SMALL_CANVAS_PX ? LARGE_SIDE : SMALL_SIDE;
      if (inUse.isGood && Math.max(inUse.size.width, inUse.size.height) >= side) improving = undefined;
      else if (improving !== `${key} ${side}`) void improve(program, background, canvas, key, side);
    },

    /** Binds what `update` drew and returns where it is. Undefined while there is only the color. */
    show(): Drawn["area"] | undefined {
      if (!inUse) return undefined;
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, inUse.texture);
      return inUse.area;
    },

    /** Frees the drawings and keeps the programs. */
    release(): void {
      shown = free(shown);
      apart = free(apart);
      inUse = improving = undefined;
    },

    /** For when the context was lost. A new one takes its place. */
    stop(): void {
      hasStopped = true;
    },

    dispose(): void {
      this.release();
      hasStopped = true;
      for (const { program } of programs.values()) gl.deleteProgram(program);
    },
  };
}

/** Darker colors would leave nothing of the surface to see. */
const DARKEST = 0.008;
const linear = (value: number): number => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);

/** What each part of linear light is multiplied by for the surface to get its color. */
export function surfaceTint({ surface, color }: SurfaceBackground): [number, number, number] {
  const usual = surfaceColors[surface];
  const tint = (i: 0 | 1 | 2) => Math.max(DARKEST, linear(color[i])) / Math.max(DARKEST, linear(usual[i]));
  return [tint(0), tint(1), tint(2)];
}
