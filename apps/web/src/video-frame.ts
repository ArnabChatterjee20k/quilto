import { cornerRadiusOf, hexagonCorners, outlineOf, wholeCanvas } from "@quilto/engine";
import type { Collage } from "@quilto/engine";
import { drawCaptions, placeCaptions } from "./captions.ts";
import { drawFrameAround, openCollage, viewIn } from "./collage-frame.ts";
import { shadeCanvas } from "./light-and-shadow.ts";
import type { DrawnLight, Swayed } from "./light-and-shadow.ts";
import type { Picture, PictureSize } from "./picture.ts";
import { drawnScale } from "./picture-background.ts";
import { drawStickers } from "./sticker-drawing.ts";
import { drawTexts } from "./text-drawing.ts";
import type { Back, MovingCollage, VideoStill } from "./video-looks.ts";

/** Lighter than a dark background and darker than a light one, so that it is seen on both and glares on neither. `more` is for its edge. */
export function cardColor([red, green, blue]: readonly [number, number, number], more = 1): string {
  const isLight = 0.2126 * red + 0.7152 * green + 0.0722 * blue > 140;
  const [towards, by] = isLight ? [[70, 50, 30], 0.17 * more] as const : [[255, 246, 232], 0.24 * more] as const;
  return `rgb(${[red, green, blue].map((value, i) => Math.round(value + (towards[i]! - value) * by)).join(" ")})`;
}

/** The sharper copies of the photos are made for this, so that a little movement needs no others. */
export const FIRST_ZOOM = 1.05;

/** Whether anything lies above the photos. */
const hasTextsAbove = ({ texts, stickers, captions }: Picture) => texts.length > 0 || stickers.length > 0 || captions.some(Boolean);

export const movingCollage = (picture: Picture, seconds: number): MovingCollage => ({
  stops: picture.stops ?? [], captioned: new Set(picture.captions.flatMap((caption, i) => (caption ? [i] : []))), isCut: picture.collage.layout.kind === "shape",
  canvas: picture.collage.canvas, placements: picture.placements, angles: picture.angles, seconds, hasTexts: hasTextsAbove(picture),
  ...(picture.light && { light: picture.light.kind }),
  focus: picture.focus ?? { left: 0, top: 0, right: picture.collage.canvas.width, bottom: picture.collage.canvas.height },
});

/** The collage fills the picture, or its place in the frame, also where rounding made that a little wider or higher. */
export function viewFor(collage: Collage, size: PictureSize, { zoom, fixed }: Pick<VideoStill, "zoom" | "fixed">): { scale: number; offsetX: number; offsetY: number } {
  const whole = wholeCanvas(collage), scale = drawnScale(collage, size);
  return {
    scale: scale * zoom,
    offsetX: (size.width - whole.width * scale) / 2 + ((collage.within?.x ?? 0) + fixed.x * (1 - zoom)) * scale,
    offsetY: (size.height - whole.height * scale) / 2 + ((collage.within?.y ?? 0) + fixed.y * (1 - zoom)) * scale,
  };
}

/** Of its pixels across, for a shadow that moves. It has about as many pixels itself, and is drawn again each time. */
const MOVING_SHARE = 0.5;

/** What belongs to each photo, from the lowest to the topmost one of a moment. */
export function inDrawingOrder<Item>(items: readonly Item[], { order }: Pick<VideoStill, "order">): readonly Item[] {
  return order ? order.map((i) => items[i]!) : items;
}

/** The same for lists with several numbers for each photo. */
export function numbersInDrawingOrder(numbers: Float32Array, { order }: Pick<VideoStill, "order">, each: number): Float32Array {
  if (!order) return numbers;
  const ordered = new Float32Array(numbers.length);
  order.forEach((from, to) => ordered.set(numbers.subarray(from * each, (from + 1) * each), to * each));
  return ordered;
}

/** On white, as a see-through background is drawn. */
function meanColor(picture: OffscreenCanvas): readonly [number, number, number] {
  const context = new OffscreenCanvas(16, 16).getContext("2d", { willReadFrequently: true })!;
  context.fillStyle = "white";
  context.fillRect(0, 0, 16, 16);
  context.imageSmoothingQuality = "high";
  context.drawImage(picture, 0, 0, 16, 16);
  const { data } = context.getImageData(0, 0, 16, 16);
  const mean = (channel: number) => data.reduce((sum, value, i) => (i % 4 === channel ? sum + value : sum), 0) / 256;
  return [mean(0), mean(1), mean(2)];
}

/** With the strips for captions as large as their photos are now. */
export function collageAt(collage: Collage, still: Pick<VideoStill, "sizes" | "order">): Collage {
  const { captionStrips } = collage, { sizes } = still;
  if (!captionStrips || (!sizes && !still.order)) return collage;
  const heights = sizes ? captionStrips.heights.map((height, i) => height * sizes[i]!) : captionStrips.heights;
  return { ...collage, captionStrips: { ...captionStrips, heights: numbersInDrawingOrder(heights, still, 1), sizes: numbersInDrawingOrder(captionStrips.sizes, still, 1) } };
}

export interface VideoPictures {
  /** Draws all of a moment onto the context. */
  draw(still: VideoStill): Promise<void>;
}

/**
 * Lays what stands still around and over the moving photos. `drawPhotos` draws them with the background, or with undefined only the background,
 * and gives a function that puts that onto the context. All fonts and drawings have to be there.
 */
