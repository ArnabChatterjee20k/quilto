import type { CanvasSize, Color } from "@quilto/engine";
import type { PictureBackground } from "./background-drawing.ts";
import { BLUR_FRAGMENT_SHADER, ENLARGE_FRAGMENT_SHADER, MOST_BLUR_PAIRS, PICTURE_FRAGMENT_SHADER, SEE_THROUGH_FRAGMENT_SHADER } from "./background-shaders.ts";
import { createTexture, premultiplied, startBackgroundProgram, type ProgramWithUniforms, type WarmUp } from "./program.ts";

/** The least deviation, in texels, to work out a blur at. Below it the texels would show. */
const BLUR_TEXELS = 1.2;
/** The first halving saves most of the work of a light blur, so it comes a little earlier. */
const LEAST_HALVED = 2.1;
/** Longest side of the canvas in the linear picture. Strong blurs start from half of it. */
const LINEAR_SIDE = 1408;
/** Texels of the picture averaged along each side of a pixel. When shrinking more, a smaller version of the picture is averaged. */
const MOST_TEXELS_AVERAGED = 6;
/** Longest side of the finished blur when it was worked out on less. */
const ENLARGED_SIDE = 1024;
const SMALLEST_ENLARGED_SIDE = 256;
/** The smallest version is 64 times smaller, enough for blur 1. */
const LINEAR_MIP_LEVELS = 7;
/** Texels around the canvas in the small copy, for the filters to continue with. */
const SMALL_BORDER = 2;

const CLEAR: Color = [0, 0, 0, 0];

/**
 * Works out the blur of a background picture once, for drawing in every frame. Three steps, from most to least work saved:
 * the picture becomes linear light once, with smaller versions; a small one is blurred for each strength; and if that is
 * very small it is enlarged smoothly. `setPictureUniforms` returns the size of a picture texel in canvas pixels.
 */
