import type { Background, CanvasSize, PageAmong, PatternOnTop, Thumbnail } from "@quilto/engine";
import { createRenderer, needsDrawings } from "@quilto/renderer";
import { loadPattern } from "./later-patterns.ts";
import { bitmapOf } from "./photo-sample.ts";

/** A small copy of the picture that a swatch shows, and the original's size. */
export interface SwatchPicture {
  readonly sample: Thumbnail;
  readonly width: number;
  readonly height: number;
  /** Of its sharpest edges: see `sharpnessOf`. Undefined when that isn't known. */
  readonly sharpness?: number;
}

export interface Swatch {
  readonly background: Background;
  readonly patternOnTop?: PatternOnTop | undefined;
  /** Where its drawings are. Without them it is left out. */
  readonly drawingsUrl?: string | undefined;
  readonly canvas: CanvasSize;
  readonly picture?: SwatchPicture;
  /** The whole canvas in this many pixels, instead of a swatch. */
  readonly size?: CanvasSize;
  /** The part of a background across pages. Only with `size`. */
  readonly pageAmong?: PageAmong | undefined;
}

/** Pixels along each side of a swatch. */
const SWATCH_SIZE = 96;
const PIXELS_PER_CSS_PIXEL = 2;
/** Of a surface: enough to tell boards and threads. */
const SWATCH_CENTIMETERS = 8;
/** How far apart a pattern repeats, in sides of a swatch, so that it can be told what it is. */
const DRAWING_IN_SWATCH = 0.62;
const SIMPLE_IN_SWATCH = 1.7;

export interface SwatchDrawing {
  /** Builds what the graphics need for it, a part at a time. Without it, drawing holds up everything else on the screen while all of it is built. */
  prepareFor(swatch: Swatch): Promise<void>;
  /** Draws on the canvas, at once. Throws when the graphics have stopped. */
  draw(swatch: Swatch): void;
}

/** Draws swatches with the collage's own renderer, so one can't look different from what it stands for. */
export function createSwatchDrawing(element: HTMLCanvasElement | OffscreenCanvas): SwatchDrawing {
  const renderer = createRenderer(element, { showsCheckerboard: true, startsWithoutPhotos: true, onRestored() {} });
  const side = SWATCH_SIZE / PIXELS_PER_CSS_PIXEL;
  function draw({ background, patternOnTop, canvas, picture, size, pageAmong }: Swatch): void {
    // Pictures are shown as on the collage's canvas, patterns close enough to see, anything else on a square.
    const area = picture || size ? canvas : { width: side, height: side };
    const shown = background.kind === "pattern" && !size ? { ...background, spacing: side / 3 }
      : background.kind === "surface" && !size ? { ...background, centimeter: side / SWATCH_CENTIMETERS } : background;
    const onTop = patternOnTop && !size ? { ...patternOnTop, spacing: Math.min(area.width, area.height) * (needsDrawings(patternOnTop) ? DRAWING_IN_SWATCH : SIMPLE_IN_SWATCH) } : patternOnTop;
    const scale = size ? size.width / canvas.width : side / Math.min(area.width, area.height);
    const fromCorner = size !== undefined || (background.kind === "image" && background.fit === "tile");
    if (size) renderer.resize(size.width, size.height, 1);
    else renderer.resize(side, side, PIXELS_PER_CSS_PIXEL);
    renderer.setCollage({ canvas: area, layout: { kind: "grid", columns: 1 }, margin: 0, gap: 0, cornerRadius: 0, background: shown, ...(onTop && { patternOnTop: onTop }), ...(size && pageAmong && { pageAmong }) }, [], new Float32Array());
    if (picture && (background.kind === "image" || background.kind === "photo")) {
      const bitmap = bitmapOf(picture.sample);
      const id = background.kind === "image" ? background.imageId : background.photoId;
      renderer.setBackgroundPicture({ request: renderer.requestBackgroundPicture(), kind: background.kind, id, bitmap, width: picture.width, height: picture.height });
      bitmap.close();
    }
    renderer.setView({ scale, offsetX: fromCorner ? 0 : (side - area.width * scale) / 2, offsetY: fromCorner ? 0 : (side - area.height * scale) / 2 });
    renderer.draw();
    if ((element as HTMLCanvasElement).getContext("webgl2")!.isContextLost()) throw new Error("The graphics stopped");
  }
  return {
    async prepareFor({ background, patternOnTop, drawingsUrl, picture }) {
      await (background.kind === "glow" ? renderer.prepareGlow() : renderer.prepareBackgrounds());
      if (background.kind === "surface") await renderer.prepareSurface(background.surface);
      if (patternOnTop) {
        await loadPattern(patternOnTop, drawingsUrl).catch(() => {});
        await renderer.preparePattern(patternOnTop);
      }
      if (picture && (background.kind === "image" || background.kind === "photo") && background.blur > 0) await renderer.prepareBlur();
    },
    draw,
  };
}
