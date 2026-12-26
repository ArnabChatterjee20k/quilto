import { drawingOf } from "@quilto/engine";
import type { CollageSticker, Color, MoreDrawing } from "@quilto/engine";

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

const paths = new WeakMap<MoreDrawing, readonly { readonly path: Path2D; readonly within?: Path2D }[]>();
let layer: OffscreenCanvasRenderingContext2D | undefined;

/** Drawn once in an upright picture, and then only put where they are: on the screen that happens with every move. */
const pictures = new Map<string, OffscreenCanvas>();
/** Of its longer side, in pixels. A larger one is drawn anew, but then few are in view. */
const LARGEST_PICTURE = 1024;
/** Of all together: 32 MB. */
const MOST_PIXELS = 8_000_000;
/** Each picture is up to so much larger than it is needed, so that zooming seldom needs a new one. */
const STEP = Math.SQRT2;

/** A sticker from "Get more". The context is already in the units of its drawing. */
export function drawMoreSticker(context: Context, sticker: CollageSticker, edge: number): void {
  const drawing = drawingOf(sticker) as MoreDrawing;
  const { a, b } = context.getTransform(), [x, y, width, height] = drawing.box;
  const longer = Math.max(width, height) + edge * 2, needed = longer * Math.hypot(a, b);
  // A worker saves the picture, where each pixel counts and nothing moves.
  if (needed > LARGEST_PICTURE || needed < 1 || !("document" in globalThis)) return drawAnew(context, sticker, drawing, edge);
  const side = Math.ceil(STEP ** Math.ceil(Math.log(needed) / Math.log(STEP))), scale = side / longer;
  const name = JSON.stringify([side, sticker.color, sticker.hasEdge === true]) + sticker.svg;
  let picture = pictures.get(name);
  pictures.delete(name); // The one that was used last goes to the end.
  if (!picture) {
    picture = new OffscreenCanvas(Math.ceil((width + edge * 2) * scale), Math.ceil((height + edge * 2) * scale));
    const inside = picture.getContext("2d")!;
    inside.setTransform(scale, 0, 0, scale, (edge - x) * scale, (edge - y) * scale);
    inside.lineCap = inside.lineJoin = "round";
    drawAnew(inside, sticker, drawing, edge);
  }
  pictures.set(name, picture);
  let pixels = 0;
  for (const [other, { width, height }] of [...pictures].reverse()) if ((pixels += width * height) > MOST_PIXELS) pictures.delete(other);
  context.imageSmoothingQuality = "high";
  context.drawImage(picture, x - edge, y - edge, picture.width / scale, picture.height / scale);
}

function drawAnew(context: Context, sticker: CollageSticker, drawing: MoreDrawing, edge: number): void {
  const parts = pathsOf(drawing);
  if (sticker.hasEdge) {
    context.fillStyle = context.strokeStyle = "#fff";
    drawing.parts.forEach(({ line, within }, i) => {
      if (within) return;
      context.lineWidth = (line ?? 0) + edge * 2;
      context.stroke(parts[i]!.path);
      if (line === undefined) context.fill(parts[i]!.path);
    });
  }
  // The gaps of a crayon show what is under the sticker, so it is drawn by itself first, only where it is on the canvas.
  const matrix = context.getTransform(), [x, y, width, height] = drawing.box;
  const corners = [[x, y], [x + width, y], [x, y + height], [x + width, y + height]].map(([x, y]) => matrix.transformPoint({ x: x!, y: y! }));
  const between = (values: number[], most: number) => [Math.max(0, Math.floor(Math.min(...values)) - 1), Math.min(most, Math.ceil(Math.max(...values)) + 1)] as const;
  const [[left, right], [top, bottom]] = [between(corners.map(({ x }) => x), context.canvas.width), between(corners.map(({ y }) => y), context.canvas.height)];
  const [wide, high] = [right - left, bottom - top];
  if (wide <= 0 || high <= 0) return;
  layer ??= new OffscreenCanvas(1, 1).getContext("2d")!;
  layer.canvas.width = wide; // Also empties it.
  layer.canvas.height = high;
  layer.setTransform(matrix.a, matrix.b, matrix.c, matrix.d, matrix.e - left, matrix.f - top);
  layer.lineCap = layer.lineJoin = "round";
  const [red, green, blue] = sticker.color;
  drawing.parts.forEach(({ line, opacity, color, ofMain }, i) => {
    const { path, within } = parts[i]!;
    const paint = cssColor(ofMain ? [red, green, blue].map((part) => part * ofMain[0] + ofMain[1]) : color);
    layer!.globalAlpha = opacity;
    if (within) {
      layer!.save();
      layer!.clip(within);
    }
    if (line === undefined) {
      layer!.fillStyle = paint;
      layer!.fill(path);
    } else {
      layer!.strokeStyle = paint;
      layer!.lineWidth = line;
      layer!.stroke(path);
    }
    if (within) layer!.restore();
  });
  if (drawing.grain > 0) {
    const gaps = layer.createPattern(gapsOf(drawing.grain), "repeat")!;
    gaps.setTransform(new DOMMatrix([UNITS / PIXELS, 0, 0, UNITS / PIXELS, 0, 0]));
    layer.globalAlpha = 1;
    layer.globalCompositeOperation = "destination-out";
    layer.fillStyle = gaps;
    layer.fillRect(x, y, width, height);
  }
  context.save();
  context.resetTransform();
  context.drawImage(layer.canvas, left, top);
  context.restore();
}

