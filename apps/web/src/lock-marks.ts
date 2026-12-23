import type { ScreenBox } from "./photo-picking.ts";

const MARK_SIZE = 22;
/** A closed padlock in a 24 by 24 square. */
const PADLOCK = "M8 11V8.5a4 4 0 0 1 8 0V11h.5A1.5 1.5 0 0 1 18 12.5v4a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 16.5v-4A1.5 1.5 0 0 1 7.5 11zm1.7 0h4.6V8.5a2.3 2.3 0 0 0-4.6 0z";

/** Draws a padlock in the top right corner of each box. They are on a canvas of their own, so they are never part of the collage. */
export function drawLockMarks(marks: HTMLCanvasElement, area: HTMLElement, boxes: readonly ScreenBox[], cornerRadius: number): void {
  marks.hidden = boxes.length === 0;
  if (marks.hidden) return;
  const width = Math.round(area.clientWidth * devicePixelRatio);
  const height = Math.round(area.clientHeight * devicePixelRatio);
  if (marks.width !== width) marks.width = width;
  if (marks.height !== height) marks.height = height;
  const context = marks.getContext("2d")!;
  context.resetTransform();
  context.clearRect(0, 0, width, height);
  const padlock = new Path2D(PADLOCK);
  for (const { x, y, width, height } of boxes) {
    const side = Math.min(width, height);
    const size = Math.min(MARK_SIZE, side / 2.5);
    const inset = Math.min(6, side / 10) + Math.min(cornerRadius, side / 2) * 0.3; // Inside the rounded corner.
    const left = x + width - inset - size;
    const top = y + inset;
    if (left > area.clientWidth || top > area.clientHeight || left + size < 0 || top + size < 0) continue;
    const scale = (size / 24) * devicePixelRatio;
    context.setTransform(scale, 0, 0, scale, left * devicePixelRatio, top * devicePixelRatio);
    context.fillStyle = "rgb(22 22 23 / 82%)";
    context.beginPath();
    context.roundRect(0, 0, 24, 24, 7);
    context.fill();
    context.fillStyle = "#f4f3f1";
    context.fill(padlock, "evenodd");
  }
}
