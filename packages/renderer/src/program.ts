import type { Color } from "@quilto/engine";
import { BACKGROUND_VERTEX_SHADER } from "./background-shaders.ts";

/** Starts building without waiting. `check` waits, and throws with the browser's messages when the shaders don't build. */
function startProgram(gl: WebGL2RenderingContext, vertexShader: string, fragmentShader: string) {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vertexShader], [gl.FRAGMENT_SHADER, fragmentShader]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader); // freed together with the program
  }
  gl.linkProgram(program);
  return {
    program,
    check(): void {
      if (gl.getProgramParameter(program, gl.LINK_STATUS) || gl.isContextLost()) return; // quiet while the context is lost
      const shaderLogs = (gl.getAttachedShaders(program) ?? []).map((shader) => gl.getShaderInfoLog(shader));
      throw new Error(`Shaders failed to build: ${[gl.getProgramInfoLog(program), ...shaderLogs].join("\n")}`);
    },
  };
}

export function buildProgram(gl: WebGL2RenderingContext, vertexShader: string, fragmentShader: string): WebGLProgram {
  const { program, check } = startProgram(gl, vertexShader, fragmentShader);
  check();
  return program;
}

export interface ProgramWithUniforms {
  readonly program: WebGLProgram;
  /** Waits for the program the first time. */
  use(): void;
  /** Call it after `use`. */
  uniform(name: string): WebGLUniformLocation | null;
}

/** A program that draws one triangle over the whole target. */
export function startBackgroundProgram(gl: WebGL2RenderingContext, fragmentShader: string): ProgramWithUniforms {
  const { program, check } = startProgram(gl, BACKGROUND_VERTEX_SHADER, fragmentShader);
  const locations = new Map<string, WebGLUniformLocation | null>();
  let isChecked = false;
  return {
    program,
    use() {
      if (!isChecked) check();
      isChecked = true;
      gl.useProgram(program);
    },
    uniform(name) {
      if (!locations.has(name)) locations.set(name, gl.getUniformLocation(program, name));
      return locations.get(name)!;
    },
  };
}

export function createTexture(gl: WebGL2RenderingContext, unit: number, filter: number): WebGLTexture {
  const texture = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return texture;
}

export function premultiplied([red, green, blue, alpha]: Color): [number, number, number, number] {
  return [red * alpha, green * alpha, blue * alpha, alpha];
}
