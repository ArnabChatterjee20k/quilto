import type { Collage } from "@quilto/engine";
import { drawCaptions, placeCaptions } from "./captions.ts";
import type { Picture, PictureSize } from "./picture.ts";
import { drawnScale } from "./picture-background.ts";
import { drawStickers } from "./sticker-drawing.ts";
import { drawTexts } from "./text-drawing.ts";
import type { MovingCollage, VideoStill } from "./video-looks.ts";

/** Whether anything lies above the photos. */
export const hasTextsAbove = ({ texts, stickers, captions }: Picture) => texts.length > 0 || stickers.length > 0 || captions.some(Boolean);

export const movingCollage = (picture: Picture, seconds: number): MovingCollage => ({
  canvas: picture.collage.canvas, placements: picture.placements, angles: picture.angles, seconds, hasTexts: hasTextsAbove(picture),
  focus: picture.focus ?? { left: 0, top: 0, right: picture.collage.canvas.width, bottom: picture.collage.canvas.height },
});

/** The collage fills the picture, also where rounding made that a little wider or higher. */
export function viewFor({ canvas }: Collage, size: PictureSize, { zoom, fixed }: Pick<VideoStill, "zoom" | "fixed">): { scale: number; offsetX: number; offsetY: number } {
  const whole = drawnScale({ canvas } as Collage, size);
  return {
    scale: whole * zoom,
    offsetX: (size.width - canvas.width * whole) / 2 + fixed.x * whole * (1 - zoom),
    offsetY: (size.height - canvas.height * whole) / 2 + fixed.y * whole * (1 - zoom),
  };
}

/** With the strips for captions as large as their photos are now. */
export function collageAt(collage: Collage, { sizes }: Pick<VideoStill, "sizes">): Collage {
  const { captionStrips } = collage;
  return sizes && captionStrips ? { ...collage, captionStrips: { ...captionStrips, heights: captionStrips.heights.map((height, i) => height * sizes[i]!) } } : collage;
}

/** Captions, stickers and texts, on a canvas that is as large as the video. Their fonts have to be there. */
export function drawTextsAbove(context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, picture: Picture): void {
  const { canvas } = picture.collage;
  const view = viewFor(picture.collage, context.canvas, { zoom: 1, fixed: { x: 0, y: 0 } });
  drawCaptions(context, placeCaptions(picture), picture.captionFont, view);
  drawStickers(context, picture.stickers, canvas, view);
  drawTexts(context, picture.texts, canvas, view);
}
