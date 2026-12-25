import { stickerDrawings, stickerSides, stickerTones } from "@quilto/engine";
import type { CanvasSize, CollageSticker, Color, StickerDrawingId, StickerPart, View } from "@quilto/engine";
import type { TextFrame } from "./text-drawing.ts";

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** How far the white edge reaches out, in the units of the drawings. */
export const EDGE = 4.5;

/** With their paths read. */
const readParts = new Map<StickerDrawingId, readonly (Omit<StickerPart, "path"> & { readonly path: Path2D })[]>();

/** Where a sticker is, in canvas pixels. */
export function stickerFrame(sticker: CollageSticker, canvas: CanvasSize): TextFrame {
  const [width, height] = stickerSides(sticker);
  return { x: sticker.x * canvas.width, y: sticker.y * canvas.height, width: width * canvas.width, height: height * canvas.width, angle: sticker.angle };
}

/** Draws stickers, the first one at the bottom. `view` maps canvas pixels to the context's own pixels. The screen and the saved picture both use this. */
export function drawStickers(context: Context, stickers: readonly CollageSticker[], canvas: CanvasSize, view: View): void {
  context.save();
  context.setTransform(view.scale, 0, 0, view.scale, view.offsetX, view.offsetY);
  context.beginPath();
  context.rect(0, 0, canvas.width, canvas.height);
  context.clip();
  for (const sticker of stickers) if (isInside(context, sticker, canvas, view)) drawSticker(context, sticker, canvas);
  context.restore();
}

function drawSticker(context: Context, sticker: CollageSticker, canvas: CanvasSize): void {
  const [x, y, width, height] = stickerDrawings[sticker.drawing].box;
  const scale = (sticker.size * canvas.width) / Math.max(width, height);
  context.save();
  context.translate(sticker.x * canvas.width, sticker.y * canvas.height);
  context.rotate((sticker.angle * Math.PI) / 180);
  context.scale(sticker.isMirrored ? -scale : scale, scale);
  context.translate(-x - width / 2, -y - height / 2);
  context.lineCap = context.lineJoin = "round";
  const parts = partsOf(sticker.drawing);
  if (sticker.hasEdge) {
    context.strokeStyle = "#fff";
    for (const { path, line = 0 } of parts) {
      context.lineWidth = line + EDGE * 2;
      context.stroke(path);
    }
  }
  const tones = stickerTones(sticker.color);
  for (const { tone, path, line } of parts) {
    if (line === undefined) {
      context.fillStyle = cssColor(tones[tone]);
      context.fill(path);
    } else {
      context.strokeStyle = cssColor(tones[tone]);
      context.lineWidth = line;
      context.stroke(path);
    }
  }
  context.restore();
}

function partsOf(drawing: StickerDrawingId) {
  const parts = readParts.get(drawing) ?? stickerDrawings[drawing].parts.map((part) => ({ ...part, path: new Path2D(part.path) }));
  readParts.set(drawing, parts);
  return parts;
}

/** False when none of it can be on the context's canvas, which is often so for one band of a large picture. */
function isInside({ canvas: { width, height } }: Context, sticker: CollageSticker, canvas: CanvasSize, view: View): boolean {
  const [ownWidth, ownHeight] = stickerSides(sticker);
  const reach = Math.hypot(ownWidth, ownHeight) * canvas.width * view.scale; // Twice as far as its corners, for the edge.
  const [x, y] = [sticker.x * canvas.width * view.scale + view.offsetX, sticker.y * canvas.height * view.scale + view.offsetY];
  return x + reach > 0 && x - reach < width && y + reach > 0 && y - reach < height;
}

const cssColor = ([red, green, blue]: Color) => `rgb(${red * 255} ${green * 255} ${blue * 255})`;
