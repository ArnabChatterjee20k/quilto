import { breakLines } from "@quilto/engine";
import type { CanvasSize, CollageText, TextLine, View } from "@quilto/engine";
import { cssFont, fontShapes } from "./text-fonts.ts";

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Where a text goes, in canvas pixels before it is turned around its center. */
export interface TextFrame {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** Clockwise degrees. */
  readonly angle: number;
}

/** Texts are measured and drawn at this text size and then scaled, so no zoom or saved size can move a letter. */
const EM = 100;
/** Between the frame and the letters, for every backing, so that another backing breaks no line elsewhere. */
const PADDING_X = 0.34 * EM;
const PADDING_Y = 0.14 * EM;
const BOX_RADIUS = 0.24 * EM;
const OUTLINE_WIDTH = 0.12 * EM;
/** Two shadows: one close to the letters that keeps their edges clear, and a wide one that calms the photo. */
const SHADOWS = [{ blur: 0.4, down: 0.02 }, { blur: 0.14, down: 0.015 }];

const measuring = new OffscreenCanvas(1, 1).getContext("2d")!;

export function textFrame(text: CollageText, canvas: CanvasSize): TextFrame {
  return frameOf(text, canvas, linesOf(text).length);
}

/**
 * Draws texts over everything else, the first one at the bottom. `view` maps canvas pixels to the context's own pixels.
 * The screen and the saved picture both use this. The fonts have to be loaded before, see `loadTextFonts`.
 */
export function drawTexts(context: Context, texts: readonly CollageText[], canvas: CanvasSize, view: View): void {
  context.save();
  context.setTransform(view.scale, 0, 0, view.scale, view.offsetX, view.offsetY);
  context.beginPath();
  context.rect(0, 0, canvas.width, canvas.height);
  context.clip();
  for (const text of texts) {
    if (text.words.trim()) drawText(context, text, canvas, view);
  }
  context.restore();
}

function drawText(context: Context, text: CollageText, canvas: CanvasSize, view: View): void {
  const lines = linesOf(text);
  const frame = frameOf(text, canvas, lines.length);
  if (!isInside(context, frame, view)) return;
  const { lineHeight, baseline } = fontShapes[text.font];
  const scale = (text.size * canvas.width) / EM;
  const [width, height] = [frame.width / scale, frame.height / scale];
  context.save();
  context.translate(frame.x, frame.y);
  context.rotate((text.angle * Math.PI) / 180);
  context.scale(scale, scale);
  prepare(context, text);

  const middleOf = (i: number) => (i + 0.5) * lineHeight * EM + PADDING_Y - height / 2;
  const leftOf = ({ width: lineWidth }: TextLine) =>
    text.align === "center" ? -lineWidth / 2 : text.align === "left" ? PADDING_X - width / 2 : width / 2 - PADDING_X - lineWidth;
  const eachLine = (draw: (words: string, x: number, y: number) => void) =>
    lines.forEach((line, i) => {
      context.direction = line.rightToLeft ? "rtl" : "ltr";
      draw(line.words, leftOf(line), middleOf(i) + baseline * EM);
    });

  const { backing } = text;
  if (backing.kind === "box") {
    context.fillStyle = cssColor(backing.color);
    context.beginPath();
    addBoxes(context, lines.map((line, i) => ({
      left: leftOf(line) - PADDING_X, right: leftOf(line) + line.width + PADDING_X,
      top: middleOf(i) - (lineHeight * EM) / 2 - PADDING_Y, bottom: middleOf(i) + (lineHeight * EM) / 2 + PADDING_Y, isEmpty: line.width === 0,
    })));
    context.fill();
  } else if (backing.kind === "outline") {
    context.strokeStyle = cssColor(backing.color);
    context.lineWidth = OUTLINE_WIDTH;
    context.lineJoin = "round";
    eachLine((words, x, y) => context.strokeText(words, x, y));
  }
  context.fillStyle = cssColor(text.color);
  if (backing.kind === "shadow") {
    // Shadows don't follow the context's scale or turn.
    const pixels = scale * view.scale * EM;
    context.shadowColor = cssColor(backing.color);
    for (const { blur, down } of SHADOWS) {
      context.shadowBlur = blur * pixels;
      context.shadowOffsetY = down * pixels;
      eachLine((words, x, y) => context.fillText(words, x, y));
    }
    context.shadowColor = "transparent";
  }
  // All shadows and outlines are below all letters, also those of the line above.
  eachLine((words, x, y) => context.fillText(words, x, y));
  context.restore();
}

