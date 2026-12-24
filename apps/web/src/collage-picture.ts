import type { Collage, CollageText } from "@quilto/engine";
import type { Renderer } from "@quilto/renderer";
import { drawTexts } from "./text-drawing.ts";
import { loadTextFonts } from "./text-fonts.ts";

/** Of the longer side, in pixels: 64 in the list, on the sharpest screens. */
const LONGER_SIDE = 192;

/** A small file of the whole collage, for the list of kept collages. `drawPhotos` draws all but the texts. Undefined when it can't be drawn now. */
export async function collagePicture({ canvas }: Collage, texts: readonly CollageText[], drawPhotos: (width: number, height: number) => ReturnType<Renderer["drawApart"]>): Promise<Blob | undefined> {
  const scale = LONGER_SIDE / Math.max(canvas.width, canvas.height);
  // Both are asked for now, because the collage can change while the fonts load.
  const [image] = await Promise.all([
    drawPhotos(Math.max(1, Math.round(canvas.width * scale)), Math.max(1, Math.round(canvas.height * scale))),
    loadTextFonts(texts).catch(() => {}), // Then another font stands in, as on the screen.
  ]);
  if (!image) return undefined;
  const element = document.createElement("canvas");
  element.width = image.width;
  element.height = image.height;
  const context = element.getContext("2d")!;
  context.putImageData(image, 0, 0);
  drawTexts(context, texts, canvas, { scale: image.width / canvas.width, offsetX: 0, offsetY: 0 });
  // Where a browser can't write WebP, it is a PNG.
  return new Promise((resolve) => element.toBlob((file) => resolve(file ?? undefined), "image/webp", 0.85));
}
