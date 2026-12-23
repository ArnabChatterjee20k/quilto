import {
  gradientExtent, gradientRamp, meshColorAt, meshUniforms, type Background, type CanvasSize, type Color, type GradientBackground,
  type ImageBackground, type MeshBackground, type PhotoBackground,
} from "@quilto/engine";
import {
  BACKGROUND_FRAGMENT_SHADER, BACKGROUND_VERTEX_SHADER, BLUR_FRAGMENT_SHADER, PICTURE_FRAGMENT_SHADER, SHAPE_KINDS,
} from "./background-shaders.ts";
import { buildProgram } from "./program.ts";
import { turnOf } from "./turn.ts";

/** Longest side to give a background picture on screen. It takes up to 22 MB of GPU memory. */
export const BACKGROUND_PICTURE_SIZE = 2048;

/** The pixels of an image background, or of a photo used as the background. */
export interface BackgroundPicture {
  /** From `requestBackgroundPicture`, called before the picture was read. */
  readonly request: number;
  readonly kind: "image" | "photo";
  /** The background's `imageId` or `photoId`. */
  readonly id: string;
  /** Upright and whole. A smaller copy is fine: BACKGROUND_PICTURE_SIZE says how large it should be on screen. */
  readonly bitmap: ImageBitmap;
  /** Size of the upright original, which decides the shape and the size of tiles. */
  readonly width: number;
  readonly height: number;
}

/** Where the canvas is, in device pixels from the element's top left corner. */
export interface CanvasPlace {
  readonly scale: number;
  readonly offsetX: number;
  readonly offsetY: number;
}

type PictureBackground = ImageBackground | PhotoBackground;

/**
 * A grid of mesh colors, filtered. It is within half an 8-bit step for the built-in meshes and those made from photos.
 * Between points of opposite, strong hues it can be up to about 11 steps off in a narrow line, which is hard to see.
 */
const MESH_TEXELS = 65;
/** Deviation of the blur in the small copy it is worked out on. Less would show the texels. */
const BLUR_TEXELS = 2.5;
const LONGEST_BLUR_SIDE = 2048;

export type BackgroundDrawing = ReturnType<typeof createBackgroundDrawing>;

