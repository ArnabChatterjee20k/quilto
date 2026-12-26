import {
  gradientExtent, gradientRamp, meshColorAt, meshUniforms, type Background, type CanvasSize, type Color, type GradientBackground,
  oklabFromSrgb, type ImageBackground, type MeshBackground, type PhotoBackground,
} from "@quilto/engine";
import { createBackgroundBlur } from "./background-blur.ts";
import { BACKGROUND_FRAGMENT_SHADER, GLOW_FORMS, GLOW_FRAGMENT_SHADER, SHAPE_KINDS } from "./background-shaders.ts";
import { createBitmapUpload } from "./bitmap-upload.ts";
import { createTexture, premultiplied, startBackgroundProgram, type ProgramWithUniforms, type WarmUp } from "./program.ts";
import { createSurfaceDrawing, surfaceTint, type DrawSheet } from "./surface-drawing.ts";
import type { Waiting } from "./surface-painting.ts";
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
  /** Upright and whole, from a canvas in ordinary memory. A smaller copy is fine: BACKGROUND_PICTURE_SIZE says how large it should be on screen. */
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

export type PictureBackground = ImageBackground | PhotoBackground;

/**
 * A grid of mesh colors, filtered. It is within half an 8-bit step for the built-in meshes and those made from photos.
 * Between points of opposite, strong hues it can be up to about 11 steps off in a narrow line, which is hard to see.
 */
const MESH_TEXELS = 65;
const PIXEL: CanvasSize = { width: 1, height: 1 };
const NO_GLOW: Background = { kind: "glow", form: "tide", angle: 0, color: [0, 0, 0, 1], first: [0, 0, 0, 1], second: [0, 0, 0, 1], grain: 0 };

export type BackgroundDrawing = ReturnType<typeof createBackgroundDrawing>;