export function createBackgroundBlur(
  gl: WebGL2RenderingContext,
  { pictureUnit, blurredUnit, sourceUnit, linearUnit }: Readonly<Record<"pictureUnit" | "blurredUnit" | "sourceUnit" | "linearUnit", number>>,
  setPictureUniforms: (program: ProgramWithUniforms, background: PictureBackground, canvas: CanvasSize) => number,
) {
  let programs: ReturnType<typeof startPrograms> | undefined;
  let linearPicture: {
    readonly texture: WebGLTexture; readonly key: string; readonly bytes: number; readonly side: number;
    /** The color the picture was put over. Undefined for an opaque picture, which gets its color after the blur. */
    readonly color: string | undefined;
    /** The canvas in it, and all of it. */
    readonly inside: CanvasSize; readonly size: CanvasSize; readonly border: number;
    /** How much shrinking the picture into it blurred, in its own squared texels. */
    readonly variance: number;
  } | undefined;
  /** Asks whether any of the picture is see-through. The answer comes after a frame or so. */
  let seeThroughQuery: WebGLQuery | undefined;
  let isKnownOpaque = false;
  let blurred: {
    readonly texture: WebGLTexture; readonly key: string; readonly color: string; readonly bytes: number;
    /** Scale and start of a canvas pixel in the texture. */
    readonly area: readonly [number, number, number, number];
  } | undefined;

  /** What the programs draw to. Half floats keep dark blurred pictures free of steps. */
  function formats() {
    const hasFloats = gl.getExtension("EXT_color_buffer_float") ?? gl.getExtension("EXT_color_buffer_half_float");
    // Both hold linear light: the GPU converts the second one when it reads, averages and writes.
    return { hasFloats, workingFormat: hasFloats ? gl.RGBA16F : gl.SRGB8_ALPHA8, finalFormat: hasFloats ? gl.RGBA16F : gl.RGBA8 };
  }

  function startPrograms() {
    return {
      compose: startBackgroundProgram(gl, PICTURE_FRAGMENT_SHADER),
      blur: startBackgroundProgram(gl, BLUR_FRAGMENT_SHADER),
      enlarge: startBackgroundProgram(gl, ENLARGE_FRAGMENT_SHADER),
      seeThrough: startBackgroundProgram(gl, SEE_THROUGH_FRAGMENT_SHADER),
    };
  }

  function releaseBlurred(): void {
    if (blurred) gl.deleteTexture(blurred.texture);
    blurred = undefined;
  }

  function releaseLinearPicture(): void {
    if (linearPicture) gl.deleteTexture(linearPicture.texture);
    linearPicture = undefined;
  }

  /** Fills a new texture with one draw. */
  function drawTexture(
    program: ProgramWithUniforms, unit: number, format: number, { width, height }: CanvasSize, filter: number, mipLevels = 1,
  ): WebGLTexture {
    const texture = createTexture(gl, unit, filter);
    gl.texStorage2D(gl.TEXTURE_2D, mipLevels, format, width, height);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    gl.viewport(0, 0, width, height);
    program.use();
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return texture;
  }

  function askIfSeeThrough({ width, height }: CanvasSize): void {
    const { seeThrough } = programs!;
    // Averages of 4 x 4 texels are enough to find anything that can be seen through. Where a side isn't even, halving it
    // gives some texels nearly no weight.
    const level = [2, 1].find((level) => width % 2 ** level === 0 && height % 2 ** level === 0) ?? 0;
    const size = { width: Math.max(1, width >> level), height: Math.max(1, height >> level) };
    seeThrough.use();
    gl.uniform1i(seeThrough.uniform("picture"), pictureUnit);
    gl.uniform1i(seeThrough.uniform("pictureLevel"), level);
    seeThroughQuery = gl.createQuery();
    gl.beginQuery(gl.ANY_SAMPLES_PASSED, seeThroughQuery);
    gl.deleteTexture(drawTexture(seeThrough, sourceUnit, gl.RGBA8, size, gl.NEAREST));
    gl.endQuery(gl.ANY_SAMPLES_PASSED);
  }

  function isOpaque(): boolean {
    if (seeThroughQuery && gl.getQueryParameter(seeThroughQuery, gl.QUERY_RESULT_AVAILABLE)) {
      isKnownOpaque = !gl.getQueryParameter(seeThroughQuery, gl.QUERY_RESULT);
      gl.deleteQuery(seeThroughQuery);
      seeThroughQuery = undefined;
    }
    return isKnownOpaque;
  }

  /** The picture as linear light, so that changing the blur doesn't start from the picture again. */
  function updateLinearPicture(background: PictureBackground, canvas: CanvasSize, side: number, workingFormat: number): NonNullable<typeof linearPicture> {
    const fit = background.kind === "image" ? background.fit : "cover";
    const key = JSON.stringify([fit, canvas.width, canvas.height]);
    const color = String(background.color);
    if (linearPicture?.key === key && linearPicture.side >= side && (linearPicture.color ?? color) === color) return linearPicture;
    releaseLinearPicture();
    const isColorAdded = isOpaque();
    const inside = fitInside(canvas, side);
    const { compose } = programs!;
    // Every smaller version has whole texels, and at least one of border.
    const border = 2 ** (LINEAR_MIP_LEVELS - 1);
    const whole = (length: number) => Math.ceil((length + border * 2) / border) * border;
    const size = { width: whole(inside.width), height: whole(inside.height) };
    compose.use();
    gl.uniform1i(compose.uniform("picture"), pictureUnit);
    gl.uniform2f(compose.uniform("canvasSize"), canvas.width, canvas.height);
    gl.uniform2f(compose.uniform("canvasPx"), inside.width, inside.height);
    gl.uniform1f(compose.uniform("borderPx"), border);
    const pictureTexel = setPictureUniforms(compose, isColorAdded ? { ...background, color: CLEAR } : background, canvas);
    const texelsPerPx = canvas.width / inside.width / pictureTexel;
    const pictureLevel = Math.max(0, Math.ceil(Math.log2(texelsPerPx / MOST_TEXELS_AVERAGED)));
    gl.uniform1i(compose.uniform("pictureLevel"), pictureLevel);
    const texture = drawTexture(compose, linearUnit, workingFormat, size, gl.LINEAR_MIPMAP_NEAREST, LINEAR_MIP_LEVELS);
    gl.generateMipmap(gl.TEXTURE_2D);
    // Averaging over a square blurs by 1/12 of its area.
    const variance = texelsPerPx > 1.01 ? (1 + (2 ** pictureLevel / texelsPerPx) ** 2) / 12 : 0;
    linearPicture = { texture, key, color: isColorAdded ? undefined : color, side, inside, size, border, variance, bytes: Math.round(size.width * size.height * (workingFormat === gl.RGBA16F ? 8 : 4) * 4 / 3) };
    return linearPicture;
  }

  /** Blurs on a small copy of the canvas, once for each change of picture, color, blur or canvas. */
  function update(background: PictureBackground, canvas: CanvasSize, pictureTexels: CanvasSize): void {
    const fit = background.kind === "image" ? background.fit : "cover";
    const key = JSON.stringify([fit, background.blur, canvas.width, canvas.height]);
    const color = String(background.color);
    if (blurred?.key === key && (blurred.color === color || (fit !== "contain" && isOpaque()))) return;
    releaseBlurred();
    const { blur, enlarge } = (programs ??= startPrograms());
    // Asking about a program waits for everything drawn before, so ask about all of them first.
    for (const program of Object.values(programs)) program.use();
    const { hasFloats, workingFormat, finalFormat } = formats();
    const deviation = background.blur * 0.1 * Math.min(canvas.width, canvas.height);

    const framebuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.BLEND);
    if (!linearPicture) askIfSeeThrough(pictureTexels);
    // The smallest copy that leaves room for the blur of the filters. Halving keeps each strength on the same texels,
    // whether the linear picture is still the large one or not.
    const longest = Math.max(canvas.width, canvas.height);
    const side = Math.min(LINEAR_SIDE, longest);
    const deviationTexels = deviation * side / longest;
    const halvings = deviationTexels < LEAST_HALVED ? 0 : Math.max(1, Math.floor(Math.log2(deviationTexels / BLUR_TEXELS)));
    const linear = updateLinearPicture(background, canvas, halvings > 0 ? side / 2 : side, workingFormat);
    const level = Math.min(LINEAR_MIP_LEVELS - 1, Math.round(halvings - Math.log2(side / linear.side)));
    const colorBehind = premultiplied(linear.color === undefined ? background.color : CLEAR);
    const perTexel = 2 ** level;
    const small = { width: linear.inside.width / perTexel, height: linear.inside.height / perTexel };
    const smallSize = { width: Math.ceil(small.width) + SMALL_BORDER * 2, height: Math.ceil(small.height) + SMALL_BORDER * 2 };

    const smallSide = Math.max(small.width, small.height);
    const enlarged = fitInside(canvas, Math.min(ENLARGED_SIDE, Math.max(SMALLEST_ENLARGED_SIDE, smallSide * 2)), 2);
    const isEnlarged = Math.max(enlarged.width, enlarged.height) > smallSide * 1.3;
    const toCanvasX = canvas.width / small.width, toCanvasY = canvas.height / small.height;
    // Shrinking blurs, and so does the last filter: the cubic one, or the GPU's own when drawing.
    const already = (linear.variance + (perTexel ** 2 - 1) / 12) / perTexel ** 2 + (isEnlarged ? 1 / 3 : toCanvasX > 1 ? 1 / 6 : 0);

    function blurAlong(axis: "x" | "y", source: number, target: number): WebGLTexture {
      const isFirst = axis === "x";
      blur.use();
      const [stepX, stepY] = isFirst ? [perTexel / linear.size.width, perTexel / linear.size.height] : [1 / smallSize.width, 1 / smallSize.height];
      const start = isFirst ? linear.border / perTexel - SMALL_BORDER : 0;
      gl.uniform1i(blur.uniform("source"), source);
      gl.uniform4f(blur.uniform("toSource"), stepX, stepY, start * stepX, start * stepY);
      gl.uniform1f(blur.uniform("mipLevel"), isFirst ? level : 0);
      gl.uniform2f(blur.uniform("direction"), isFirst ? stepX : 0, isFirst ? 0 : stepY);
      const { middleWeight, pairs } = blurWeights((deviation / (isFirst ? toCanvasX : toCanvasY)) ** 2 - already);
      gl.uniform1f(blur.uniform("middleWeight"), middleWeight);
      gl.uniform1i(blur.uniform("pairCount"), pairs.length);
      if (pairs.length > 0) gl.uniform2fv(blur.uniform("pairs"), pairs.flat());
      const isLast = !isFirst && !isEnlarged;
      gl.uniform4fv(blur.uniform("colorBehind"), colorBehind);
      gl.uniform1i(blur.uniform("isLast"), isLast ? 1 : 0);
      return drawTexture(blur, target, isLast ? finalFormat : workingFormat, smallSize, gl.LINEAR);
    }

    const across = blurAlong("x", linearUnit, sourceUnit);
    let texture = blurAlong("y", sourceUnit, blurredUnit);
    gl.deleteTexture(across);
    let size: CanvasSize = smallSize;
    let area = [1 / toCanvasX / size.width, 1 / toCanvasY / size.height, SMALL_BORDER / size.width, SMALL_BORDER / size.height] as const;
    if (isEnlarged) {
      const small = texture;
      gl.activeTexture(gl.TEXTURE0 + sourceUnit);
      gl.bindTexture(gl.TEXTURE_2D, small);
      size = enlarged;
      // The first and last texel are exactly on the edges of the canvas.
      const canvasPixelsX = canvas.width / (size.width - 1), canvasPixelsY = canvas.height / (size.height - 1);
      const stepX = canvasPixelsX / toCanvasX, stepY = canvasPixelsY / toCanvasY;
      enlarge.use();
      gl.uniform1i(enlarge.uniform("source"), sourceUnit);
      gl.uniform4fv(enlarge.uniform("colorBehind"), colorBehind);
      gl.uniform4f(enlarge.uniform("toSource"), stepX, stepY, SMALL_BORDER - stepX / 2, SMALL_BORDER - stepY / 2);
      texture = drawTexture(enlarge, blurredUnit, finalFormat, size, gl.LINEAR);
      gl.deleteTexture(small);
      area = [1 / canvasPixelsX / size.width, 1 / canvasPixelsY / size.height, 0.5 / size.width, 0.5 / size.height];
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(framebuffer);
    blurred = { texture, key, color, area, bytes: size.width * size.height * (hasFloats ? 8 : 4) };
  }

  function release(): void {
    if (seeThroughQuery) gl.deleteQuery(seeThroughQuery);
    seeThroughQuery = undefined;
    isKnownOpaque = false;
    releaseLinearPicture();
    releaseBlurred();
  }

  return {
    /** Lets the browser build the shaders in the background, so that the first blur doesn't wait for them. */
    start(): void {
      programs ??= startPrograms();
    },
    /** Draws a pixel nobody sees with each program, because a driver only finishes building one when it draws. */
    warmUps(): WarmUp[] {
      const { compose, blur, enlarge, seeThrough } = (programs ??= startPrograms());
      const { workingFormat, finalFormat } = formats();
      return ([[seeThrough, gl.RGBA8], [compose, workingFormat], [blur, workingFormat], [enlarge, finalFormat]] as const).map(([program, format]) => ({
        program: program.program,
        draw() {
          program.use();
          gl.uniform1i(program.uniform("picture") ?? program.uniform("source"), pictureUnit); // One of them has it.
          gl.activeTexture(gl.TEXTURE0 + pictureUnit);
          const before = gl.getParameter(gl.TEXTURE_BINDING_2D) as WebGLTexture | null;
          // Without a picture to read, a driver can build something else.
          const picture = createTexture(gl, pictureUnit, gl.LINEAR_MIPMAP_LINEAR);
          gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 1, 1);
          const framebuffer = gl.createFramebuffer();
          gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
          gl.disable(gl.SCISSOR_TEST);
          gl.disable(gl.BLEND);
          gl.deleteTexture(drawTexture(program, sourceUnit, format, { width: 1, height: 1 }, gl.NEAREST));
          gl.bindFramebuffer(gl.FRAMEBUFFER, null);
          gl.deleteFramebuffer(framebuffer);
          gl.activeTexture(gl.TEXTURE0 + pictureUnit);
          gl.bindTexture(gl.TEXTURE_2D, before);
          gl.deleteTexture(picture);
        },
      }));
    },
    update,
    release,
    get blurred() {
      return blurred;
    },
    get textureBytes() {
      return (linearPicture?.bytes ?? 0) + (blurred?.bytes ?? 0);
    },
    dispose(): void {
      release();
      for (const { program } of Object.values(programs ?? {})) gl.deleteProgram(program);
    },
  };
}

