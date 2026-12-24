import { textLimits } from "@quilto/engine";
import type { CanvasSize, CollageText, Point, SnapGuide } from "@quilto/engine";
import type { TextFrame } from "./text-drawing.ts";
import type { FrameHandle } from "./tile-frame.ts";

type Place = Partial<Pick<CollageText, "x" | "y" | "width" | "size" | "angle">>;

/** Smaller ones can't be read, and are hard to pick up again. */
export const SMALLEST_TEXT = 0.015;
const SNAP_DEGREES = 4;

/** The text moved by canvas pixels. Its middle jumps to the canvas's within `snapDistance`. */
export function movedText(text: CollageText, canvas: CanvasSize, dx: number, dy: number, snapDistance: number): { readonly place: Place; readonly guides: readonly SnapGuide[] } {
  const guides: SnapGuide[] = [];
  const along = (axis: "x" | "y", by: number) => {
    const [length, across] = axis === "x" ? [canvas.width, canvas.height] : [canvas.height, canvas.width];
    const middle = Math.max(0, Math.min(length, text[axis] * length + by));
    if (Math.abs(middle - length / 2) > snapDistance || snapDistance === 0) return middle / length;
    guides.push({ axis, at: length / 2, from: 0, to: across });
    return 0.5;
  };
  return { place: { x: along("x", dx), y: along("y", dy) }, guides };
}

/**
 * The text with a corner or side dragged by canvas pixels. The opposite one stays. A corner makes letters larger and
 * breaks no line, and a side makes lines longer, but never shorter than `narrowest`, a share of the canvas's width. `frame` is where the text is.
 */
export function resizedText(text: CollageText, frame: TextFrame, canvas: CanvasSize, handle: Exclude<FrameHandle, "turn" | "n" | "s">, dx: number, dy: number, narrowest: number): Place {
  const turn = (frame.angle * Math.PI) / 180;
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  const [right, down] = [dx * cos + dy * sin, dy * cos - dx * sin];
  const sideX = handle.endsWith("w") ? -1 : 1;
  const sideY = handle.startsWith("n") ? -1 : handle.startsWith("s") ? 1 : 0;
  const fromCorner = { x: sideX * frame.width, y: sideY * frame.height };
  const middleMoved = (width: number, height: number): Place => {
    const [byX, byY] = [(sideX * (width - frame.width)) / 2, (sideY * (height - frame.height)) / 2];
    return { x: (frame.x + byX * cos - byY * sin) / canvas.width, y: (frame.y + byX * sin + byY * cos) / canvas.height };
  };
  if (sideY === 0) {
    const width = Math.max(narrowest * canvas.width, Math.min(textLimits.maxWidth * canvas.width, frame.width + sideX * right));
    return { ...middleMoved(width, frame.height), width: width / canvas.width };
  }
  const asked = 1 + (right * fromCorner.x + down * fromCorner.y) / (fromCorner.x ** 2 + fromCorner.y ** 2);
  const scale = Math.max(Math.min(1, SMALLEST_TEXT / text.size), textLimits.minWidth / text.width, Math.min(asked, textLimits.maxSize / text.size, textLimits.maxWidth / text.width));
  return { ...middleMoved(frame.width * scale, frame.height * scale), width: text.width * scale, size: text.size * scale };
}

/** Turned by clockwise degrees. It jumps to straight and to halfway between. */
export function turnedText(text: CollageText, by: number): Place {
  const angle = text.angle + by;
  const nearest = Math.round(angle / 45) * 45;
  return { angle: Math.abs(angle - nearest) <= SNAP_DEGREES ? nearest : angle };
}
