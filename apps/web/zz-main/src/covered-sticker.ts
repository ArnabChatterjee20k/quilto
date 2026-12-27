import type { CanvasSize, CollageSticker, CollageText } from "@quilto/engine";
import { drawStickers, stickerFrame } from "./sticker-drawing.ts";
import { drawTexts, textFrame } from "./text-drawing.ts";
import { areaOf } from "./text-place.ts";

/** Pixels per side of the picture that is looked at. */
const SIDE = 64;
/** Fewer pixels than this can't be seen on the collage either. */
const FEWEST = 6;
/** Of 255. Edges and soft shadows cover nothing. */
const CLEARLY = 100;

let looking: [sticker: OffscreenCanvasRenderingContext2D, texts: OffscreenCanvasRenderingContext2D] | undefined;

/** A text lies on the sticker, not only on an empty corner around it. */
export function isUnderText(sticker: CollageSticker, texts: readonly CollageText[], canvas: CanvasSize): boolean {
  const areaFor = ({ x, y, width, height, angle }: ReturnType<typeof textFrame>) => areaOf(x, y, width, height, angle);
  const own = areaFor(stickerFrame(sticker, canvas));
  const near = texts.filter((text) => {
    const area = areaFor(textFrame(text, canvas));
    return area.left < own.right && area.right > own.left && area.top < own.bottom && area.bottom > own.top;
  });
  if (near.length === 0) return false;
  const newContext = () => new OffscreenCanvas(SIDE, SIDE).getContext("2d", { willReadFrequently: true })!;
  const [first, second] = (looking ??= [newContext(), newContext()]);
  const scale = SIDE / Math.max(own.right - own.left, own.bottom - own.top);
  const view = { scale, offsetX: -own.left * scale, offsetY: -own.top * scale };
  for (const context of [first, second]) context.clearRect(0, 0, SIDE, SIDE);
  drawStickers(first, [sticker], canvas, view);
  drawTexts(second, near, canvas, view);
  first.globalCompositeOperation = "destination-in";
  first.drawImage(second.canvas, 0, 0);
  first.globalCompositeOperation = "source-over";
  const { data } = first.getImageData(0, 0, SIDE, SIDE);
  let covered = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i]! > CLEARLY) covered++;
  return covered >= FEWEST;
}
