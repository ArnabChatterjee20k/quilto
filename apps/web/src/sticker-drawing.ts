import { breakLines, drawingOf, stickerDrawings, stickerLimits, stickerSides, stickerTones, widthsNeeded } from "@quilto/engine";
import type { CanvasSize, CollageSticker, CollageText, Color, Point, StickerDrawingId, MoreDrawing, StickerPart, StickerWords, TextFont, TextLine, View } from "@quilto/engine";
import { isDrawable, partsOfSticker } from "./later-stickers.ts";
import { drawMoreSticker, pathsOf } from "./more-sticker-drawing.ts";
import { contrast, INK, WHITE } from "./background-choices.ts";
import { kept, prepareLetters } from "./text-drawing.ts";
import type { TextFrame } from "./text-drawing.ts";
import { fontShapes, loadedFileCount } from "./text-fonts.ts";

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** How far the white edge reaches out, in the units of the drawings. */
export const EDGE = 4.5;

/** The drawings of "Get more" have other units: Quilto's own are 90 high or wide, more or less. */
export function edgeOf(sticker: Pick<CollageSticker, "drawing" | "svg">): number {
  const [, , width, height] = drawingOf(sticker).box;
  return sticker.drawing === "more" ? (EDGE * Math.max(width, height)) / 90 : EDGE;
}

/** Words are measured in this text size and then scaled, so they fill the same place at every size. */
const EM = 100;
const MOST_LINES = 3;
/** White letters look best on most colors. Below this contrast, dark ones are used. */
const WHITE_CONTRAST = 2.8;
/** Of the line around letters that stand on photos or stripes, as a part of their size. */
const OUTLINE = 0.16;

const PICTURE_SIDE = 192;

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

/** For a list of stickers, as large as it is shown on the sharpest screens. */
export function moreStickerPicture(svg: string, color: Color, hasEdge: boolean): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = PICTURE_SIDE;
  canvas.setAttribute("aria-hidden", "true");
  drawSticker(canvas.getContext("2d")!, { id: "", drawing: "more", svg, x: 0.5, y: 0.5, size: hasEdge ? 0.9 : 1, angle: 0, color, ...(hasEdge && { hasEdge }) }, canvas);
  return canvas;
}

function drawSticker(context: Context, sticker: CollageSticker, canvas: CanvasSize): void {
  const [x, y, width, height] = drawingOf(sticker).box;
  const scale = (sticker.size * canvas.width) / Math.max(width, height);
  context.save();
  context.translate(sticker.x * canvas.width, sticker.y * canvas.height);
  context.rotate((sticker.angle * Math.PI) / 180);
  context.scale(sticker.isMirrored ? -scale : scale, scale);
  context.translate(-x - width / 2, -y - height / 2);
  context.lineCap = context.lineJoin = "round";
  if (sticker.drawing === "more") {
    drawMoreSticker(context, sticker, edgeOf(sticker));
    return context.restore();
  }
  const parts = partsOf(sticker.drawing);
  const tones = stickerTones(sticker.color);
  if (sticker.hasEdge) {
    context.strokeStyle = "#fff";
    for (const { path, line = 0 } of parts) {
      context.lineWidth = line + EDGE * 2;
      context.stroke(path);
    }
  }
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
  if (sticker.words) drawWords(context, sticker, sticker.words, canvas);
}

/** Whether something of the sticker is drawn within `reach` canvas pixels of this point. Everywhere in its box while its drawing hasn't come. */
export function isDrawnNear(sticker: CollageSticker, at: Point, canvas: CanvasSize, reach: number): boolean {
  if (!isDrawable(sticker.drawing)) return true;
  const { box: [left, top, width, height] } = drawingOf(sticker), room = sticker.drawing === "more" ? undefined : stickerDrawings[sticker.drawing].room;
  const scale = (sticker.size * canvas.width) / Math.max(width, height);
  const turn = (sticker.angle * Math.PI) / 180;
  const [right, down] = [at.x - sticker.x * canvas.width, at.y - sticker.y * canvas.height];
  const [across, along] = [right * Math.cos(turn) + down * Math.sin(turn), down * Math.cos(turn) - right * Math.sin(turn)];
  const [x, y] = [left + width / 2 + (sticker.isMirrored ? -across : across) / scale, top + height / 2 + along / scale];
  const by = reach / scale;
  if (sticker.words && room) {
    const [areaLeft, areaTop, areaWidth, areaHeight] = room.area;
    if (x > areaLeft - by && x < areaLeft + areaWidth + by && y > areaTop - by && y < areaTop + areaHeight + by) return true;
  }
  const context = (measuring ??= new OffscreenCanvas(1, 1).getContext("2d")!);
  context.save();
  context.resetTransform();
  context.lineCap = context.lineJoin = "round";
  const drawing = drawingOf(sticker);
  const isNear = (sticker.drawing === "more" ? pathsOf(drawing as MoreDrawing).map(({ path }, i) => ({ path, line: drawing.parts[i]!.line })) : partsOf(sticker.drawing)).some(({ path, line }, i) => {
    if ("within" in drawing.parts[i]!) return false; // It adds nothing to the part that it is in.
    context.lineWidth = (line ?? 0) + (sticker.hasEdge ? edgeOf(sticker) * 2 : 0) + by * 2;
    return context.isPointInStroke(path, x, y) || (line === undefined && context.isPointInPath(path, x, y));
  });
  context.restore();
  return isNear;
}

