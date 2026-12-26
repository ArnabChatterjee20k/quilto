import { wholeCanvas } from "@quilto/engine";
import type { Collage, Placements } from "@quilto/engine";
import { createRenderer } from "@quilto/renderer";
import type { SurfaceSheet } from "@quilto/renderer";
import { GraphicsStopped } from "./picture-problem.ts";
import type { PictureSize } from "./picture.ts";

/** What the graphics card draws of a saved picture: everything but the photos. */
export interface TilesRequest {
  readonly collage: Collage;
  readonly placements: Placements;
  readonly angles: Float32Array | undefined;
  /** Of the largest tile wanted, in pixels. The picture is drawn in tiles, because a graphics card can't draw a large one at once. */
  readonly width: number;
  readonly height: number;
  /** Pixels per canvas pixel. */
  readonly scale: number;
  /** All of the background's surface, when there is a drawing with enough pixels. */
  readonly surfaceSheet?: SurfaceSheet | undefined;
}

/** Of the background's photo or image. `width` and `height` are the original's. */
export interface TilesPicture {
  readonly bitmap: ImageBitmap;
  readonly width: number;
  readonly height: number;
}

export type OpenTiles = (request: TilesRequest) => Promise<PictureTiles>;

export interface TilePart {
  readonly x: number;
  readonly y: number;
  readonly level: number;
  /** What isn't needed of the tile can be missing. */
  readonly needed: PictureSize;
}

export interface PictureTiles {
  /** Of one tile. */
  readonly width: number;
  readonly height: number;
  /** The largest side of a bitmap that `setPicture` takes. */
  readonly mostPixelsPerSide: number;
  /** Closes the bitmap. */
  setPicture(picture: TilesPicture): Promise<void>;
  /** Draws the tile that starts at `x` and `y` of the picture on the context, at `toX` and `toY`. */
  draw(context: OffscreenCanvasRenderingContext2D, from: TilePart, toX: number, toY: number): Promise<void>;
  /** Throws if the graphics card stopped at any time, because parts can be empty then. */
  checkDrawn(): Promise<void>;
  dispose(): void;
}

/** Draws with the screen's renderer, so everything is the same in a saved picture. */
export function createPictureTiles(canvas: HTMLCanvasElement | OffscreenCanvas, { collage, placements, angles, width, height, scale, surfaceSheet }: TilesRequest): PictureTiles {
  const renderer = createRenderer(canvas, { onRestored() {} });
  const gl = (canvas as OffscreenCanvas).getContext("webgl2")!; // The renderer's own.
  // Kept, because the renderer gets a new context afterwards.
  let hasStopped = false;
  canvas.addEventListener("webglcontextlost", () => {
    hasStopped = true;
  });
  const { background } = collage;
  /** Without it a surface would be only its color, so then nothing is saved. */
  const surface = "kind" in background && background.kind === "surface" && !surfaceSheet ? renderer.prepareSurface(background.surface) : undefined;
  surface?.catch(() => {}); // The first tile says so.
  if (surfaceSheet && "kind" in background && background.kind === "surface") renderer.giveSurface(surfaceSheet, background, wholeCanvas(collage));
  renderer.resize(width, height, 1);
  renderer.setCollage(collage, Array.from({ length: placements.length / 4 }, (_, i) => `${i}`), placements, angles);
  return {
    width,
    height,
    mostPixelsPerSide: Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)),
    async setPicture({ bitmap, width: originalWidth, height: originalHeight }) {
      if ("kind" in background && (background.kind === "photo" || background.kind === "image")) {
        const id = background.kind === "photo" ? background.photoId : background.imageId;
        renderer.setBackgroundPicture({ request: renderer.requestBackgroundPicture(), kind: background.kind, id, bitmap, width: originalWidth, height: originalHeight });
      }
      bitmap.close();
      if (gl.isContextLost()) throw new GraphicsStopped("The graphics card stopped before it had the background's picture");
      if (gl.getError() !== gl.NO_ERROR) throw new RangeError("No graphics memory for the background's picture");
    },
    async draw(context, { x, y, level, needed }, toX, toY) {
      await surface;
      await renderer.preparePattern(); // Only the first time.
      renderer.setView({ scale, offsetX: (collage.within?.x ?? 0) * scale - x, offsetY: (collage.within?.y ?? 0) * scale - y });
      renderer.drawUnderPhotos(level, needed);
      context.drawImage(canvas, toX, toY);
    },
    async checkDrawn() {
      await new Promise((resolve) => setTimeout(resolve)); // The browser says it one task later.
      if (hasStopped || gl.isContextLost()) throw new GraphicsStopped("The graphics card stopped while the picture was drawn");
    },
    dispose() {
      renderer.dispose();
      gl.getExtension("WEBGL_lose_context")?.loseContext(); // Frees its memory now.
    },
  };
}

/** Some browsers have WebGL2 only on the page: Safari before version 17 and WebKit on Linux. */
export function hasWebGL(): boolean {
  const gl = new OffscreenCanvas(1, 1).getContext("webgl2");
  gl?.getExtension("WEBGL_lose_context")?.loseContext();
  return gl !== null;
}
