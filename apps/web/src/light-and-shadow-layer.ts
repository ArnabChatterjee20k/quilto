import { wholeCanvas } from "@quilto/engine";
import type { Collage, View } from "@quilto/engine";
import { createTexture, startProgram } from "@quilto/renderer";
import { GAMMA, levelsAt, onSheet, repeats, shadeColors } from "./light-and-shadow.ts";
import type { LightAndShadow, ShadeSheet } from "./light-and-shadow.ts";
import { isFinal, loadShade, loadSmallShade, shadeSheet } from "./later-shades.ts";

/** So long after a change is on screen, a movement is over. */
const REST_MS = 250;
/** While something moves, it is drawn with so many of the pixels across, and as many down. Laying it over the page takes its own time. */
const PART_IN_MOTION = 0.5;

/** Light and shadow on screen, over everything of the collage. */
export interface LightAndShadowLayer {
  /** Call it in every frame. It draws only what has changed. `isClear` is for a clear background: then the photos have to be drawn in the same frame. */
  show(light: LightAndShadow | undefined, collage: Collage, view: View, isClear: boolean): void;
}

const VERTEX = `#version 300 es
void main() {
  gl_Position = vec4(vec2((gl_VertexID << 1) & 2, gl_VertexID & 2) * 2.0 - 1.0, 0.0, 1.0);
}`;