/** Only the words, such as those that show where one can write. */
export function drawStickerWords(context: Context, sticker: CollageSticker, words: StickerWords, canvas: CanvasSize, view: View): void {
  context.save();
  context.setTransform(view.scale, 0, 0, view.scale, view.offsetX, view.offsetY);
  drawWords(context, sticker, words, canvas);
  context.restore();
}

/** What a font is needed for, as texts. */
export function wordsOnStickers(stickers: readonly CollageSticker[]): readonly Pick<CollageText, "words" | "font">[] {
  return stickers.flatMap(({ words }) => (words ? [{ words: words.text, font: words.font }] : []));
}

function drawWords(context: Context, { drawing, x, y, size, angle, color, isMirrored }: CollageSticker, words: StickerWords, canvas: CanvasSize): void {
  if (drawing === "more") return;
  const { box: [left, top, width, height], room } = stickerDrawings[drawing];
  if (!room || !isDrawable(drawing)) return; // Words alone would look like a mistake.
  const { lines, size: lettersSize } = fitted(drawing, words);
  const [areaLeft, areaTop, areaWidth, areaHeight] = room.area;
  const [right, down] = [areaLeft + areaWidth / 2 - left - width / 2, areaTop + areaHeight / 2 - top - height / 2];
  const scale = (size * canvas.width) / Math.max(width, height);
  context.save();
  context.translate(x * canvas.width, y * canvas.height);
  context.rotate((angle * Math.PI) / 180);
  context.scale(scale, scale);
  context.translate(isMirrored ? -right : right, down);
  context.scale(lettersSize / EM, lettersSize / EM);
  prepareLetters(context, words);
  const eachLine = (draw: (words: string, x: number, y: number) => void) =>
    lines.forEach((line, i) => {
      context.direction = line.rightToLeft ? "rtl" : "ltr";
      draw(line.words, -line.width / 2, baselineOf(i, lines.length, words.font));
    });
  const behind = room.on.map((tone) => stickerTones(color)[tone]);
  const letters = behind.length > 0 ? clearestLetters(behind) : contrast(color, WHITE) >= WHITE_CONTRAST ? color : INK;
  if (behind.length !== 1) { // On photos or on stripes.
    context.lineJoin = "round";
    context.lineWidth = OUTLINE * EM;
    context.strokeStyle = cssColor(behind[0] ?? WHITE);
    eachLine((words, x, y) => context.strokeText(words, x, y));
  }
  context.fillStyle = cssColor(letters);
  eachLine((words, x, y) => context.fillText(words, x, y));
  context.restore();
}

/** From the middle of all lines. */
function baselineOf(line: number, count: number, font: TextFont): number {
  const { lineHeight, baseline } = fontShapes[font];
  return ((line + 0.5 - count / 2) * lineHeight + baseline) * EM;
}

/** Ink only where white is hard to read and ink is not. */
function clearestLetters(behind: readonly Color[]): Color {
  const least = (letters: Color) => Math.min(...behind.map((tone) => contrast(tone, letters)));
  return least(WHITE) >= WHITE_CONTRAST || least(WHITE) >= least(INK) ? WHITE : INK;
}

interface FittedWords {
  readonly lines: readonly TextLine[];
  /** Of the letters, in the units of the drawings. */
  readonly size: number;
}

const fittedWords = new Map<string, FittedWords>();
let measuring: OffscreenCanvasRenderingContext2D | undefined;

/** As large as they fit into the drawing's room, in three lines at most and without breaking a word. */
function fitted(drawing: StickerDrawingId, words: StickerWords): FittedWords {
  return kept(fittedWords, JSON.stringify([drawing, words.text, words.font, loadedFileCount()]), () => {
    const [, , width, height] = stickerDrawings[drawing].room!.area;
    const context = (measuring ??= new OffscreenCanvas(1, 1).getContext("2d")!);
    prepareLetters(context, words);
    const measure = (words: string) => context.measureText(words).width;
    const { word, paragraph } = widthsNeeded(words.text, measure);
    const { lineHeight } = fontShapes[words.font];
    let best: FittedWords = { lines: [], size: 0 };
    for (let count = 1; count <= MOST_LINES; count++) {
      // The narrowest room with this many lines, so that they are about as long as each other.
      let [tooNarrow, room] = [word * 0.99, paragraph + 1];
      while (room - tooNarrow > 1) {
        const middle = (tooNarrow + room) / 2;
        if (middle < word || breakLines(words.text, middle, measure).length > count) tooNarrow = middle;
        else room = middle;
      }
      const lines = breakLines(words.text, room, measure);
      // Letters with marks, and swashes, reach out of their line.
      const reaches = lines.map((line, i) => {
        context.direction = line.rightToLeft ? "rtl" : "ltr";
        const { actualBoundingBoxLeft: left, actualBoundingBoxRight: right, actualBoundingBoxAscent: up, actualBoundingBoxDescent: down } = context.measureText(line.words);
        const base = baselineOf(i, lines.length, words.font);
        return { across: Math.max(line.width / 2, left + line.width / 2, right - line.width / 2), along: Math.max(up - base, down + base) };
      });
      const across = Math.max(1, ...reaches.map(({ across }) => across));
      const along = Math.max((lines.length * lineHeight * EM) / 2, ...reaches.map(({ along }) => along));
      const size = Math.min(width / 2 / across, height / 2 / along) * EM;
      if (size > best.size) best = { lines, size };
    }
    return best;
  }, stickerLimits.stickers * 2);
}

function partsOf(drawing: StickerDrawingId) {
  const parts = readParts.get(drawing) ?? partsOfSticker(drawing).map((part) => ({ ...part, path: new Path2D(part.path) }));
  if (isDrawable(drawing)) readParts.set(drawing, parts);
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
