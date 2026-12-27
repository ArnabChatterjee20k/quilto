import { wholeCanvas } from "@quilto/engine";
import type { CollageSticker, CollageText } from "@quilto/engine";
import type { Renderer } from "@quilto/renderer";
import { captionsAsText, drawCaptions, placeCaptions, SMALLEST_LETTERS } from "./captions.ts";
import type { CaptionsOfPhotos } from "./captions.ts";
import { drawFrameAround, frameAsText, loadFrame, openCollage, viewIn } from "./collage-frame.ts";
import type { DrawnFrame } from "./collage-frame.ts";
import { loadShade } from "./later-shades.ts";
import { drawnLight, shadeCanvas } from "./light-and-shadow.ts";
import type { DrawnLight, LightAndShadow } from "./light-and-shadow.ts";
import { loadStickers } from "./later-stickers.ts";
import { drawStickers, wordsOnStickers } from "./sticker-drawing.ts";
import { drawTexts } from "./text-drawing.ts";
import { loadTextFonts } from "./text-fonts.ts";

/** Of the longer side in the list, in CSS pixels. */
const SHOWN_SIDE = 64;
/** In pixels, for the sharpest screens. */
const LONGER_SIDE = SHOWN_SIDE * 3;

/** A small file of the whole collage, for the list of kept collages, or with its longer side as given. `drawPhotos` draws all but the captions, stickers and texts. Undefined when it can't be drawn now. */
export async function collagePicture(photos: CaptionsOfPhotos, frame: DrawnFrame | undefined, light: LightAndShadow | null, stickers: readonly CollageSticker[], texts: readonly CollageText[], drawPhotos: (width: number, height: number) => ReturnType<Renderer["drawApart"]>, longerSide = LONGER_SIDE): Promise<Blob | undefined> {
  const whole = wholeCanvas(photos.collage);
  const scale = longerSide / Math.max(whole.width, whole.height);
  // Both are asked for now, because the collage can change while the fonts load.
  const [image, hasStickers, shade] = await Promise.all([
    drawPhotos(Math.max(1, Math.round(whole.width * scale)), Math.max(1, Math.round(whole.height * scale))),
    loadStickers(stickers).then(() => true, () => false),
    light ? loadShade(light.kind).then((sheet) => drawnLight(light, sheet), () => undefined) : undefined, // It is drawn without it then, too.
    loadFrame(frame).catch(() => {}), // It is drawn without it then.
    loadTextFonts([...texts, ...captionsAsText(photos), ...frameAsText(frame), ...wordsOnStickers(stickers)]).catch(() => {}), // Then another font stands in, as on the screen.
  ]);
  if (!image || !hasStickers) return undefined;
  const element = document.createElement("canvas");
  element.width = image.width;
  element.height = image.height;
  const context = element.getContext("2d")!;
  context.putImageData(image, 0, 0);
  layOverPhotos(context, photos, frame, shade, stickers, texts, longerSide === LONGER_SIDE ? (SMALLEST_LETTERS * LONGER_SIDE) / SHOWN_SIDE : undefined);
  // Where a browser can't write WebP, it is a PNG.
  return new Promise((resolve) => element.toBlob((file) => resolve(file ?? undefined), "image/webp", 0.85));
}

/** Everything that lies over the photos in a small picture that fills its canvas. What isn't loaded is left out. */
export function layOverPhotos(context: CanvasRenderingContext2D, photos: CaptionsOfPhotos, frame: DrawnFrame | undefined, shade: DrawnLight | undefined, stickers: readonly CollageSticker[], texts: readonly CollageText[], smallestLetters?: number): void {
  const { collage } = photos;
  const view = viewIn(collage, context.canvas);
  const closeCollage = openCollage(context, collage, view);
  drawCaptions(context, placeCaptions(photos), photos.captionFont, view, smallestLetters);
  drawStickers(context, stickers, collage.canvas, view);
  drawTexts(context, texts, collage.canvas, view);
  closeCollage();
  if (frame) drawFrameAround(context, frame, collage, view);
  if (shade) shadeCanvas(context, shade);
}
