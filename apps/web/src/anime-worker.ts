import { createAnimeFilter, type AnimeStyle } from "./anime-filter.ts";
import { colorFlat, paintFlat } from "./anime-painting.ts";
import { answerWith } from "./anime-photos.ts";

answerWith((style) => (canvas, context) => drawn(canvas, context, style as AnimeStyle));

let filter: ReturnType<typeof createAnimeFilter> | undefined;

/** Without a graphics card that is fast enough it is drawn in a simpler way. A processor that stands in for one needs a minute for each photo. */
function drawn(canvas: OffscreenCanvas, context: OffscreenCanvasRenderingContext2D, style: AnimeStyle): OffscreenCanvas {
  try {
    return (filter ??= createAnimeFilter()).paint(canvas, style);
  } catch (error) {
    console.warn("Drawn without the graphics card:", error);
    filter = undefined;
    const painted = context.getImageData(0, 0, canvas.width, canvas.height);
    paintFlat(painted.data, canvas.width, canvas.height);
    colorFlat(painted.data, style);
    context.putImageData(painted, 0, 0);
    return canvas;
  }
}