/** The canvas's shape with its longest side at most this, in whole pixels. */
function fitInside({ width, height }: CanvasSize, longestSide: number, least = 1): CanvasSize {
  const scale = Math.min(1, longestSide / Math.max(width, height));
  return { width: Math.max(least, Math.round(width * scale)), height: Math.max(least, Math.round(height * scale)) };
}

/** Reads that blur by a variance in squared texels, up to about 6: the middle one, and pairs beside it with their distance and weight. */
function blurWeights(variance: number): { middleWeight: number; pairs: [distance: number, weight: number][] } {
  if (variance <= 0) return { middleWeight: 1, pairs: [] };
  const weightAt = (distance: number) => Math.exp(-distance * distance / (2 * variance));
  // One filtered read between two texels takes both.
  const pairs = Array.from({ length: variance < 1.1 ? 1 : variance < 3 ? 2 : MOST_BLUR_PAIRS }, (_, i): [number, number] => {
    const [closer, farther] = [weightAt(i * 2 + 1), weightAt(i * 2 + 2)];
    return [i * 2 + 1 + farther / (closer + farther), closer + farther];
  });
  // Scaled to blur by exactly the variance, which so few reads of a Gaussian don't.
  const blurred = pairs.reduce((sum, [distance, weight], i) => {
    const farther = distance - i * 2 - 1;
    return sum + 2 * weight * ((1 - farther) * (i * 2 + 1) ** 2 + farther * (i * 2 + 2) ** 2);
  }, 0);
  const scaled = pairs.map(([distance, weight]): [number, number] => [distance, weight * variance / blurred]);
  return { middleWeight: 1 - 2 * scaled.reduce((sum, [, weight]) => sum + weight, 0), pairs: scaled };
}
