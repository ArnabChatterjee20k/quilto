import { wholeCanvas } from "@quilto/engine";
import type { CollageSticker, CollageText } from "@quilto/engine";
import type { Renderer } from "@quilto/renderer";
import { captionsAsText, drawCaptions, placeCaptions, SMALLEST_LETTERS } from "./captions.ts";
import type { CaptionsOfPhotos } from "./captions.ts";
import { clipToCollage, drawFrameAround, frameAsText, loadFrame, viewIn } from "./collage-frame.ts";
import type { DrawnFrame } from "./collage-frame.ts";
import { loadStickers } from "./later-stickers.ts";
import { drawStickers, wordsOnStickers } from "./sticker-drawing.ts";
import { drawTexts } from "./text-drawing.ts";
import { loadTextFonts } from "./text-fonts.ts";

/** Of the longer side in the list, in CSS pixels. */
const SHOWN_SIDE = 64;
/** In pixels, for the sharpest screens. */
const LONGER_SIDE = SHOWN_SIDE * 3;

/** A small file of the whole collage, for the list of kept collages. `drawPhotos` draws all but the captions, stickers and texts. Undefined when it can't be drawn now. */
export async function collagePicture(photos: CaptionsOfPhotos, frame: DrawnFrame | undefined, stickers: readonly CollageSticker[], texts: readonly CollageText[], drawPhotos: (width: number, height: number) => ReturnType<Renderer["drawApart"]>): Promise<Blob | undefined> {
  const { canvas } = photos.collage;
  const whole = wholeCanvas(photos.collage);
  const scale = LONGER_SIDE / Math.max(whole.width, whole.height);
  // Both are asked for now, because the collage can change while the fonts load.
  const [image, hasStickers] = await Promise.all([
    drawPhotos(Math.max(1, Math.round(whole.width * scale)), Math.max(1, Math.round(whole.height * scale))),
    loadStickers(stickers).then(() => true, () => false),
    loadFrame(frame).catch(() => {}), // It is drawn without it then.
    loadTextFonts([...texts, ...captionsAsText(photos), ...frameAsText(frame), ...wordsOnStickers(stickers)]).catch(() => {}), // Then another font stands in, as on the screen.
  ]);
  if (!image || !hasStickers) return undefined;
  const element = document.createElement("canvas");
  element.width = image.width;
  element.height = image.height;
  const context = element.getContext("2d")!;
  context.putImageData(image, 0, 0);
  const view = viewIn(photos.collage, image.width);
  context.save();
  clipToCollage(context, photos.collage, view);
  drawCaptions(context, placeCaptions(photos), photos.captionFont, view, (SMALLEST_LETTERS * LONGER_SIDE) / SHOWN_SIDE);
  drawStickers(context, stickers, canvas, view);
  drawTexts(context, texts, canvas, view);
  context.restore();
  if (frame) drawFrameAround(context, frame, photos.collage, view);
  // Where a browser can't write WebP, it is a PNG.
  return new Promise((resolve) => element.toBlob((file) => resolve(file ?? undefined), "image/webp", 0.85));
}
