import { outlineOf, photoShadow, stackLevels, drawnPhotoStyle, wholeCanvas } from "@quilto/engine";
import type { Background, Collage } from "@quilto/engine";
import { BACKGROUND_PICTURE_SIZE, turnOf } from "@quilto/renderer";
import { copyForGraphicsCard } from "./picture-copy.ts";
import { createPictureTiles } from "./picture-tiles.ts";
import type { OpenTiles } from "./picture-tiles.ts";
import type { PhotoToDraw, Picture, PictureSize } from "./picture.ts";
import { savingMemory } from "./saving-memory.ts";

/** Longest side of what the graphics card draws at once. Every device can draw this. */
const TILE_SIZE = 2048;

export interface PictureBackground {
  /** The level of each photo. Before the photos of a level are drawn, `draw` that level. Without shadows and frames all are 0. */
  readonly levels: Uint32Array;
  /**
   * Draws the rows of the picture from `top` on, for as many as the context's canvas has. Level 0 replaces them with the
   * background and the shadows and frames of its photos. Higher levels add theirs.
   */
  draw(context: OffscreenCanvasRenderingContext2D, top: number, level: number): Promise<void>;
  /** Throws if the graphics card stopped at any time, because parts can be empty then. */
  checkDrawn(): Promise<void>;
  dispose(): void;
}

/**
 * Pixels of the file per canvas pixel for what the graphics card draws. The file's sides are rounded to whole pixels, so
 * the canvas is scaled to cover both. A little more, because a rounding error would leave the last pixels faintly see-through.
 */
export function drawnScale(collage: Collage, size: PictureSize): number {
  const canvas = wholeCanvas(collage);
  return Math.max(size.width / canvas.width, size.height / canvas.height) * (1 + 1e-6);
}

const openOwnTiles: OpenTiles = async (request) => createPictureTiles(new OffscreenCanvas(request.width, request.height), request);

/**
 * Draws backgrounds, shadows and frames. Plain colors don't need a graphics card.
 * `decode` gives the upright original of the background's photo or image, or a smaller one that is still large enough to be made
 * `timesSmaller`. Originals with more than `mostPicturePixels` are shrunk to that. `openTiles` is for a worker that can't use the
 * graphics card itself.
 */
export async function createPictureBackground(
  { collage, photos, photoIds, placements, angles, backgroundPhoto, surfaceSheet }: Picture, size: PictureSize,
  decode: (photo: PhotoToDraw, timesSmaller: number) => Promise<ImageBitmap>, openTiles: OpenTiles = openOwnTiles, mostPicturePixels: number = savingMemory.usual.mostBackgroundPixels,
): Promise<PictureBackground> {
  const background: Background = "kind" in collage.background ? collage.background : { kind: "solid", color: collage.background, grain: 0 };
  const { shadow, frame } = drawnPhotoStyle(collage);
  const isStyled = shadow !== undefined || frame !== undefined;
  const isPlain = !collage.patternOnTop && (background.kind === "transparent" || (background.kind === "solid" && background.grain <= 0));
  if (isPlain && !isStyled) {
    const [red, green, blue, opacity] = background.kind === "solid" ? background.color : [0, 0, 0, 0];
    return {
      levels: new Uint32Array(photos.length),
      async draw(context) {
        const { width, height } = context.canvas;
        context.clearRect(0, 0, width, height);
        context.fillStyle = `rgb(${red * 255} ${green * 255} ${blue * 255} / ${opacity})`;
        context.fillRect(0, 0, width, height);
      },
      async checkDrawn() {},
      dispose() {},
    };
  }

  const scale = drawnScale(collage, size);
  const tiles = await openTiles({
    collage: { ...collage, background }, photoIds, placements, angles, scale, surfaceSheet, width: Math.min(TILE_SIZE, size.width), height: Math.min(TILE_SIZE, size.height),
  });
  try {
    if (backgroundPhoto && (background.kind === "photo" || background.kind === "image")) {
      const { width, height } = backgroundPhoto;
      const longestSide = background.blur > 0 ? BACKGROUND_PICTURE_SIZE : tiles.mostPixelsPerSide; // Blur hides the rest.
      const pictureScale = Math.min(1, longestSide / Math.max(width, height), Math.sqrt(mostPicturePixels / (width * height)));
      const bitmap = shrink(await decode(backgroundPhoto, 1 / pictureScale), backgroundPhoto, pictureScale);
      await tiles.setPicture({ bitmap, width, height });
    }
  } catch (error) {
    tiles.dispose();
    throw error;
  }
  const levels = isStyled ? stackLevels(placements, angles, outlineOf(collage)) : new Uint32Array(photos.length);
  /** What the shadows and frames of each level can touch, in pixels of the file. */
  const boxesOf: { left: number; right: number; top: number; bottom: number }[][] = [];
  levels.forEach((level, i) => {
    const [x, y, width, height] = placements.subarray(i * 4, i * 4 + 4) as unknown as [number, number, number, number];
    const { deviation, distance } = shadow ? photoShadow(width, height, shadow) : { deviation: 0, distance: 0 };
    const [cos, sin] = turnOf(angles?.[i]).map(Math.abs) as [number, number];
    const spare = deviation * 4 + distance + 2 / scale;
    const reachX = (width * cos + height * sin) / 2 + spare, reachY = (width * sin + height * cos) / 2 + spare;
    const middleX = (collage.within?.x ?? 0) + x + width / 2, middleY = (collage.within?.y ?? 0) + y + height / 2;
    (boxesOf[level] ??= []).push({ left: (middleX - reachX) * scale, right: (middleX + reachX) * scale, top: (middleY - reachY) * scale, bottom: (middleY + reachY) * scale });
  });
  return {
    levels,
    async draw(context, top, level) {
      const { width } = context.canvas;
      if (level === 0) context.clearRect(0, 0, width, context.canvas.height);
      const height = Math.min(context.canvas.height, size.height - top); // The last band can be lower than its canvas.
      for (let y = 0; y < height; y += tiles.height) {
        for (let x = 0; x < width; x += tiles.width) {
          const isTouched = level === 0 || boxesOf[level]!.some((box) =>
            box.right > x && box.left < x + tiles.width && box.bottom > top + y && box.top < top + y + tiles.height);
          if (!isTouched) continue;
          await tiles.draw(context, { x, y: top + y, level, needed: { width: Math.min(tiles.width, width - x), height: Math.min(tiles.height, height - y) } }, x, y);
        }
      }
    },
    checkDrawn: () => tiles.checkDrawn(),
    dispose: () => tiles.dispose(),
  };
}

/** To `scale` times the size of the original, which can be decoded smaller already. Closes it. */
function shrink(original: ImageBitmap, { width, height }: PictureSize, scale: number): ImageBitmap {
  const sideOf = (side: number) => Math.max(1, Math.floor(side * scale));
  try {
    return copyForGraphicsCard(original, { x: 0, y: 0, width: original.width, height: original.height }, sideOf(width), sideOf(height));
  } finally {
    original.close();
  }
}
