import type { Background } from "@quilto/engine";
import { BACKGROUND_PICTURE_SIZE, createRenderer } from "@quilto/renderer";
import type { PhotoToDraw, Picture, PictureSize } from "./picture.ts";

/** Longest side of what the graphics card draws at once. Every device can draw this. */
const TILE_SIZE = 2048;
/** Most pixels of the background's own picture: 64 MB, and about 85 MB on the graphics card. Larger originals are shrunk to it. */
const MOST_PICTURE_PIXELS = 16_000_000;

export interface PictureBackground {
  /** Replaces the rows of the picture from `top` on, for as many as the context's canvas has. */
  draw(context: OffscreenCanvasRenderingContext2D, top: number): void;
  /** Throws if the graphics card stopped at any time, because parts can be empty then. */
  checkDrawn(): Promise<void>;
  dispose(): void;
}

/**
 * Draws backgrounds with the screen's renderer, so they are the same in a saved picture. It works in tiles, because a
 * graphics card can't draw a large picture at once. Plain colors don't need a graphics card.
 * `decode` gives the upright original of the background's photo or image.
 */
export async function createPictureBackground(
  { collage, backgroundPhoto }: Picture, size: PictureSize, decode: (photo: PhotoToDraw) => Promise<ImageBitmap>,
): Promise<PictureBackground> {
  const background: Background = "kind" in collage.background ? collage.background : { kind: "solid", color: collage.background, grain: 0 };
  if (background.kind === "transparent" || (background.kind === "solid" && background.grain <= 0)) {
    const [red, green, blue, opacity] = background.kind === "solid" ? background.color : [0, 0, 0, 0];
    return {
      draw(context) {
        const { width, height } = context.canvas;
        context.clearRect(0, 0, width, height);
        context.fillStyle = `rgb(${red * 255} ${green * 255} ${blue * 255} / ${opacity})`;
        context.fillRect(0, 0, width, height);
      },
      async checkDrawn() {},
      dispose() {},
    };
  }

  const tile = new OffscreenCanvas(Math.min(TILE_SIZE, size.width), Math.min(TILE_SIZE, size.height));
  const renderer = createRenderer(tile, { onRestored() {} });
  const gl = tile.getContext("webgl2")!; // The renderer's own.
  // Kept, because the renderer gets a new context afterwards.
  let hasStopped = false;
  tile.addEventListener("webglcontextlost", () => {
    hasStopped = true;
  });
  const dispose = () => {
    renderer.dispose();
    gl.getExtension("WEBGL_lose_context")?.loseContext(); // Frees its memory now.
  };
  try {
    renderer.resize(tile.width, tile.height, 1);
    renderer.setCollage({ ...collage, background }, [], new Float32Array());
    if (backgroundPhoto && (background.kind === "photo" || background.kind === "image")) {
      const { width, height } = backgroundPhoto;
      const longestSide = background.blur > 0 ? BACKGROUND_PICTURE_SIZE : Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)); // Blur hides the rest.
      const bitmap = shrink(await decode(backgroundPhoto), Math.min(longestSide / Math.max(width, height), Math.sqrt(MOST_PICTURE_PIXELS / (width * height))));
      const id = background.kind === "photo" ? background.photoId : background.imageId;
      renderer.setBackgroundPicture({ request: renderer.requestBackgroundPicture(), kind: background.kind, id, bitmap, width, height });
      bitmap.close();
      if (gl.getError() !== gl.NO_ERROR) throw new RangeError("No graphics memory for the background's picture");
    }
  } catch (error) {
    dispose();
    throw error;
  }
  // The sides are rounded to whole pixels, so the canvas is scaled to cover both. A little more, because a rounding
  // error would leave the last pixels faintly see-through.
  const scale = Math.max(size.width / collage.canvas.width, size.height / collage.canvas.height) * (1 + 1e-6);
  return {
    draw(context, top) {
      const { width, height } = context.canvas;
      context.clearRect(0, 0, width, height);
      for (let y = 0; y < height; y += tile.height) {
        for (let x = 0; x < width; x += tile.width) {
          renderer.setView({ scale, offsetX: -x, offsetY: -(top + y) });
          renderer.draw();
          context.drawImage(tile, x, y);
        }
      }
    },
    async checkDrawn() {
      await new Promise((resolve) => setTimeout(resolve)); // The browser says it one task later.
      if (hasStopped || gl.isContextLost()) throw new Error("The graphics card stopped while the background was drawn");
    },
    dispose,
  };
}

/** Closes the original when it makes a smaller copy. */
function shrink(original: ImageBitmap, scale: number): ImageBitmap {
  if (scale >= 1) return original;
  const canvas = new OffscreenCanvas(Math.max(1, Math.floor(original.width * scale)), Math.max(1, Math.floor(original.height * scale)));
  const context = canvas.getContext("2d");
  if (!context) throw new RangeError("No memory for the background's picture");
  context.imageSmoothingQuality = "high";
  context.drawImage(original, 0, 0, canvas.width, canvas.height);
  original.close();
  return canvas.transferToImageBitmap();
}
