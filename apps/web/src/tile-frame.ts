import type { Point, SnapGuide, TileHandle, View } from "@quilto/engine";
import type { ScreenBox } from "./photo-picking.ts";

export type FrameHandle = TileHandle | "turn";

/** How far above the photo the handle that turns it is. Lengths are in CSS pixels. */
const TURN_DISTANCE = 30;
/** Sides shorter than this have no handle, which leaves room for the corners. */
const SHORTEST_SIDE = 56;
/** Where each handle is: from the photo's middle, in half widths and heights. */
const PLACES: readonly (readonly [TileHandle, number, number])[] = [
  ["nw", -1, -1], ["n", 0, -1], ["ne", 1, -1], ["e", 1, 0], ["se", 1, 1], ["s", 0, 1], ["sw", -1, 1], ["w", -1, 0],
];
const RESIZE_CURSORS = ["ns-resize", "nesw-resize", "ew-resize", "nwse-resize"];

/** The box of a text has no handle at the top and bottom, because its height follows from its lines. A sticker keeps its shape, so it has corners only. */
export type FrameKind = "photo" | "text" | "sticker";

/**
 * The handle within `reach` of a point. Inside the photo they reach a quarter of its side at most,
 * so the middle of a small photo is still there to move it.
 */
export function handleAt(box: ScreenBox, at: Point, reach: number, area: WindowSize, kind: FrameKind = "photo"): FrameHandle | undefined {
  const { x, y } = fromMiddle(box, at);
  const [halfWidth, halfHeight] = [box.width / 2, box.height / 2];
  let nearest: FrameHandle | undefined;
  let nearestDistance = Infinity;
  const consider = (handle: FrameHandle, dx: number, dy: number) => {
    const distance = Math.hypot(dx, dy);
    if (Math.max(Math.abs(dx), Math.abs(dy)) > reach || distance >= nearestDistance) return;
    nearest = handle;
    nearestDistance = distance;
  };
  consider("turn", x, y - (halfHeight + TURN_DISTANCE) * (turnsFromBelow(box, area) ? 1 : -1));
  for (const [handle, sideX, sideY] of PLACES) {
    if (isLeftOut(handle, box) || (kind !== "photo" && sideX === 0) || (kind === "sticker" && sideY === 0)) continue;
    const dx = x - sideX * halfWidth;
    const dy = y - sideY * halfHeight;
    if (dx * sideX < -halfWidth / 2 || dy * sideY < -halfHeight / 2) continue;
    consider(handle, dx, dy);
  }
  return nearest;
}

interface WindowSize {
  readonly width: number;
  readonly height: number;
}

/** Puts the handles in the ring around the photo. */
export function showHandles(ring: HTMLElement, box: ScreenBox, area: WindowSize): void {
  ring.toggleAttribute("data-turns-from-below", turnsFromBelow(box, area));
  for (const handle of ring.querySelectorAll<HTMLElement>("[data-handle]")) handle.hidden = isLeftOut(handle.dataset.handle as FrameHandle, box);
}

export function showGuides(lines: readonly HTMLElement[], guides: readonly SnapGuide[], view: View): void {
  lines.forEach((line, i) => {
    const guide = guides[i];
    line.hidden = guide === undefined;
    if (!guide) return;
    const isUpright = guide.axis === "x";
    const at = guide.at * view.scale + (isUpright ? view.offsetX : view.offsetY);
    const from = guide.from * view.scale + (isUpright ? view.offsetY : view.offsetX);
    const length = (guide.to - guide.from) * view.scale;
    line.style.transform = isUpright ? `translate(${at - 0.75}px, ${from}px)` : `translate(${from}px, ${at - 0.75}px)`;
    line.style.width = isUpright ? "1.5px" : `${length}px`;
    line.style.height = isUpright ? `${length}px` : "1.5px";
  });
}

export function cursorFor(handle: FrameHandle, angle: number): string {
  if (handle === "turn") return "grab";
  const [, x, y] = PLACES.find(([name]) => name === handle)!;
  const direction = (Math.atan2(x, -y) * 180) / Math.PI + angle; // Clockwise from up.
  return RESIZE_CURSORS[((Math.round(direction / 45) % 4) + 4) % 4]!;
}

/** Clockwise degrees from right. */
export function directionFrom(middle: Point, at: Point): number {
  return (Math.atan2(at.y - middle.y, at.x - middle.x) * 180) / Math.PI;
}

export const middleOf = ({ x, y, width, height }: ScreenBox): Point => ({ x: x + width / 2, y: y + height / 2 });

/** A point as the photo sees it before it is turned. */
export function fromMiddle(box: ScreenBox, at: Point): Point {
  const middle = middleOf(box);
  const distance = Math.hypot(at.x - middle.x, at.y - middle.y);
  const direction = ((directionFrom(middle, at) - box.angle) * Math.PI) / 180;
  return { x: distance * Math.cos(direction), y: distance * Math.sin(direction) };
}

function isLeftOut(handle: FrameHandle, { width, height }: ScreenBox): boolean {
  if (handle === "n" || handle === "s") return width < SHORTEST_SIDE;
  return (handle === "e" || handle === "w") && height < SHORTEST_SIDE;
}

/** The handle that turns the photo goes to the other side when it would be outside the window. */
function turnsFromBelow(box: ScreenBox, area: WindowSize): boolean {
  const radians = (box.angle * Math.PI) / 180;
  const distance = box.height / 2 + TURN_DISTANCE;
  const isInside = (side: 1 | -1) => {
    const middle = middleOf(box);
    const x = middle.x - Math.sin(radians) * distance * side;
    const y = middle.y + Math.cos(radians) * distance * side;
    return x >= 0 && y >= 0 && x <= area.width && y <= area.height;
  };
  return !isInside(-1) && isInside(1);
}