/** Uses four texture units from `firstUnit` on, and leaves the bindings of the others alone. */
export function createBackgroundDrawing(gl: WebGL2RenderingContext, firstUnit: number) {
  const [colorsUnit, pictureUnit, blurredUnit, sourceUnit] = [firstUnit, firstUnit + 1, firstUnit + 2, firstUnit + 3] as const;
  const vertexArray = gl.createVertexArray();
  const main = programWithUniforms(gl, BACKGROUND_FRAGMENT_SHADER);
  gl.uniform1i(main.uniform("colors"), colorsUnit);
  gl.uniform1i(main.uniform("picture"), pictureUnit);
  gl.uniform1i(main.uniform("blurredPicture"), blurredUnit);
  /** Built when something is first blurred. */
  let blurPrograms: { readonly compose: ProgramWithUniforms; readonly blur: ProgramWithUniforms } | undefined;

  let colorsTexture: WebGLTexture | undefined;
  /** The stops or points in colorsTexture. */
  let colorsOf: GradientBackground["stops"] | MeshBackground["points"] | undefined;
  let picture: (Omit<BackgroundPicture, "bitmap" | "request"> & { readonly texture: WebGLTexture; readonly bytes: number }) | undefined;
  let blurred: { readonly texture: WebGLTexture; readonly key: string; readonly bytes: number } | undefined;

  function createTexture(unit: number, filter: number): WebGLTexture {
    const texture = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return texture;
  }

  function uploadColors(background: GradientBackground | MeshBackground): void {
    const source = background.kind === "mesh" ? background.points : background.stops;
    if (source === colorsOf) return;
    if (colorsTexture) gl.deleteTexture(colorsTexture);
    colorsTexture = createTexture(colorsUnit, gl.LINEAR);
    const [texels, width, height] = background.kind === "mesh"
      ? [meshTexels(background.points), MESH_TEXELS, MESH_TEXELS]
      : [gradientRamp(background.stops), 256, 1];
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.FLOAT, texels);
    colorsOf = source;
  }

  function isLoaded(background: PictureBackground): boolean {
    return picture?.kind === background.kind && picture.id === pictureIdOf(background);
  }

  function releaseBlurred(): void {
    if (blurred) gl.deleteTexture(blurred.texture);
    blurred = undefined;
  }

  function releasePicture(): void {
    if (picture) gl.deleteTexture(picture.texture);
    picture = undefined;
    releaseBlurred();
  }

  function setPictureUniforms({ uniform }: ProgramWithUniforms, background: PictureBackground, canvas: CanvasSize): void {
    const fit = background.kind === "photo" ? "cover" : background.fit;
    const { width, height } = picture!;
    const scale = fit === "tile"
      ? Math.min(1, Math.min(canvas.width, canvas.height) / 2 / Math.max(width, height))
      : (fit === "cover" ? Math.max : Math.min)(canvas.width / width, canvas.height / height);
    const [areaWidth, areaHeight] = [width * scale, height * scale];
    const isTiled = fit === "tile";
    gl.uniform4f(
      uniform("pictureArea"), isTiled ? 0 : (canvas.width - areaWidth) / 2, isTiled ? 0 : (canvas.height - areaHeight) / 2, areaWidth, areaHeight);
    gl.uniform1i(uniform("isTiled"), isTiled ? 1 : 0);
    gl.uniform4fv(uniform("color"), premultiplied(background.color));
    gl.activeTexture(gl.TEXTURE0 + pictureUnit);
    for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, side, isTiled ? gl.REPEAT : gl.CLAMP_TO_EDGE);
  }

  /** Blurs on a small copy of the canvas, once for each change of picture, color, blur or canvas. */
  function updateBlurred(background: PictureBackground, canvas: CanvasSize): void {
    const fit = background.kind === "image" ? background.fit : "cover";
    const key = JSON.stringify([fit, background.blur, background.color, canvas.width, canvas.height]);
    if (blurred?.key === key) return;
    releaseBlurred();
    blurPrograms ??= { compose: programWithUniforms(gl, PICTURE_FRAGMENT_SHADER), blur: programWithUniforms(gl, BLUR_FRAGMENT_SHADER) };
    const { compose, blur } = blurPrograms;
    // Half floats keep dark blurred pictures free of steps. The fallback still stores linear light well.
    const hasFloats = gl.getExtension("EXT_color_buffer_float") ?? gl.getExtension("EXT_color_buffer_half_float");
    const format = hasFloats ? gl.RGBA16F : gl.SRGB8_ALPHA8;
    const deviation = background.blur * 0.1 * Math.min(canvas.width, canvas.height);
    const texelsPerPixel = Math.min(1, BLUR_TEXELS / deviation, LONGEST_BLUR_SIDE / Math.max(canvas.width, canvas.height));
    const inside = { width: Math.max(1, Math.round(canvas.width * texelsPerPixel)), height: Math.max(1, Math.round(canvas.height * texelsPerPixel)) };
    // One texel of border, so that filtering has something to continue with at the canvas's edge.
    const [width, height] = [inside.width + 2, inside.height + 2];

    const framebuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.BLEND);
    let source: WebGLTexture | undefined;
    const drawInto = ({ program, uniform }: ProgramWithUniforms, targetWidth: number, targetHeight: number) => {
      const target = createTexture(blurredUnit, gl.LINEAR);
      gl.texStorage2D(gl.TEXTURE_2D, 1, format, targetWidth, targetHeight);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target, 0);
      gl.activeTexture(gl.TEXTURE0 + sourceUnit);
      gl.bindTexture(gl.TEXTURE_2D, source ?? null);
      gl.useProgram(program);
      gl.uniform2f(uniform("targetPx"), targetWidth, targetHeight);
      gl.viewport(0, 0, targetWidth, targetHeight);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (source) gl.deleteTexture(source);
      source = target;
    };

    // Halving step by step averages the picture in linear light. Never enlarged first: that would mix sRGB.
    let halvings = 0;
    while (Math.max(width, height) << (halvings + 1) <= 1024 && texelsPerPixel * 2 ** (halvings + 1) <= 1) halvings++;
    gl.useProgram(compose.program);
    gl.uniform1i(compose.uniform("picture"), pictureUnit);
    gl.uniform2f(compose.uniform("canvasSize"), canvas.width, canvas.height);
    gl.uniform1f(compose.uniform("borderPx"), 1 << halvings);
    setPictureUniforms(compose, background, canvas);
    drawInto(compose, width << halvings, height << halvings);
    gl.useProgram(blur.program);
    gl.uniform1i(blur.uniform("source"), sourceUnit);
    gl.uniform1f(blur.uniform("deviation"), 0);
    while (halvings-- > 0) drawInto(blur, width << halvings, height << halvings);
    // Averaging pixels into larger texels and filtering those again already blurs by up to half a texel.
    const alreadyBlurred = 0.25 * (1 - texelsPerPixel ** 2);
    for (const [x, y, texels] of [[1 / width, 0, inside.width / canvas.width], [0, 1 / height, inside.height / canvas.height]] as const) {
      gl.useProgram(blur.program);
      gl.uniform2f(blur.uniform("direction"), x, y);
      gl.uniform1f(blur.uniform("deviation"), Math.sqrt(Math.max(0, (deviation * texels) ** 2 - alreadyBlurred)));
      drawInto(blur, width, height);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(framebuffer);
    blurred = { texture: source!, key, bytes: width * height * (hasFloats ? 8 : 4) };
  }

  return {
    get textureBytes() {
      return (picture?.bytes ?? 0) + (blurred?.bytes ?? 0);
    },

    /** Replaces the picture. Throws when the bitmap is larger than the GPU's textures. */
    setPicture(next: BackgroundPicture | undefined): void {
      releasePicture();
      if (!next) return;
      const { bitmap, kind, id, width, height } = next;
      const largest = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE));
      if (Math.max(bitmap.width, bitmap.height) > largest) {
        throw new Error(`The background picture is ${bitmap.width} x ${bitmap.height}, larger than the GPU's limit of ${largest}`);
      }
      const texture = createTexture(pictureUnit, gl.LINEAR_MIPMAP_LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
      gl.generateMipmap(gl.TEXTURE_2D);
      picture = { kind, id, width, height, texture, bytes: Math.round(bitmap.width * bitmap.height * 4 * 4 / 3) };
    },

    releasePictureOf(kind: BackgroundPicture["kind"], id: string): void {
      if (picture?.kind === kind && picture.id === id) releasePicture();
    },

    /** Work that needs its own render targets. Call it before drawing to the element. */
    prepare(background: Background, canvas: CanvasSize): void {
      const isPicture = background.kind === "image" || background.kind === "photo";
      if (isPicture && background.blur > 0 && isLoaded(background) && canvas.width > 0 && canvas.height > 0) updateBlurred(background, canvas);
      else releaseBlurred();
    },

    /** Fills the scissored part of the element. */
    draw(background: Background, canvas: CanvasSize, { scale, offsetX, offsetY }: CanvasPlace, elementHeightPx: number, checkerPx: number): void {
      const { program, uniform } = main;
      gl.useProgram(program);
      gl.bindVertexArray(vertexArray);
      gl.uniform1f(uniform("elementHeightPx"), elementHeightPx);
      gl.uniform3f(uniform("viewPx"), scale, offsetX, offsetY);
      gl.uniform2f(uniform("canvasSize"), canvas.width, canvas.height);
      gl.uniform1f(uniform("checkerPx"), checkerPx);
      gl.uniform1f(uniform("grain"), background.kind === "transparent" ? 0 : background.grain);
      let kind: number = SHAPE_KINDS.solid;
      switch (background.kind) {
        case "transparent": gl.uniform4f(uniform("color"), 0, 0, 0, 0); break;
        case "solid": gl.uniform4fv(uniform("color"), premultiplied(background.color)); break;
        case "mesh":
          kind = SHAPE_KINDS.mesh;
          uploadColors(background);
          break;
        case "linear-gradient":
        case "radial-gradient": {
          uploadColors(background);
          const extent = gradientExtent(background, canvas);
          if (extent.kind === "line") {
            kind = SHAPE_KINDS.line;
            gl.uniform4f(uniform("gradientLine"), extent.start.x, extent.start.y, extent.end.x, extent.end.y);
          } else {
            kind = SHAPE_KINDS.circle;
            gl.uniform4f(uniform("gradientLine"), extent.center.x, extent.center.y, extent.radius, 0);
          }
          break;
        }
        case "pattern":
          kind = SHAPE_KINDS[background.shape];
          gl.uniform4fv(uniform("color"), premultiplied(background.color));
          gl.uniform4fv(uniform("shapeColor"), premultiplied(background.shapeColor));
          gl.uniform2fv(uniform("patternTurn"), turnOf(background.angle));
          gl.uniform1f(uniform("spacing"), background.spacing);
          gl.uniform1f(uniform("shapeSize"), background.size);
          break;
        case "image":
        case "photo":
          if (!isLoaded(background)) gl.uniform4fv(uniform("color"), premultiplied(background.color));
          else if (background.blur > 0) kind = SHAPE_KINDS.blurred;
          else {
            kind = SHAPE_KINDS.picture;
            setPictureUniforms(main, background, canvas);
          }
          break;
      }
      gl.uniform1i(uniform("kind"), kind);
      gl.disable(gl.BLEND);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },

    /** Leaves this share of what the scissored part of the element shows. */
    fade(share: number): void {
      gl.useProgram(main.program);
      gl.bindVertexArray(vertexArray);
      gl.uniform1i(main.uniform("kind"), SHAPE_KINDS.solid);
      gl.uniform1f(main.uniform("grain"), 0);
      gl.uniform1f(main.uniform("checkerPx"), 0);
      gl.enable(gl.BLEND);
      gl.blendColor(0, 0, 0, share);
      gl.blendFunc(gl.ZERO, gl.CONSTANT_ALPHA);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },

    dispose(): void {
      releasePicture();
      if (colorsTexture) gl.deleteTexture(colorsTexture);
      gl.deleteVertexArray(vertexArray);
      for (const { program } of [main, ...(blurPrograms ? [blurPrograms.compose, blurPrograms.blur] : [])]) gl.deleteProgram(program);
    },
  };
}

