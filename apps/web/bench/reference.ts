import type { Page } from "@playwright/test";

/**
 * The same work in every run and every version of Quilto. GitHub's machines differ up to two times, so what Quilto takes is
 * compared with what this takes on the same machine. A change here makes the limits in run.ts wrong: measure them again then.
 */

/** Draws this many pictures of a photo's size into a canvas as large as the collage, so many times. */
export async function drawReference(page: Page, frames: number): Promise<void> {
  await page.evaluate(async (frames) => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 1130, height: 850 });
    document.body.replaceChildren(canvas);
    const gl = canvas.getContext("webgl2", { antialias: false })!;
    const shaderOf = (type: number, code: string) => {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, `#version 300 es\nprecision highp float;\n${code}`);
      gl.compileShader(shader);
      return shader;
    };
    const program = gl.createProgram();
    gl.attachShader(program, shaderOf(gl.VERTEX_SHADER, `uniform float turn; out vec2 at; flat out vec2 size;
      void main() {
        vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1), cell = vec2(gl_InstanceID % 40, gl_InstanceID / 40);
        at = corner; size = vec2(28.25, 34.0);
        gl_Position = vec4((cell + corner * 0.94 + 0.02 * turn) / vec2(20.0, 12.5) - 1.0, 0, 1);
      }`));
    gl.attachShader(program, shaderOf(gl.FRAGMENT_SHADER, `uniform sampler2D photo; in vec2 at; flat in vec2 size; out vec4 color;
      void main() {
        vec2 away = abs(at - 0.5) * size - size * 0.5 + 6.0;
        float outside = length(max(away, 0.0)) + min(max(away.x, away.y), 0.0) - 6.0;
        float coverage = clamp(0.5 - outside / max(fwidth(outside), 1e-4), 0.0, 1.0);
        vec3 light = pow(texture(photo, at).rgb, vec3(2.2)) * (0.9 + 0.1 * smoothstep(0.0, 1.0, at.y));
        color = vec4(pow(light, vec3(1.0 / 2.2)), 1) * coverage;
      }`));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program)!);
    gl.useProgram(program);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    const pixels = Uint8Array.from({ length: 256 * 256 * 4 }, (_, i) => (i * 7919) >> 5);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 256, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const turn = gl.getUniformLocation(program, "turn");
    for (let i = 0; i < frames; i++) {
      gl.uniform1f(turn, Math.sin(i / 10));
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, 1000);
      await new Promise(requestAnimationFrame);
    }
  }, frames);
}

/** How long the page calculates for something fixed: the median of many, without the first ones. */
export function calculateReference(page: Page): Promise<number> {
  return page.evaluate(() => {
    const once = () => {
      const started = performance.now(), sizes = Float64Array.from({ length: 20_000 }, (_, i) => 1 + ((i * 7919) % 1000) / 1000);
      const places = new Map<number, { x: number; y: number }>();
      let [x, y] = [0, 0];
      for (const [i, size] of sizes.entries()) {
        x += size;
        if (x > 100) [x, y] = [0, y + Math.sqrt(size)];
        places.set(i, { x, y });
      }
      const sorted = [...places.values()].sort((one, other) => one.x - other.x || one.y - other.y);
      return [performance.now() - started, sorted.length] as const;
    };
    return Array.from({ length: 40 }, once).slice(10).map(([ms]) => ms).sort((a, b) => a - b)[15]!;
  });
}
