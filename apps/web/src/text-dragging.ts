import { stickerLimits, textLimits } from "@quilto/engine";
import type { CanvasSize, CollageSticker, CollageText, Point, SnapGuide } from "@quilto/engine";
import type { TextFrame } from "./text-drawing.ts";
import type { FrameHandle } from "./tile-frame.ts";

export type Place = Partial<Pick<CollageText, "x" | "y" | "width" | "size" | "angle">>;

/** Smaller ones can't be read, and are hard to pick up again. */
export const SMALLEST_TEXT = 0.015;
const SNAP_DEGREES = 4;
/** The canvas's edge holds a text for this many times as long, so that it is only cut off on purpose. */
const EDGE_HOLDS = 4;

/** The text or sticker moved by canvas pixels. Its middle jumps to the canvas's within `snapDistance`, and its sides to the canvas's edges. `frame` is where it is. */
export function movedText(text: Pick<CollageText, "x" | "y">, frame: TextFrame, canvas: CanvasSize, dx: number, dy: number, snapDistance: number): { readonly place: Place; readonly guides: readonly SnapGuide[] } {
  const guides: SnapGuide[] = [];
  const along = (axis: "x" | "y", by: number) => {
    const [length, across] = axis === "x" ? [canvas.width, canvas.height] : [canvas.height, canvas.width];
    const start = text[axis] * length;
    const middle = Math.max(0, Math.min(length, start + by));
    if (snapDistance === 0) return middle / length;
    const jumpTo = (to: number, at: number) => {
      guides.push({ axis, at, from: 0, to: across });
      return to / length;
    };
    if (Math.abs(middle - length / 2) <= snapDistance) return jumpTo(length / 2, length / 2);
    const half = (turnedSize(frame, canvas)[axis] * length) / 2;
    if (half * 2 > length) return middle / length;
    for (const [side, at] of [[-1, 0], [1, length]] as const) {
      const outside = (at: number) => side * (at - length / 2) + half - length / 2;
      const holds = outside(start) > 1e-6 * length ? snapDistance : snapDistance * EDGE_HOLDS; // It was put over the edge before.
      if (outside(middle) >= -snapDistance && outside(middle) <= holds) return jumpTo(at - side * half, at);
    }
    return middle / length;
  };
  return { place: { x: along("x", dx), y: along("y", dy) }, guides };
}

/**
 * The text with a corner or side dragged by canvas pixels. The opposite one stays. A corner makes letters larger and
 * breaks no line, and a side makes lines longer, but never shorter than `narrowest`, a share of the canvas's width. `frame` is where the text is.
 */
export function resizedText(text: CollageText, frame: TextFrame, canvas: CanvasSize, handle: Exclude<FrameHandle, "turn" | "n" | "s">, dx: number, dy: number, narrowest: number): Place {
  const { widerBy, scale: asked, middleMoved } = draggedHandle(frame, canvas, handle, dx, dy);
  if (handle === "e" || handle === "w") {
    const width = Math.max(narrowest * canvas.width, Math.min(textLimits.maxWidth * canvas.width, frame.width + widerBy));
    return { ...middleMoved(width, frame.height), width: width / canvas.width };
  }
  const scale = Math.max(Math.min(1, SMALLEST_TEXT / text.size), textLimits.minSize / text.size, textLimits.minWidth / text.width, Math.min(asked, textLimits.maxSize / text.size, textLimits.maxWidth / text.width));
  return { ...middleMoved(frame.width * scale, frame.height * scale), width: text.width * scale, size: text.size * scale };
}

/** The sticker with a corner dragged by canvas pixels. The opposite one stays. */
export function resizedSticker(sticker: CollageSticker, frame: TextFrame, canvas: CanvasSize, handle: Exclude<FrameHandle, "turn" | "n" | "s">, dx: number, dy: number): Pick<CollageSticker, "x" | "y" | "size"> {
  const { scale: asked, middleMoved } = draggedHandle(frame, canvas, handle, dx, dy);
  const size = Math.max(stickerLimits.minSize, Math.min(stickerLimits.maxSize, sticker.size * asked));
  return { ...middleMoved((frame.width * size) / sticker.size, (frame.height * size) / sticker.size), size };
}