/** The id of the picture a background needs, if it needs one. */
export function pictureIdOf(background: Background): string | undefined {
  return background.kind === "image" ? background.imageId : background.kind === "photo" ? background.photoId : undefined;
}

/** Whether nothing shows through the background anywhere. */
export function isOpaque(background: Background): boolean {
  switch (background.kind) {
    case "transparent": return false;
    case "linear-gradient":
    case "radial-gradient": return background.stops.every(({ color }) => color[3] >= 1);
    case "mesh": return background.points.every(({ color }) => color[3] >= 1);
    default: return background.color[3] >= 1;
  }
}

/** The mesh on a square grid over the canvas, premultiplied because the GPU filters it. */
export function meshTexels(points: MeshBackground["points"]): Float32Array {
  const uniforms = meshUniforms(points);
  const texels = new Float32Array(MESH_TEXELS * MESH_TEXELS * 4);
  for (let i = 0; i < MESH_TEXELS * MESH_TEXELS; i++) {
    texels.set(premultiplied(meshColorAt(uniforms, (i % MESH_TEXELS) / (MESH_TEXELS - 1), Math.floor(i / MESH_TEXELS) / (MESH_TEXELS - 1))), i * 4);
  }
  return texels;
}

function premultiplied([red, green, blue, alpha]: Color): [number, number, number, number] {
  return [red * alpha, green * alpha, blue * alpha, alpha];
}

interface ProgramWithUniforms {
  readonly program: WebGLProgram;
  uniform(name: string): WebGLUniformLocation | null;
}

/** The program is in use afterwards. */
function programWithUniforms(gl: WebGL2RenderingContext, fragmentShader: string): ProgramWithUniforms {
  const program = buildProgram(gl, BACKGROUND_VERTEX_SHADER, fragmentShader);
  gl.useProgram(program);
  const locations = new Map<string, WebGLUniformLocation | null>();
  return {
    program,
    uniform(name) {
      if (!locations.has(name)) locations.set(name, gl.getUniformLocation(program, name));
      return locations.get(name)!;
    },
  };
}
