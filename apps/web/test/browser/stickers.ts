import { stickerDrawings } from "@quilto/engine";
import type { CollageSticker, StickerDrawingId } from "@quilto/engine";
import { drawStickers } from "../../src/sticker-drawing.ts";

const CANVAS = { width: 1200, height: 800 };
const ids = Object.keys(stickerDrawings) as StickerDrawingId[];
const plain: CollageSticker = { id: "plain", drawing: "heart", x: 0.5, y: 0.5, size: 0.5, angle: 0, color: [0.2, 0.4, 0.8, 1] };

function drawn(stickers: readonly CollageSticker[], scale = 1, band = { top: 0, rows: CANVAS.height * scale }): Uint8ClampedArray {
  const context = new OffscreenCanvas(CANVAS.width * scale, band.rows).getContext("2d", { willReadFrequently: true })!;
  drawStickers(context, stickers, CANVAS, { scale, offsetX: 0, offsetY: -band.top });
  return context.getImageData(0, 0, CANVAS.width * scale, band.rows).data;
}

/** The box around everything that can be seen, from the middle of the canvas. */
function inkOf(data: Uint8ClampedArray) {
  let [left, right, top, bottom] = [Infinity, -Infinity, Infinity, -Infinity];
  for (let i = 3, at = 0; i < data.length; i += 4, at++) {
    if (data[i]! < 100) continue;
    const [x, y] = [(at % CANVAS.width) - CANVAS.width / 2, Math.floor(at / CANVAS.width) - CANVAS.height / 2];
    [left, right, top, bottom] = [Math.min(left, x), Math.max(right, x + 1), Math.min(top, y), Math.max(bottom, y + 1)];
  }
  return { left, right, top, bottom };
}

function expect(holds: boolean, what: string): void {
  if (!holds) throw new Error(what);
}

export const stickerChecks: Record<string, () => Promise<void>> = {
  "stickers: every one fills its frame, so its handles are at its corners": async () => {
    for (const drawing of ids) {
      const [, , width, height] = stickerDrawings[drawing].box;
      const scale = (plain.size * CANVAS.width) / Math.max(width, height);
      const { left, right, top, bottom } = inkOf(drawn([{ ...plain, drawing }]));
      const off = Math.max(Math.abs(left + (width * scale) / 2), Math.abs(right - (width * scale) / 2), Math.abs(top + (height * scale) / 2), Math.abs(bottom - (height * scale) / 2));
      expect(off < 6, `${drawing} is ${off} pixels off`);
    }
  },
  "stickers: a mirrored one points the other way, and the white edge goes all around": async () => {
    const [arrow, mirrored] = [drawn([{ ...plain, drawing: "curved-arrow" }]), drawn([{ ...plain, drawing: "curved-arrow", isMirrored: true }])];
    const alpha = (data: Uint8ClampedArray, x: number, y: number) => data[(y * CANVAS.width + x) * 4 + 3]!;
    let wrong = 0;
    for (let y = 0; y < CANVAS.height; y += 5) for (let x = 0; x < CANVAS.width; x += 5) if (Math.abs(alpha(arrow, x, y) - alpha(mirrored, CANVAS.width - 1 - x, y)) > 60) wrong++;
    expect(wrong < 5, `${wrong} points are elsewhere`);
    for (const drawing of ids) {
      const [inside, outside] = [inkOf(drawn([{ ...plain, drawing }])), inkOf(drawn([{ ...plain, drawing, hasEdge: true }]))];
      const edges = [inside.left - outside.left, outside.right - inside.right, inside.top - outside.top, outside.bottom - inside.bottom];
      expect(Math.min(...edges) > 12, `${drawing} has an edge of ${edges}`);
    }
  },
  "stickers: a saved picture in bands has them as in one piece, and larger ones are as sharp": async () => {
    const stickers = ids.map((drawing, i): CollageSticker => ({ ...plain, id: drawing, drawing, x: ((i * 7) % 10) / 9, y: i / ids.length, size: 0.05 + (i % 5) * 0.05, angle: i * 31 - 180, ...(i % 2 && { hasEdge: true }), ...(i % 3 === 0 && { isMirrored: true }) }));
    const [whole, upper, lower] = [drawn(stickers, 2), drawn(stickers, 2, { top: 0, rows: 700 }), drawn(stickers, 2, { top: 700, rows: 900 })];
    /** As it can be seen: a clear pixel can have any color. */
    const seen = (data: Uint8ClampedArray, i: number) => (i % 4 === 3 ? data[i]! : (data[i]! * data[i | 3]!) / 255);
    // The browser smooths an edge a little differently when a part of its shape is outside of the band, so single pixels there differ.
    let [count, atSeam] = [0, 0];
    for (let i = 0; i < whole.length; i++) {
      if (Math.abs(seen(whole, i) - (i < upper.length ? seen(upper, i) : seen(lower, i - upper.length))) < 25) continue;
      count++;
      if (Math.abs(i - upper.length) < CANVAS.width * 2 * 4 * 2) atSeam++;
    }
    expect(count < whole.length / 1000 && atSeam < 40, `${count} colors of pixels differ, ${atSeam} of them at the seam`);
    // The edge of a heart, a hundred times as large, is still not wider than two pixels.
    const context = new OffscreenCanvas(400, 1).getContext("2d")!;
    drawStickers(context, [plain], CANVAS, { scale: 20, offsetX: -(600 + 300 - 5) * 20, offsetY: -330 * 20 });
    const partly = Array.from({ length: 400 }, (_, i) => context.getImageData(0, 0, 400, 1).data[i * 4 + 3]!).filter((alpha) => alpha > 5 && alpha < 250).length;
    expect(partly <= 3, `its edge is ${partly} pixels wide`);
  },
};