/** The page lays it over the collage with "hard-light": half gray changes nothing, darker multiplies and lighter adds light. */
const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D sharper, softer, below0, below1, below2;
uniform float softness, height;
uniform bool seesThrough, isColored;
uniform vec4 area; // left, top, width and height of the collage
uniform vec4 turned;
uniform vec2 start;
uniform vec3 light, shade, sun;
out vec4 color;
void main() {
  vec2 pixel = vec2(gl_FragCoord.x, height - gl_FragCoord.y);
  vec2 at = (pixel - area.xy) / area.zw;
  vec2 place = turned.xy * at.x + turned.zw * at.y + start;
  vec3 covered = mix(texture(sharper, place).rgb, texture(softer, place).rgb, softness);
  if (!isColored) covered = covered.rrr;
  vec3 bright = pow((1.0 - covered) * light + covered * shade, vec3(${GAMMA})) + sun * (1.0 - covered);
  float grain = fract(52.9829189 * fract(dot(floor(pixel) + 0.5, vec2(0.06711056, 0.00583715)))) - 0.5;
  float seen = 1.0;
  if (seesThrough) {
    ivec2 point = ivec2(pixel);
    seen = 1.0 - (1.0 - texelFetch(below0, point, 0).a) * (1.0 - texelFetch(below1, point, 0).a) * (1.0 - texelFetch(below2, point, 0).a);
  }
  color = vec4(clamp(bright * 0.5 + grain / 255.0, 0.0, 1.0) * seen, seen);
}`;

/** `below` are the canvases under it, first the one with the photos. */
export function createLightAndShadowLayer(canvas: HTMLCanvasElement, below: readonly [HTMLCanvasElement, HTMLCanvasElement, HTMLCanvasElement], requestFrame: () => void): LightAndShadowLayer {
  let drawing: ReturnType<typeof startDrawing> | undefined;
  let drawnFor = "";
  let drawnPart = 1;
  let isResting = true;
  let isMoving = false;
  let restFrame = 0;
  let restTimer: ReturnType<typeof setTimeout> | undefined;

  /** Sharp again once nothing has changed for a while. The first change of a movement is drawn sharply, too. */
  function noteChange(): void {
    isMoving = !isResting;
    isResting = false;
    clearTimeout(restTimer);
    cancelAnimationFrame(restFrame);
    restFrame = requestAnimationFrame(() => { // On a slow computer the change itself takes long to get on screen. That is no rest.
      restTimer = setTimeout(() => {
        isResting = true;
        if (!isMoving) return;
        isMoving = false;
        requestFrame();
      }, REST_MS);
    });
  }

  /** Cuts it along the edges of the collage. The shader could only do that along its own pixels, which are larger in motion. */
  function cut(collage: Collage, view: View): void {
    const { width, height } = wholeCanvas(collage), { x, y } = collage.within ?? { x: 0, y: 0 };
    const left = view.offsetX - x * view.scale, top = view.offsetY - y * view.scale;
    // A pixel belongs to the collage when its middle does, as for the photos.
    const [from, to] = [{ x: left, y: top }, { x: left + width * view.scale, y: top + height * view.scale }].map(({ x, y }) => [x, y].map((at) => Math.round(at * devicePixelRatio) / devicePixelRatio)) as [number[], number[]];
    canvas.style.clipPath = `polygon(${from[0]}px ${from[1]}px, ${to[0]}px ${from[1]}px, ${to[0]}px ${to[1]}px, ${from[0]}px ${to[1]}px)`;
  }

  function startDrawing(gl: WebGL2RenderingContext) {
    const { program, check } = startProgram(gl, VERTEX, FRAGMENT);
    check();
    const levels = [0, 1].map((unit) => createTexture(gl, unit, gl.LINEAR)), layers = [2, 3, 4].map((unit) => createTexture(gl, unit, gl.NEAREST));
    const uniform = (name: string) => gl.getUniformLocation(program, name);
    gl.useProgram(program);
    ["sharper", "softer", "below0", "below1", "below2"].forEach((name, unit) => gl.uniform1i(uniform(name), unit));
    const places = { softness: uniform("softness"), height: uniform("height"), seesThrough: uniform("seesThrough"), isColored: uniform("isColored"), light: uniform("light"), area: uniform("area"), turned: uniform("turned"), start: uniform("start"), shade: uniform("shade"), sun: uniform("sun") };
    let held: readonly [ShadeSheet, number, number] | undefined;
    return {
      draw(light: LightAndShadow, sheet: ShadeSheet, collage: Collage, view: View, seesThrough: boolean) {
        const [first, second, softness] = levelsAt(light.softness);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        if (held?.[0] !== sheet || held[1] !== first || held[2] !== second) {
          [first, second].forEach((level, unit) => {
            gl.activeTexture(gl.TEXTURE0 + unit);
            gl.bindTexture(gl.TEXTURE_2D, levels[unit]!);
            gl.texImage2D(gl.TEXTURE_2D, 0, sheet.isColored ? gl.RGB8 : gl.R8, sheet.side, sheet.side, 0, sheet.isColored ? gl.RGB : gl.RED, gl.UNSIGNED_BYTE, sheet.levels[level]!);
            for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, side, repeats(light.kind) ? gl.MIRRORED_REPEAT : gl.CLAMP_TO_EDGE);
          });
          held = [sheet, first, second];
        }
        if (seesThrough) below.forEach((layer, i) => {
          gl.activeTexture(gl.TEXTURE2 + i);
          gl.bindTexture(gl.TEXTURE_2D, layers[i]!);
          if (layer.hidden || layer.width === 0) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
          else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, layer);
        });
        const whole = wholeCanvas(collage), colors = shadeColors(light);
        const [a, b, c, d, e, f] = onSheet(light, whole);
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.uniform1f(places.softness, softness);
        gl.uniform1f(places.height, canvas.height);
        gl.uniform1i(places.seesThrough, Number(seesThrough));
        // The canvas is stretched over the one of the photos, so what lies on a pixel there has to be on it here, too.
        const [across, down] = [canvas.width / below[0].width, canvas.height / below[0].height].map((part) => part * devicePixelRatio) as [number, number];
        // The view is that of the collage inside of a frame.
        gl.uniform4f(places.area, (view.offsetX - (collage.within?.x ?? 0) * view.scale) * across, (view.offsetY - (collage.within?.y ?? 0) * view.scale) * down, whole.width * view.scale * across, whole.height * view.scale * down);
        gl.uniform4f(places.turned, a, b, c, d);
        gl.uniform2f(places.start, e, f);
        gl.uniform1i(places.isColored, Number(sheet.isColored ?? false));
        gl.uniform3fv(places.light, colors.light);
        gl.uniform3fv(places.shade, colors.shade);
        gl.uniform3fv(places.sun, colors.sun);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      },
    };
  }

  function forget(): void {
    drawing = undefined;
    drawnFor = "";
  }
  canvas.addEventListener("webglcontextlost", (event) => {
    event.preventDefault(); // Else it never comes back.
    forget();
  });
  canvas.addEventListener("webglcontextrestored", requestFrame);

  return {
    show(light, collage, view, isClear) {
      const sheet = light && shadeSheet(light.kind);
      if (light && !(sheet && isFinal(sheet))) {
        // Each is asked for once at a time, and after a problem again in the next frame.
        if (!sheet) loadSmallShade(light.kind).catch(() => undefined);
        loadShade(light.kind).catch(() => undefined);
      }
      canvas.hidden = !sheet;
      if (!light || !sheet) {
        if (!light && canvas.width > 0) canvas.width = canvas.height = 0; // Frees its memory.
        drawnFor = "";
        return;
      }
      const [{ width, height }] = below;
      const next = JSON.stringify([light, sheet.side, wholeCanvas(collage), collage.within, view.scale, view.offsetX, view.offsetY, width, height, devicePixelRatio]);
      if (next !== drawnFor) noteChange();
      const part = isMoving && !isClear ? PART_IN_MOTION : 1; // On a clear background it is cut along the pixels of the photos.
      if (next === drawnFor && part === drawnPart && !isClear) return;
      const gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, depth: false });
      if (!gl || gl.isContextLost()) return void (canvas.hidden = true);
      const [across, down] = [Math.ceil(width * part), Math.ceil(height * part)];
      if (canvas.width !== across) canvas.width = across;
      if (canvas.height !== down) canvas.height = down;
      drawing ??= startDrawing(gl);
      drawing.draw(light, sheet, collage, view, isClear);
      cut(collage, view);
      drawnFor = next;
      drawnPart = part;
      canvas.toggleAttribute("data-coarse", !isFinal(sheet) || part < 1); // The fine drawing is still to come.
    },
  };
}
