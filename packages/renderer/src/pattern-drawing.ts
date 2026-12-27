import { drawnPatterns, isLaterPattern, type TopPattern, type CanvasSize, type DrawnPattern, type LaterPattern, type PatternDrawings, type PatternOnTop, type PatternPart } from "@quilto/engine";
import type { CanvasPlace } from "./background-drawing.ts";
import { MEASURED_SIDE, MEASURING_FRAGMENT_SHADER, patternFragmentShader } from "./pattern-shaders.ts";
import { createTexture, outside, startBackgroundProgram, type ProgramWithUniforms, type WarmUp } from "./program.ts";
import { turnOf } from "./turn.ts";

type FilePattern = DrawnPattern | LaterPattern;

let drawings: PatternDrawings | undefined;

/** For every renderer of this page or worker. They come from a file of their own, and until then nothing of a drawn pattern shows. */
export function givePatternDrawings(given: PatternDrawings): void {
  drawings = given;
}

export const needsDrawings = <Chosen extends Pick<PatternOnTop, "pattern">>(onTop: Chosen): onTop is Chosen & { readonly pattern: FilePattern } => isLaterPattern(onTop.pattern) || (drawnPatterns as readonly string[]).includes(onTop.pattern);

export type PatternDrawing = ReturnType<typeof createPatternDrawing>;

/** Draws patterns over a background, with one texture unit. Drawings are measured by the graphics once, and then drawn at any size with sharp edges. */
export function createPatternDrawing(gl: WebGL2RenderingContext, unit: number) {
  const vertexArray = gl.createVertexArray();
  const programs = new Map<TopPattern, ProgramWithUniforms>();
  const built = new Set<TopPattern>();
  let measuring: ProgramWithUniforms | undefined;
  const measured = new Map<FilePattern, { readonly texture: WebGLTexture; readonly count: number }>();
  /** Without them, distances are kept in bytes, which is less exact. */
  const hasFloats = Boolean(gl.getExtension("EXT_color_buffer_float") ?? gl.getExtension("EXT_color_buffer_half_float"));
  function programFor(pattern: TopPattern): ProgramWithUniforms {
    let program = programs.get(pattern);
    if (!program) programs.set(pattern, program = startBackgroundProgram(gl, patternFragmentShader(pattern, drawings?.shaders[pattern as LaterPattern])));
    return program;
  }
  const setHowKept = ({ uniform }: ProgramWithUniforms) => gl.uniform2fv(uniform("howKept"), hasFloats ? [1, 0] : [2.5, 0.4]);

  function isReady(onTop: PatternOnTop): boolean {
    return built.has(onTop.pattern) && (!needsDrawings(onTop) || measured.has(onTop.pattern) || drawings?.[onTop.pattern].length === 0);
  }

  /** One drawing after the other, so that each can wait for the graphics. */
  function measuringSteps(pattern: FilePattern, all: readonly (readonly PatternPart[])[]): WarmUp[] {
    const program = (measuring ??= startBackgroundProgram(gl, MEASURING_FRAGMENT_SHADER));
    let texture: WebGLTexture;
    return all.map((parts, layer) => ({
      program: program.program,
      draw() {
        if (layer === 0) {
          texture = gl.createTexture();
          gl.activeTexture(gl.TEXTURE0 + unit);
          gl.bindTexture(gl.TEXTURE_2D_ARRAY, texture);
          gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, hasFloats ? gl.RGBA16F : gl.RGBA8, MEASURED_SIDE, MEASURED_SIDE, all.length);
          for (const filter of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, filter, gl.LINEAR);
          for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, side, gl.CLAMP_TO_EDGE);
        }
        const pieces = piecesOf(parts);
        const piecesTexture = createTexture(gl, unit, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST); // Numbers like these can't be mixed, and would all read as 0.
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, pieces.length / 8, 2, 0, gl.RGBA, gl.FLOAT, pieces);
        const framebuffer = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
        gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, texture, 0, layer);
        gl.viewport(0, 0, MEASURED_SIDE, MEASURED_SIDE);
        gl.disable(gl.SCISSOR_TEST);
        gl.disable(gl.BLEND);
        program.use();
        gl.bindVertexArray(vertexArray);
        gl.uniform1i(program.uniform("pieces"), unit);
        gl.uniform1i(program.uniform("count"), pieces.length / 8);
        setHowKept(program);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.deleteFramebuffer(framebuffer);
        gl.deleteTexture(piecesTexture);
        if (layer === all.length - 1) measured.set(pattern, { texture, count: all.length });
      },
    }));
  }

  const drawing = {
    /** Whether `prepare` has something to do before the pattern can be drawn. Not while its drawings are missing. */
    canPrepare: (onTop: PatternOnTop) => !isReady(onTop) && (!needsDrawings(onTop) || drawings !== undefined),
    isReady,

    get textureBytes() {
      return [...measured.values()].reduce((sum, { count }) => sum + count * MEASURED_SIDE * MEASURED_SIDE * (hasFloats ? 8 : 4), 0);
    },

    warmUps(onTop: PatternOnTop): WarmUp[] {
      const { program } = programFor(onTop.pattern);
      const steps: WarmUp[] = built.has(onTop.pattern) ? [] : [{
        program,
        draw: outside(gl, () => {
          built.add(onTop.pattern);
          paint(onTop, { width: 1, height: 1 }, { scale: 1, offsetX: 0, offsetY: 0 }, 1);
        }),
      }];
      return needsDrawings(onTop) && !measured.has(onTop.pattern) && drawings ? [...steps, ...measuringSteps(onTop.pattern, drawings[onTop.pattern])] : steps;
    },

    /** Over what the scissored part of the element shows. Only once it is ready. */
    draw: paint,

    dispose(): void {
      for (const { texture } of measured.values()) gl.deleteTexture(texture);
      for (const program of [...programs.values(), measuring]) if (program) gl.deleteProgram(program.program);
      gl.deleteVertexArray(vertexArray);
    },
  };

  function paint(onTop: PatternOnTop, canvas: CanvasSize, { scale, offsetX, offsetY }: CanvasPlace, elementHeightPx: number): void {
    const program = programFor(onTop.pattern);
    const { uniform } = program;
    const drawn = needsDrawings(onTop) ? measured.get(onTop.pattern) : undefined;
    program.use();
    gl.bindVertexArray(vertexArray);
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, drawn?.texture ?? null);
    gl.uniform1i(uniform("drawings"), unit);
    gl.uniform1f(uniform("drawingCount"), drawn?.count ?? 1);
    setHowKept(program);
    gl.uniform1f(uniform("elementHeightPx"), elementHeightPx);
    gl.uniform3f(uniform("viewPx"), scale, offsetX, offsetY);
    gl.uniform2f(uniform("canvasSize"), canvas.width, canvas.height);
    gl.uniform3fv(uniform("colors"), [0, 1, 2].flatMap((i) => onTop.colors[i % onTop.colors.length]!.slice(0, 3)));
    gl.uniform1f(uniform("strength"), onTop.strength);
    gl.uniform1f(uniform("spacing"), onTop.spacing);
    gl.uniform2fv(uniform("patternTurn"), turnOf(onTop.angle));
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.BLEND);
  }
  return drawing;
}

