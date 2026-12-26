import { stickerDrawings, textFonts } from "@quilto/engine";
import type { CollageSticker, StickerDrawingId } from "@quilto/engine";
import { kite } from "../../../../packages/engine/test/kite.ts";
import { loadStickers } from "../../src/later-stickers.ts";
import { drawStickers, drawStickerWords } from "../../src/sticker-drawing.ts";
import { loadTextFonts } from "../../src/text-fonts.ts";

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
  "stickers: one from Get more has its colors, gaps where a crayon leaves them, a white edge, and is the same in bands": async () => {
    const more = { ...plain, drawing: "more", svg: kite, color: [0, 0.5, 1, 1] } as const;
    const whole = drawn([more], 2);
    // Left of its middle, which has nothing but the main color and one line.
    let [main, gaps, others] = [0, 0, 0];
    for (let y = 740; y < 800; y++) for (let x = 800; x < 900; x++) {
      const at = (y * CANVAS.width * 2 + x) * 4, [red, green, blue, alpha] = whole.slice(at, at + 4) as unknown as [number, number, number, number];
      if (alpha < 100) gaps++;
      else if (red < 4 && Math.abs(green - 128) < 4 && blue > 251) main++;
      else others++;
    }
    expect(main > 3000 && gaps > 60 && gaps < 1800 && others < 1500, `${main} have the color, ${gaps} are gaps and ${others} are others`);
    const { left, right, top, bottom } = inkOf(drawn([more])), edge = inkOf(drawn([{ ...more, hasEdge: true }]));
    expect(Math.max(Math.abs(left + 294), Math.abs(right - 294), Math.abs(top + 297), Math.abs(bottom - 297)) < 16, `it goes from ${left} to ${right} and ${top} to ${bottom}`);
    expect(Math.min(left - edge.left, edge.right - right, top - edge.top, edge.bottom - bottom) > 12, `the edge goes from ${edge.left} to ${edge.right} and ${edge.top} to ${edge.bottom}`);
    let off = 0;
    for (let row = 0; row < CANVAS.height * 2; row += 100) drawn([more], 2, { top: row, rows: 100 }).forEach((value, i) => {
      if (i % 4 === 3) off = Math.max(off, Math.abs(value - whole[row * CANVAS.width * 8 + i]!)); // A clear pixel has no color to compare.
    });
    expect(off <= 40, `a band is ${off} off`);
  },
  "stickers: a later one is drawn once its file is there": async () => {
    const candle = { ...plain, drawing: "candle" } as const;
    expect(drawn([candle]).every((value) => value === 0), "something is drawn before that");
    await loadStickers([plain]);
    expect(drawn([candle]).every((value) => value === 0), "the file is read for a sticker that doesn't need it");
    await loadStickers([candle]);
    expect(drawn([candle]).some((value) => value !== 0), "nothing is drawn after that");
  },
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
    await loadTextFonts([{ words: "Hip hip hooray!", font: "montserrat" }]);
    // In two pictures, so that no more of them lie on the seam than can be told apart.
    for (const some of [ids.filter((id) => !stickerDrawings[id].isLater), ids.filter((id) => stickerDrawings[id].isLater)]) {
      const stickers = some.map((drawing, i): CollageSticker => ({ ...plain, id: drawing, drawing, x: ((i * 7) % 10) / 9, y: i / some.length, size: 0.05 + (i % 5) * 0.05, angle: i * 31 - 180, words: { text: "Hip hip hooray!", font: "montserrat" }, ...(i % 2 && { hasEdge: true }), ...(i % 3 === 0 && { isMirrored: true }) }));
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
    }
    // The edge of a heart, a hundred times as large, is still not wider than two pixels.
    const context = new OffscreenCanvas(400, 1).getContext("2d")!;
    drawStickers(context, [plain], CANVAS, { scale: 20, offsetX: -(600 + 300 - 5) * 20, offsetY: -330 * 20 });
    const partly = Array.from({ length: 400 }, (_, i) => context.getImageData(0, 0, 400, 1).data[i * 4 + 3]!).filter((alpha) => alpha > 5 && alpha < 250).length;
    expect(partly <= 3, `its edge is ${partly} pixels wide`);
  },
  "stickers: words fit into the room of every drawing in every font, and are not mirrored": async () => {
    const texts = ["Mia", "Hip hip hooray!", "gÅjy Ở ﬁ", "Donaudampfschifffahrt", "Our summer by the sea with all of the cousins and the two dogs, 2026", "WWWWWWWWWW WWWWWWWWWW WWWWWWWWWW WWWWWWWWWW WWWWWWWWWW WWWWWWWWWW"];
    await loadTextFonts(textFonts.flatMap((font) => texts.map((words) => ({ words, font }))));
    const view = { scale: 1, offsetX: 0, offsetY: 0 };
    const problems: string[] = [];
    const context = new OffscreenCanvas(CANVAS.width, CANVAS.height).getContext("2d", { willReadFrequently: true })!;
    for (const drawing of ids) {
      const { room, box: [x, y, width, height] } = stickerDrawings[drawing];
      if (!room) continue;
      const scale = (plain.size * CANVAS.width) / Math.max(width, height);
      const [left, top] = [(room.area[0] - x - width / 2) * scale, (room.area[1] - y - height / 2) * scale];
      const [right, bottom] = [left + room.area[2] * scale, top + room.area[3] * scale];
      for (const font of textFonts) for (const text of texts) {
        const boxes = [false, true].map((isMirrored) => {
          context.clearRect(0, 0, CANVAS.width, CANVAS.height);
          drawStickerWords(context, { ...plain, drawing, ...(isMirrored && { isMirrored }) }, { text, font }, CANVAS, view);
          return inkOf(context.getImageData(0, 0, CANVAS.width, CANVAS.height).data);
        }) as [ReturnType<typeof inkOf>, ReturnType<typeof inkOf>];
        const [ink, mirrored] = boxes;
        const out = Math.max(left - ink.left, ink.right - right, top - ink.top, ink.bottom - bottom);
        // Some letters reach a little out of their line, and the lines around letters are outside of them.
        if (out > 0.03 * plain.size * CANVAS.width) problems.push(`${drawing} ${font} "${text}": ${Math.round(out)} pixels out`);
        // On the other side the same letters, not turned over: their box is moved and not mirrored.
        const moved = -(left + right);
        if (Math.abs(ink.left + moved - mirrored.left) > 2 || Math.abs(ink.right + moved - mirrored.right) > 2) problems.push(`${drawing} ${font} "${text}": moved from ${ink.left} to ${mirrored.left}`);
      }
    }
    expect(problems.length === 0, problems.slice(0, 12).join("; "));
  },
};