export async function createVideoPictures(
  context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, picture: Picture, shade: DrawnLight | undefined,
  drawPhotos: (still: VideoStill | undefined) => Promise<(onto: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D) => void>,
): Promise<VideoPictures> {
  const { collage } = picture;
  const { width, height } = context.canvas;
  const view = viewIn(collage, { width, height });
  const layer = (paint: (context: OffscreenCanvasRenderingContext2D) => void, share = 1) => {
    const onto = new OffscreenCanvas(Math.ceil(width * share), Math.ceil(height * share)).getContext("2d", { willReadFrequently: true });
    if (!onto) throw new RangeError("No memory for the canvas");
    paint(onto);
    return onto.canvas;
  };
  const around = picture.frame && layer(await drawPhotos(undefined));
  const frame = picture.frame && layer((onto) => drawFrameAround(onto, picture.frame!, collage, view));
  const above = hasTextsAbove(picture) ? layer((onto) => {
    drawCaptions(onto, placeCaptions(picture), picture.captionFont, view);
    drawStickers(onto, picture.stickers, collage.canvas, view);
    drawTexts(onto, picture.texts, collage.canvas, view);
  }) : undefined;
  /** Half gray changes nothing, darker multiplies and lighter adds light. */
  const drawLight = (onto: OffscreenCanvasRenderingContext2D, moved?: Swayed) => {
    onto.fillStyle = "rgb(128 128 128)";
    onto.fillRect(0, 0, onto.canvas.width, onto.canvas.height);
    shadeCanvas(onto, shade!, moved);
  };
  const light = shade && layer(drawLight);
  let [movedLight, unlit]: (OffscreenCanvas | undefined)[] = [];
  const layLight = (light: OffscreenCanvas) => {
    context.globalCompositeOperation = "hard-light";
    context.drawImage(light, 0, 0, width, height);
    context.globalCompositeOperation = "source-over";
  };

  /** The background's color on average, once cards lie on it. */
  let behind: readonly [number, number, number] | undefined;

  async function drawUnlit(still: VideoStill): Promise<void> {
    const putPhotos = await drawPhotos(still);
    context.globalAlpha = 1;
    context.fillStyle = "white"; // Below a see-through background, as in a JPEG.
    context.fillRect(0, 0, width, height);
    if (around) context.drawImage(around, 0, 0);
    const closeCollage = openCollage(context, collage, view);
    putPhotos(context);
    if (still.backs?.length) {
      behind ??= meanColor(around ?? layer(await drawPhotos(undefined)));
      for (const back of still.backs) drawBack(back, behind);
    }
    context.globalAlpha = still.textOpacity;
    if (above && still.textOpacity > 0) context.drawImage(above, 0, 0);
    context.globalAlpha = 1;
    closeCollage();
    if (frame) context.drawImage(frame, 0, 0);
  }

  async function drawMoving(still: VideoStill): Promise<void> {
    if (!still.light || !shade) {
      await drawUnlit(still);
      if (light) layLight(light);
      return;
    }
    // Nothing else moves, so the rest is drawn only once.
    if (unlit) context.drawImage(unlit, 0, 0);
    else {
      await drawUnlit(still);
      unlit = layer((onto) => onto.drawImage(context.canvas, 0, 0));
    }
    movedLight ??= layer(() => {}, MOVING_SHARE);
    drawLight(movedLight.getContext("2d")!, still.light);
    layLight(movedLight);
  }

  /** The plain side of a card. */
  function drawBack({ x, y, width, height, angle }: Back, behind: readonly [number, number, number]): void {
    const { scale, offsetX, offsetY } = view, [wide, high] = [width * scale, height * scale];
    context.save();
    context.translate(offsetX + x * scale, offsetY + y * scale);
    context.rotate((angle * Math.PI) / 180);
    context.beginPath();
    const round = Math.min(cornerRadiusOf(collage) * scale, wide / 2, high / 2);
    const outline = outlineOf(collage);
    if (outline === "hexagon") {
      hexagonCorners.forEach(([right, down]) => context.lineTo((right * wide) / 2, (down * high) / 2));
      context.closePath();
    } else if (outline === "circle") // From the side, an ellipse.
      context.ellipse(0, 0, wide / 2, high / 2, 0, 0, 2 * Math.PI);
    else context.roundRect(-wide / 2, -high / 2, wide, high, round);
    context.fillStyle = cardColor(behind);
    context.fill();
    context.clip();
    context.lineWidth = Math.max(1, 0.035 * Math.min(high, wide));
    context.strokeStyle = cardColor(behind, 1.8);
    context.stroke();
    context.restore();
  }

  const { placements, angles = new Float32Array(placements.length / 4) } = picture;
  const { width: right, height: bottom } = collage.canvas;
  await drawMoving({ placements: Float32Array.from(placements), angles, zoom: 1, fixed: { x: right / 2, y: bottom / 2 }, textOpacity: 1, whole: 0 });
  const whole = layer((onto) => onto.drawImage(context.canvas, 0, 0));
  return {
    async draw(still) {
      if (still.whole < 1) await drawMoving(still);
      if (still.whole <= 0) return;
      context.globalAlpha = still.whole;
      context.drawImage(whole, 0, 0);
      context.globalAlpha = 1;
    },
  };
}
