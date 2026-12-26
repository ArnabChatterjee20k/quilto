import type { Outline, Point } from "@quilto/engine";
import { outlinePath } from "./outline-path.ts";
import type { ScreenBox } from "./photo-picking.ts";
import { fromMiddle, middleOf } from "./tile-frame.ts";

const MARK_SIZE = 22;
/** The top right first. */
const CORNERS = [[1, -1], [-1, -1], [1, 1], [-1, 1]] as const;
/** A closed padlock in a 24 by 24 square. */
export const PADLOCK = "M8 11V8.5a4 4 0 0 1 8 0V11h.5A1.5 1.5 0 0 1 18 12.5v4a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 16.5v-4A1.5 1.5 0 0 1 7.5 11zm1.7 0h4.6V8.5a2.3 2.3 0 0 0-4.6 0z";

/**
 * Draws a padlock in the top right corner of each locked photo, or in another one if that is outside the collage or under another photo. They are on a canvas of their own, so they are never
 * part of the collage. Photos that overlap go bottom first, and hide the marks under them. Locked ones are enough otherwise.
 */
export function drawLockMarks(marks: HTMLCanvasElement, area: HTMLElement, photos: readonly { box: ScreenBox; isLocked: boolean }[], cornerRadius: number, outline: Outline, collage: ScreenBox, isInShape: (at: Point) => boolean = () => true): void {
  const firstLocked = photos.findIndex(({ isLocked }) => isLocked);
  marks.hidden = firstLocked < 0;
  if (marks.hidden) return;
  const width = Math.round(area.clientWidth * devicePixelRatio);
  const height = Math.round(area.clientHeight * devicePixelRatio);
  if (marks.width !== width) marks.width = width;
  if (marks.height !== height) marks.height = height;
  const context = marks.getContext("2d")!;
  context.resetTransform();
  context.clearRect(0, 0, width, height);
  const padlock = new Path2D(PADLOCK);
  const middles = photos.map(({ box }) => ({ ...middleOf(box), reach: Math.hypot(box.width, box.height) / 2 }));
  for (const [i, { box: { x, y, width, height, angle }, isLocked }] of photos.entries()) {
    if (i < firstLocked) continue;
    // Drawn from the photo's middle, turned with it.
    const radians = (angle * Math.PI) / 180;
    const [cos, sin] = [Math.cos(radians) * devicePixelRatio, Math.sin(radians) * devicePixelRatio];
    context.setTransform(cos, sin, -sin, cos, (x + width / 2) * devicePixelRatio, (y + height / 2) * devicePixelRatio);
    context.globalCompositeOperation = "destination-out";
    context.fill(outlinePath(outline, width, height, outline === "circle" ? cornerRadius : 0));
    if (!isLocked) continue;
    context.globalCompositeOperation = "source-over";
    const side = Math.min(width, height);
    const size = Math.min(MARK_SIZE, side / 2.5);
    const inset = Math.min(6, side / 10) + Math.min(cornerRadius, side / 2) * 0.3; // Inside the rounded corner.
    const [fromSide, fromTop] = [width / 2 - inset - size / 2, (outline === "hexagon" ? height / 4 : height / 2 - inset) - size / 2];
    // Where a shape cuts all corners off, the middle is left.
    const places = [...CORNERS, [0, 0] as const].map(([sideX, sideY]) => ({ x: sideX * fromSide, y: sideY * fromTop })).map((mark) => ({
      ...mark,
      middle: {
        x: x + width / 2 + mark.x * Math.cos(radians) - mark.y * Math.sin(radians),
        y: y + height / 2 + mark.x * Math.sin(radians) + mark.y * Math.cos(radians),
      },
    })).filter(({ middle }) => {
      const [left, top] = [middle.x - size / 2 - collage.x, middle.y - size / 2 - collage.y];
      return left >= 0 && top >= 0 && left + size <= collage.width && top + size <= collage.height && [[0, 0], ...CORNERS].every(([across, down]) => isInShape({ x: middle.x + (across! * size) / 2, y: middle.y + (down! * size) / 2 }));
    });
    // Most photos are far away, and with many of them only this first look is quick enough for every frame.
    const { x: middleX, y: middleY, reach } = middles[i]!;
    const above = photos.filter((_, other) => {
      if (other <= i) return false;
      const { x, y, reach: otherReach } = middles[other]!;
      return (x - middleX) ** 2 + (y - middleY) ** 2 < (reach + otherReach) ** 2;
    });
    const place = places.find(({ middle }) => !above.some(({ box }) => isNear(box, middle, size / 2))) ?? places[0];
    if (!place) continue;
    drawPadlock(context, padlock, place.x - size / 2, place.y - size / 2, size);
  }
}

export function drawPadlock(context: CanvasRenderingContext2D, padlock: Path2D, x: number, y: number, size: number): void {
  context.save();
  context.translate(x, y);
  context.scale(size / 24, size / 24);
  context.fillStyle = "rgb(22 22 23 / 82%)";
  context.beginPath();
  context.roundRect(0, 0, 24, 24, 7);
  context.fill();
  context.fillStyle = "#f4f3f1";
  context.fill(padlock, "evenodd");
  context.restore();
}

function isNear(box: ScreenBox, at: Point, distance: number): boolean {
  const { x, y } = fromMiddle(box, at);
  return Math.abs(x) < box.width / 2 + distance && Math.abs(y) < box.height / 2 + distance;
}
