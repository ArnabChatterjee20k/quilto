import { cornerRadiusOf, outlineOf, photoArea, photoShadow, stackLevels } from "@quilto/engine";
import type { Background, Collage, Color, TilePlacements } from "@quilto/engine";

/** A collage and where its photos are. */
export interface PlacedCollage {
  readonly collage: Collage;
  readonly tiles: TilePlacements;
}

/** The least that a person notices, in thousandths of the canvas width. On photos narrower than `USUAL_SIDE` it is less, because there are more of them. */
const LEAST = { move: 8, frame: 5, line: 2, shadow: 8 };
const USUAL_SIDE = 230;
/** Of the photo's short side. */
const LEAST_CORNER = 0.05;
/** Of 1: how much darker a shadow makes the background, and how far apart two colors are. */
const LEAST_DARKER = 0.06;
const LEAST_COLOR = 0.15;
/** Of the canvas. With less background in sight there is no room for a shadow. */
const LEAST_ROOM = 0.02;

/** Whether a person who sees both pictures one after the other notices a change. A corner that is a little rounder is none, nor is a shadow on black. */
export function looksDifferent(one: PlacedCollage, other: PlacedCollage): boolean {
  const { photoIds, placements, angles } = one.tiles;
  const { canvas, background } = one.collage;
  const outline = outlineOf(one.collage);
  if (canvas.width !== other.collage.canvas.width || canvas.height !== other.collage.canvas.height || outline !== outlineOf(other.collage)) return true;
  if (JSON.stringify(background) !== JSON.stringify(other.collage.background)) return true;
  if (photoIds.length !== other.tiles.photoIds.length || photoIds.some((id, i) => id !== other.tiles.photoIds[i])) return true;
  if (photoIds.length === 0) return false;

  const side = medianSide(placements);
  const unit = Math.min(canvas.width / 1000, side / USUAL_SIDE);
  if (placements.some((length, i) => Math.abs(length - other.tiles.placements[i]!) >= LEAST.move * unit)) return true;
  if (angles.some((angle, i) => Math.abs(angle - other.tiles.angles[i]!) >= 1)) return true;

  const behind = "kind" in background ? colorsOf(background) : [background];
  const [before, after] = [edgesOf(one.collage, side), edgesOf(other.collage, side)];
  if (Math.abs(before.corner - after.corner) >= LEAST_CORNER * side) return true;
  if (Math.abs(before.frame - after.frame) >= LEAST.frame * unit || Math.abs(before.lowerFrame - after.lowerFrame) >= LEAST.frame * unit) return true;
  // Without a frame, the background is what lies next to the photo. So a thin frame in its color doesn't show.
  const [around, aroundAfter] = [before, after].map(({ frame, color }) => (color && frame >= LEAST.line * unit ? [color] : behind)) as [readonly Color[], readonly Color[]];
  if (hasNewColor(around, aroundAfter) || hasNewColor(aroundAfter, around)) return true;

  if (before.darker < LEAST_DARKER && after.darker < LEAST_DARKER) return false;
  const darker = Math.abs(before.darker - after.darker);
  const isShaped = Math.abs(before.softness - after.softness) >= LEAST.shadow * unit || Math.abs(before.distance - after.distance) >= LEAST.shadow * unit;
  const seenOn = isShaped ? Math.max(before.darker, after.darker) : darker;
  if (seenOn < LEAST_DARKER) return false;
  if (stackLevels(placements, angles, outline).some((level) => level > 0)) return true; // It falls on other photos.
  return hasRoom(placements, outline, canvas.width * canvas.height) && behind.some(([red, green, blue]) => Math.max(red, green, blue) * seenOn >= LEAST_DARKER);
}

function medianSide(placements: ArrayLike<number>): number {
  const sides = Array.from({ length: placements.length / 4 }, (_, i) => Math.min(placements[i * 4 + 2]!, placements[i * 4 + 3]!)).sort((a, b) => a - b);
  return sides[sides.length >> 1] ?? 0;
}

/** What is at the edge of a photo of this size. */
function edgesOf(collage: Collage, side: number) {
  const { frame, shadow } = collage.photoStyle ?? {};
  const outline = outlineOf(collage);
  const radius = Math.min(cornerRadiusOf(collage), side / 2);
  const area = photoArea(side, side, radius, frame, outline);
  const { deviation, distance } = shadow ? photoShadow(side, side, shadow) : { deviation: 0, distance: 0 };
  return {
    corner: outline === "rectangle" ? radius : 0,
    frame: area.x,
    lowerFrame: side - area.y - area.height,
    color: frame && (frame.kind === "border" ? frame.color : ([1, 1, 1, 1] as const)),
    darker: (shadow?.strength ?? 0) / 2, // About half of it is left at the edge.
    softness: deviation * 2,
    distance,
  };
}

function hasRoom(placements: ArrayLike<number>, outline: string, canvasArea: number): boolean {
  const share = outline === "hexagon" ? 3 / 4 : outline === "circle" ? Math.PI / 4 : 1;
  let covered = 0;
  for (let i = 0; i < placements.length; i += 4) covered += placements[i + 2]! * placements[i + 3]! * share;
  return covered < canvasArea * (1 - LEAST_ROOM);
}

function colorsOf(background: Background): readonly Color[] {
  switch (background.kind) {
    case "solid": return [background.color];
    case "linear-gradient":
    case "radial-gradient": return background.stops.map(({ color }) => color);
    case "mesh": return background.points.map(({ color }) => color);
    case "pattern": return [background.color, background.shapeColor];
    case "transparent": return [[1, 1, 1, 1]];
    // What the picture shows isn't known here.
    case "photo":
    case "image": return [background.color, [0.5, 0.5, 0.5, 1]];
  }
}

function hasNewColor(colors: readonly Color[], others: readonly Color[]): boolean {
  return colors.some((color) => others.every((other) => Math.max(...[0, 1, 2].map((i) => Math.abs(color[i]! - other[i]!))) >= LEAST_COLOR));
}