/**
 * The straight pieces of all parts, for the measuring shader: first where each starts and ends, then, in a second row, half its width at
 * the start, how much that grows per hundredth, how much of the line comes before, and what the part is. The last side of an area has 1 for its width.
 */
export function piecesOf(parts: readonly PatternPart[]): Float32Array<ArrayBuffer> {
  const [places, looks]: [number[], number[]] = [[], []];
  for (const [what, from, to, ...points] of parts as readonly (readonly [number, number, number, ...number[]])[]) {
    if (what >= 2) {
      for (let i = 0; i < points.length; i += 2) {
        places.push(points[i]!, points[i + 1]!, points[(i + 2) % points.length]!, points[(i + 3) % points.length]!);
        looks.push(i + 2 >= points.length ? 1 : 0, 0, 0, what);
      }
      continue;
    }
    const lengths = Array.from({ length: points.length / 2 - 1 }, (_, i) => Math.hypot(points[i * 2 + 2]! - points[i * 2]!, points[i * 2 + 3]! - points[i * 2 + 1]!));
    const growing = (to - from) / 2 / (lengths.reduce((sum, length) => sum + length, 0) || 1);
    let before = 0;
    lengths.forEach((length, i) => {
      places.push(...points.slice(i * 2, i * 2 + 4));
      looks.push(from / 2 + growing * before, growing, before, what);
      before += length;
    });
  }
  return new Float32Array([...places, ...looks]);
}
