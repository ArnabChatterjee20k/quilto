import type { CanvasSize, CollageText } from "@quilto/engine";
import { drawTexts } from "../../src/text-drawing.ts";
import { loadTextFonts } from "../../src/text-fonts.ts";

/** Draws texts where pictures for saving are drawn, and answers with the pixels. */
addEventListener("message", async ({ data: { texts, canvas } }: MessageEvent<{ texts: CollageText[]; canvas: CanvasSize }>) => {
  await loadTextFonts(texts);
  const context = new OffscreenCanvas(canvas.width, canvas.height).getContext("2d", { willReadFrequently: true })!;
  drawTexts(context, texts, canvas, { scale: 1, offsetX: 0, offsetY: 0 });
  postMessage(context.getImageData(0, 0, canvas.width, canvas.height).data);
});
