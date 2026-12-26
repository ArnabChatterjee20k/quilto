import type { Color } from "@quilto/engine";
import { BACKGROUND_VERTEX_SHADER } from "./background-shaders.ts";

/** Starts building without waiting. `check` waits, and throws with the browser's messages when the shaders don't build. */
export function startProgram(gl: WebGL2RenderingContext, vertexShader: string, fragmentShader: string) {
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

export interface ProgramWithUniforms {
  readonly program: WebGLProgram;
  /** Waits for the program the first time. */
  use(): void;
  /** Call it after `use`. */
  uniform(name: string): WebGLUniformLocation | null;
}

/** Drawing something nobody sees with a program, once it is linked. */
export interface WarmUp {
  readonly program: WebGLProgram;
  draw(): void;
}

/** Into a pixel of its own. On the element, even behind a scissor, the browser would show an empty canvas until the next frame. */
export const outside = (gl: WebGL2RenderingContext, draw: () => void) => (): void => {
  const [framebuffer, pixel] = [gl.createFramebuffer(), gl.createRenderbuffer()];
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.bindRenderbuffer(gl.RENDERBUFFER, pixel);
  gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, 1, 1);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, pixel);
  gl.viewport(0, 0, 1, 1);
  gl.disable(gl.SCISSOR_TEST);
  draw();
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.deleteFramebuffer(framebuffer);
  gl.deleteRenderbuffer(pixel);
};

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