/** Uses five texture units from `firstUnit` on, and leaves the bindings of the others alone. `onImproved` is for surfaces: see there. */
export function createBackgroundDrawing(gl: WebGL2RenderingContext, firstUnit: number, waiting: Waiting, onImproved?: () => void, drawSheet?: DrawSheet) {
  const [colorsUnit, pictureUnit, blurredUnit, sourceUnit, linearUnit] = [0, 1, 2, 3, 4].map((i) => firstUnit + i) as [number, number, number, number, number];
  const vertexArray = gl.createVertexArray();
  const main = startBackgroundProgram(gl, BACKGROUND_FRAGMENT_SHADER);
  main.use();
  gl.uniform1i(main.uniform("colors"), colorsUnit);
  gl.uniform1i(main.uniform("picture"), pictureUnit);
  gl.uniform1i(main.uniform("blurredPicture"), blurredUnit);
  /** Only built when somebody may want one. */
  let glow: ProgramWithUniforms | undefined;
  let isBuilt = false;
  let isGlowBuilt = false;
  let colorsTexture: WebGLTexture | undefined;
  /** The stops or points in colorsTexture. */
  let colorsOf: GradientBackground["stops"] | MeshBackground["points"] | undefined;
  let picture: (Omit<BackgroundPicture, "bitmap" | "request"> & { readonly texture: WebGLTexture; readonly bytes: number; readonly texels: CanvasSize }) | undefined;
  const upload = createBitmapUpload(gl);
  const blur = createBackgroundBlur(gl, { pictureUnit, blurredUnit, sourceUnit, linearUnit }, setPictureUniforms);

  const surfaces = createSurfaceDrawing(gl, colorsUnit, waiting, onImproved, drawSheet);

  function uploadColors(background: GradientBackground | MeshBackground): void {
    const source = background.kind === "mesh" ? background.points : background.stops;
    if (source === colorsOf) {
      gl.activeTexture(gl.TEXTURE0 + colorsUnit);
      gl.bindTexture(gl.TEXTURE_2D, colorsTexture!); // A surface could be in its place.
      return;
    }
    if (colorsTexture) gl.deleteTexture(colorsTexture);
    colorsTexture = createTexture(gl, colorsUnit, gl.LINEAR);
    const [texels, width, height] = background.kind === "mesh"
      ? [meshTexels(background.points), MESH_TEXELS, MESH_TEXELS]
      : [gradientRamp(background.stops), 256, 1];
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.FLOAT, texels);
    colorsOf = source;
  }

  function isLoaded(background: PictureBackground): boolean {
    return picture?.kind === background.kind && picture.id === pictureIdOf(background);
  }

  function releasePicture(): void {
    if (picture) gl.deleteTexture(picture.texture);
    picture = undefined;
    blur.release();
  }

  /** Returns the size of a picture texel in canvas pixels. */
  function setPictureUniforms({ uniform }: ProgramWithUniforms, background: PictureBackground, canvas: CanvasSize): number {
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
    return areaWidth / picture!.texels.width;
  }

  /** Draws where nobody sees it. */
  const outside = (draw: () => void) => () => {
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

  const drawing = {
    get textureBytes() {
      return (picture?.bytes ?? 0) + blur.textureBytes + surfaces.textureBytes;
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
      const texture = createTexture(gl, pictureUnit, gl.LINEAR_MIPMAP_LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, bitmap.width, bitmap.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      upload(bitmap, true, 0, 0); // Whether it is see-through isn't known.
      gl.generateMipmap(gl.TEXTURE_2D);
      picture = { kind, id, width, height, texture, texels: { width: bitmap.width, height: bitmap.height }, bytes: Math.round(bitmap.width * bitmap.height * 4 * 4 / 3) };
    },

    /** Whether it was there. */
    releasePictureOf(kind: BackgroundPicture["kind"], id: string): boolean {
      if (picture?.kind !== kind || picture.id !== id) return false;
      releasePicture();
      return true;
    },

    /** Call it while a picture is still being read. */
    startBlur: blur.start,

    /** Builds what a surface needs, without holding anything up. */
    prepareSurface: surfaces.prepare,
    giveSurface: surfaces.give,
    /** The same for a preview of this size. */
    prepareSurfaceApart: surfaces.prepareApart,
    isSurfaceReadyApart: surfaces.isReadyApart,
    /** Goes up in `prepare`, when the element shows another drawing of the surface than before. */
    get surfaceCount() {
      return surfaces.shownCount;
    },

    /** Whether something was drawn with it, so that the graphics have built it. */
    get isBuilt() {
      return isBuilt;
    },
    get isGlowBuilt() {
      return isGlowBuilt;
    },

    /** Builds what `draw` needs for everything but a glow, and `fade`. */
    warmUps(): WarmUp[] {
      return [
        () => drawing.draw({ kind: "transparent" }, PIXEL, { scale: 1, offsetX: 0, offsetY: 0 }, 1, 0),
        () => drawing.fade(1),
      ].map((draw) => ({ program: main.program, draw: outside(draw) }));
    },

    /** Builds what `draw` needs for a glow. */
    glowWarmUps(): WarmUp[] {
      glow ??= startBackgroundProgram(gl, GLOW_FRAGMENT_SHADER);
      return [{ program: glow.program, draw: outside(() => drawing.draw(NO_GLOW, PIXEL, { scale: 1, offsetX: 0, offsetY: 0 }, 1, 0)) }];
    },

    /** The same for a blurred picture. */
    blurWarmUps(): WarmUp[] {
      return blur.warmUps().map(({ program, draw }) => ({
        program,
        draw() {
          gl.bindVertexArray(vertexArray);
          draw();
        },
      }));
    },

    /** Work that needs its own render targets. Call it before drawing to a target of the given size. With `isApart`, the element's own blur and surface stay if they can. */
    prepare(background: Background, canvas: CanvasSize, place: CanvasPlace, target: CanvasSize, isApart: boolean): void {
      if (background.kind === "surface") {
        gl.bindVertexArray(vertexArray);
        surfaces.update(background, canvas, place, target, isApart);
      } else if (!isApart) surfaces.release();
      const hasPicture = (background.kind === "image" || background.kind === "photo") && isLoaded(background);
      if (isApart && !hasPicture) return;
      if (hasPicture && background.blur > 0 && canvas.width > 0 && canvas.height > 0) {
        gl.bindVertexArray(vertexArray);
        blur.update(background, canvas, picture!.texels);
      } else blur.release();
    },

    /** Fills the scissored part of the element. */
    draw(background: Background, canvas: CanvasSize, { scale, offsetX, offsetY }: CanvasPlace, elementHeightPx: number, checkerPx: number): void {
      const program = background.kind === "glow" ? (glow ??= startBackgroundProgram(gl, GLOW_FRAGMENT_SHADER)) : main;
      program.use();
      const { uniform } = program;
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
        case "surface": {
          const area = surfaces.show();
          gl.uniform4fv(uniform("color"), background.color);
          if (!area) break;
          kind = SHAPE_KINDS.surface;
          gl.uniform4f(uniform("surfaceArea"), ...area);
          gl.uniform3fv(uniform("surfaceTint"), surfaceTint(background));
          break;
        }
        case "glow": {
          const { form, angle, color, first, second } = background;
          gl.uniform1i(uniform("form"), GLOW_FORMS[form]);
          gl.uniform2fv(uniform("turn"), turnOf(angle));
          gl.uniform4fv(uniform("glowColors"), [color, first, second].flatMap(([red, green, blue, alpha]) => premultiplied([...oklabFromSrgb(red, green, blue), alpha])));
          break;
        }
        case "image":
        case "photo":
          if (!isLoaded(background)) gl.uniform4fv(uniform("color"), premultiplied(background.color));
          else if (blur.blurred) {
            kind = SHAPE_KINDS.blurred;
            gl.uniform4f(uniform("blurredArea"), ...blur.blurred.area);
          }
          else {
            kind = SHAPE_KINDS.picture;
            setPictureUniforms(main, background, canvas);
          }
          break;
      }
      if (program === main) gl.uniform1i(uniform("kind"), kind);
      gl.disable(gl.BLEND);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (program === main) isBuilt = true;
      else isGlowBuilt = true;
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

    /** For when the context was lost. A new one takes its place. */
    stop: surfaces.stop,

    dispose(): void {
      releasePicture();
      surfaces.dispose();
      if (colorsTexture) gl.deleteTexture(colorsTexture);
      gl.deleteVertexArray(vertexArray);
      gl.deleteProgram(main.program);
      if (glow) gl.deleteProgram(glow.program);
      blur.dispose();
    },
  };
  return drawing;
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
    case "glow": return [background.color, background.first, background.second].every((color) => color[3] >= 1);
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
