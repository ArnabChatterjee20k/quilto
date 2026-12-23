import type { Color } from "@quilto/engine";

/** Throws with the browser's messages when the shaders don't build. Quiet while the context is lost. */
export function buildProgram(gl: WebGL2RenderingContext, vertexShader: string, fragmentShader: string): WebGLProgram {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vertexShader], [gl.FRAGMENT_SHADER, fragmentShader]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader); // freed together with the program
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
    const shaderLogs = (gl.getAttachedShaders(program) ?? []).map((shader) => gl.getShaderInfoLog(shader));
    throw new Error(`Shaders failed to build: ${[gl.getProgramInfoLog(program), ...shaderLogs].join("\n")}`);
  }
  return program;
}

export function premultiplied([red, green, blue, alpha]: Color): [number, number, number, number] {
  return [red * alpha, green * alpha, blue * alpha, alpha];
}