function linesOf(text: CollageText): TextLine[] {
  prepare(measuring, text);
  const room = (text.width / text.size) * EM - PADDING_X * 2;
  return breakLines(text.words, room, (words) => measuring.measureText(words).width);
}

function frameOf({ x, y, width, size, angle, font }: CollageText, canvas: CanvasSize, lineCount: number): TextFrame {
  const height = ((lineCount * fontShapes[font].lineHeight * EM + PADDING_Y * 2) * size * canvas.width) / EM;
  return { x: x * canvas.width, y: y * canvas.height, width: width * canvas.width, height, angle };
}

function prepare(context: Context, { font }: CollageText): void {
  context.font = cssFont(font);
  context.textAlign = "left";
  context.textBaseline = "alphabetic";
  context.textRendering = "geometricPrecision"; // Widths don't depend on the size.
  // Chinese and Japanese share characters that they write differently. A worker doesn't know the page's language.
  if ("lang" in context) context.lang = navigator.language;
}

/** False when none of the text can be on the context's canvas, which is often so for one band of a large picture. */
function isInside(context: Context, { x, y, width, height }: TextFrame, view: View): boolean {
  // Letters and shadows can reach out of the frame.
  const reach = (Math.hypot(width, height) / 2 + height) * view.scale;
  const [middleX, middleY] = [x * view.scale + view.offsetX, y * view.scale + view.offsetY];
  return middleX + reach > 0 && middleX - reach < context.canvas.width && middleY + reach > 0 && middleY - reach < context.canvas.height;
}

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
  readonly isEmpty: boolean;
}

/** Joins the boxes of lines that touch into one shape with round corners. An empty line has no box. */
function addBoxes(context: Context, boxes: readonly Box[]): void {
  let group: Box[] = [];
  for (const box of [...boxes, undefined]) {
    if (box && !box.isEmpty) group.push({ ...box });
    else if (group.length > 0) {
      addShape(context, group);
      group = [];
    }
  }
}

function addShape(context: Context, boxes: Box[]): void {
  for (let i = 1; i < boxes.length; i++) boxes[i]!.top = boxes[i - 1]!.bottom -= PADDING_Y;
  evenOut(boxes, "left", Math.min);
  evenOut(boxes, "right", Math.max);
  // Down the right side and up the left one.
  const corners = [
    ...boxes.flatMap(({ right, top, bottom }) => [[right, top], [right, bottom]] as const),
    ...boxes.toReversed().flatMap(({ left, top, bottom }) => [[left, bottom], [left, top]] as const),
  ].filter(([x, y], i, all) => {
    const [before, after] = [all.at(i - 1)!, all[(i + 1) % all.length]!];
    return !(before[0] === x && after[0] === x) && !(before[0] === x && before[1] === y);
  });
  const last = corners.at(-1)!;
  context.moveTo((last[0] + corners[0]![0]) / 2, (last[1] + corners[0]![1]) / 2);
  corners.forEach(([x, y], i) => {
    const [before, after] = [corners.at(i - 1)!, corners[(i + 1) % corners.length]!];
    const shortest = Math.min(Math.hypot(before[0] - x, before[1] - y), Math.hypot(after[0] - x, after[1] - y));
    context.arcTo(x, y, after[0], after[1], Math.min(BOX_RADIUS, shortest / 2));
  });
  context.closePath();
}

/** Where a side would step by less than its two round corners need, the shorter line gets as wide as the longer one. */
function evenOut(boxes: Box[], side: "left" | "right", wider: (a: number, b: number) => number): void {
  for (let hasChanged = true; hasChanged; ) {
    hasChanged = false;
    for (let i = 1; i < boxes.length; i++) {
      const [above, below] = [boxes[i - 1]!, boxes[i]!];
      if (above[side] === below[side] || Math.abs(above[side] - below[side]) >= BOX_RADIUS * 2) continue;
      above[side] = below[side] = wider(above[side], below[side]);
      hasChanged = true;
    }
  }
}

function cssColor([red, green, blue, alpha]: CollageText["color"]): string {
  return `rgb(${red * 255} ${green * 255} ${blue * 255} / ${alpha})`;
}