/** What is painted, for finding out whether a finger is on it. */
export function pathsOf(drawing: MoreDrawing) {
  let read = paths.get(drawing);
  if (!read) paths.set(drawing, (read = drawing.parts.map(({ path, within }) => ({ path: new Path2D(path), ...(within && { within: new Path2D(within) }) }))));
  return read;
}

const cssColor = ([red = 0, green = 0, blue = 0]: readonly number[] | Color) => `rgb(${red * 255} ${green * 255} ${blue * 255})`;

/** The gaps repeat after so many units of a drawing. It has 256. */
const UNITS = 256;
const PIXELS = 512;
/** Of the streaks across and down, in those units. */
const [ACROSS, DOWN] = [46, 141];
const gaps = new Map<number, OffscreenCanvas>();
let noise: Float32Array | undefined;

/** Where wax skips over the paper: streaks, thin and sparse. The same ones for every sticker, as in OpenAssets. */
function gapsOf(grain: number): OffscreenCanvas {
  const known = gaps.get(grain);
  if (known) return known;
  noise ??= streaks();
  const context = new OffscreenCanvas(PIXELS, PIXELS).getContext("2d")!;
  const image = context.createImageData(PIXELS, PIXELS);
  const from = 0.68 - 0.16 * grain;
  for (let i = 0; i < noise.length; i++) image.data[i * 4 + 3] = 2550 * (noise[i]! - from); // The list keeps it from 0 to 255.
  context.putImageData(image, 0, 0);
  if (gaps.size >= 8) gaps.clear(); // A file that somebody sent can have any.
  gaps.set(grain, context.canvas);
  return context.canvas;
}

/** Smooth noise from 0 to 1 in two layers, that fits together at its edges. */
function streaks(): Float32Array {
  const all = new Float32Array(PIXELS * PIXELS).fill(0.5);
  for (const fineness of [1, 2]) {
    const [columns, rows] = [ACROSS * fineness, DOWN * fineness];
    const slopes = new Float32Array(columns * rows * 2);
    let seed = 7 * fineness;
    for (let i = 0; i < slopes.length; i += 2) {
      seed = Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x6d2b79f5;
      const turn = ((seed ^ (seed >>> 13)) >>> 0) / 2 ** 32 * 2 * Math.PI;
      slopes[i] = Math.cos(turn);
      slopes[i + 1] = Math.sin(turn);
    }
    for (let y = 0; y < PIXELS; y++) {
      const down = (y / PIXELS) * rows, row = Math.floor(down), v = down - row, smoothV = v * v * (3 - 2 * v), next = ((row + 1) % rows) * columns;
      for (let x = 0; x < PIXELS; x++) {
        const across = (x / PIXELS) * columns, column = Math.floor(across), u = across - column, smoothU = u * u * (3 - 2 * u), right = (column + 1) % columns;
        const at = (corner: number, u: number, v: number) => slopes[corner * 2]! * u + slopes[corner * 2 + 1]! * v;
        const above = at(row * columns + column, u, v) * (1 - smoothU) + at(row * columns + right, u - 1, v) * smoothU;
        const below = at(next + column, u, v - 1) * (1 - smoothU) + at(next + right, u - 1, v - 1) * smoothU;
        all[y * PIXELS + x]! += (above * (1 - smoothV) + below * smoothV) / 2 / fineness;
      }
    }
  }
  return all;
}