/** What a corner or side asks for when it is dragged by canvas pixels, and where the middle goes when the other end stays. */
function draggedHandle(frame: TextFrame, canvas: CanvasSize, handle: Exclude<FrameHandle, "turn" | "n" | "s">, dx: number, dy: number) {
  const turn = (frame.angle * Math.PI) / 180;
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  const [right, down] = [dx * cos + dy * sin, dy * cos - dx * sin];
  const sideX = handle.endsWith("w") ? -1 : 1;
  const sideY = handle.startsWith("n") ? -1 : handle.startsWith("s") ? 1 : 0;
  const fromCorner = { x: sideX * frame.width, y: sideY * frame.height };
  return {
    widerBy: sideX * right,
    scale: 1 + (right * fromCorner.x + down * fromCorner.y) / (fromCorner.x ** 2 + fromCorner.y ** 2),
    middleMoved(width: number, height: number) {
      const [byX, byY] = [(sideX * (width - frame.width)) / 2, (sideY * (height - frame.height)) / 2];
      return { x: (frame.x + byX * cos - byY * sin) / canvas.width, y: (frame.y + byX * sin + byY * cos) / canvas.height };
    },
  };
}

/** Between a text that was moved back onto the canvas and its edge, as a share of the canvas's width. */
export const EDGE_MARGIN = 0.015;

/**
 * Where a text has to go to be whole on the canvas after it grew from `before` to `after`: as near as possible, and in the
 * middle in a direction it is too long for. If it didn't grow, it stays, because someone can put a text over the edge on purpose.
 */
export function placeOnCanvas(before: TextFrame, canvasBefore: CanvasSize, after: TextFrame, canvas: CanvasSize): Pick<CollageText, "x" | "y"> {
  const [old, now] = [turnedSize(before, canvasBefore), turnedSize(after, canvas)];
  const place = { x: after.x / canvas.width, y: after.y / canvas.height };
  if (now.x <= old.x + 1e-6 && now.y <= old.y + 1e-6) return place;
  const within = (at: number, size: number, margin: number) => (size + margin * 2 > 1 ? 0.5 : Math.max(size / 2 + margin, Math.min(1 - size / 2 - margin, at)));
  return { x: within(place.x, now.x, EDGE_MARGIN), y: within(place.y, now.y, (EDGE_MARGIN * canvas.width) / canvas.height) };
}

/** Some of it is outside the canvas, by more than anyone sees. */
export function isCutOff(frame: TextFrame, canvas: CanvasSize): boolean {
  const { x, y } = turnedSize(frame, canvas);
  const reach = (middle: number, size: number) => Math.max(size / 2 - middle, middle + size / 2 - 1);
  return Math.max(reach(frame.x / canvas.width, x), (reach(frame.y / canvas.height, y) * canvas.height) / canvas.width) > 0.001;
}

/** The width and height that a turned frame takes, as shares of the canvas's. */
function turnedSize({ width, height, angle }: TextFrame, canvas: CanvasSize): Point {
  const turn = (angle * Math.PI) / 180;
  const [cos, sin] = [Math.abs(Math.cos(turn)), Math.abs(Math.sin(turn))];
  return { x: (width * cos + height * sin) / canvas.width, y: (width * sin + height * cos) / canvas.height };
}

/** Turned by clockwise degrees. It jumps to straight and to halfway between. */
export function turnedText(text: Pick<CollageText, "angle">, by: number): Place {
  const angle = text.angle + by;
  const nearest = Math.round(angle / 45) * 45;
  return { angle: Math.abs(angle - nearest) <= SNAP_DEGREES ? nearest : angle };
}
