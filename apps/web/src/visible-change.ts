import { cornerRadiusOf, figuresOf, isInOutline, isSame, outlineOf, photoArea, photoShadow, stackLevels, tileCornerRadiusOf } from "@quilto/engine";
import type { Background, Collage, Color, TilePlacements } from "@quilto/engine";
import { colorsOf } from "./background-choices.ts";
import { seenColorOf } from "./photo-style-choices.ts";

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
/** Of the canvas, so that another background is noticed. Thin lines between photos count, but not corners that are hardly round. */
const LEAST_BACKGROUND = 0.002;
/** So many points are looked at along each side of the canvas. */
const POINTS = 120;

/** Whether a person who sees both pictures one after the other notices a change. A corner that is a little rounder is none, nor is a shadow on black, or another background behind photos that hide it. */
export function looksDifferent(one: PlacedCollage, other: PlacedCollage, isSeeThrough: (photoId: string) => boolean = () => false): boolean {
  const { photoIds, placements, angles } = one.tiles;
  const { canvas, background } = one.collage;
  const outline = outlineOf(one.collage);
  if (!isSame(one.collage.within, other.collage.within)) return true;
  if (canvas.width !== other.collage.canvas.width || canvas.height !== other.collage.canvas.height || outline !== outlineOf(other.collage)) return true;
  if (!isSame(figuresOf(one.collage), figuresOf(other.collage))) return true;
  if (photoIds.length !== other.tiles.photoIds.length || photoIds.some((id, i) => id !== other.tiles.photoIds[i])) return true;
  const isOtherBackground = !isSame(background, other.collage.background) || !isSame(one.collage.patternOnTop, other.collage.patternOnTop)
    || !isSame(one.collage.pageAmong, other.collage.pageAmong);
  if (photoIds.length === 0) return isOtherBackground;

  const side = medianSide(placements);
  const unit = Math.min(canvas.width / 1000, side / USUAL_SIDE);
  if (placements.some((length, i) => Math.abs(length - other.tiles.placements[i]!) >= LEAST.move * unit)) return true;
  if (angles.some((angle, i) => Math.abs(angle - other.tiles.angles[i]!) >= 1)) return true;

  if (isOtherBackground && (showsBackground(one) || showsBackground(other) || photoIds.some(isSeeThrough))) return true;

  const behind = "kind" in background ? seenColors(background) : [background];
  const [before, after] = [edgesOf(one.collage, side), edgesOf(other.collage, side)];
  if (Math.abs(before.corner - after.corner) >= LEAST_CORNER * side) return true;
  if (Math.abs(before.frame - after.frame) >= LEAST.frame * unit || Math.abs(before.lowerFrame - after.lowerFrame) >= LEAST.frame * unit) return true;
  if (before.shape !== after.shape && Math.max(before.frame, after.frame) >= LEAST.frame * unit) return true;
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
    color: frame && seenColorOf(frame),
    shape: frame && !["border", "print", "paper"].includes(frame.kind) ? frame.kind : undefined, // The others are told by their size.
    darker: (shadow?.strength ?? 0) / 2, // About half of it is left at the edge.
    softness: deviation * 2,
    distance,
  };
}

function showsBackground({ collage, tiles: { placements, angles } }: PlacedCollage): boolean {
  if (figuresOf(collage)) return true; // Around them.
  const { width, height } = collage.canvas;
  const outline = outlineOf(collage);
  const radius = outline === "rectangle" ? tileCornerRadiusOf(collage) : 0;
  let left = width * height * (1 - LEAST_BACKGROUND);
  for (let i = 0; i < placements.length; i += 4) {
    const round = Math.min(radius, placements[i + 2]! / 2, placements[i + 3]! / 2);
    left -= placements[i + 2]! * placements[i + 3]! * shareOf(outline) - (4 - Math.PI) * round ** 2;
  }
  if (left > 0) return true;
  // Photos can be on top of each other, or partly outside.
  const isCovered = new Uint8Array(POINTS * POINTS);
  for (let i = 0; i < placements.length; i += 4) {
    const [across, down] = [placements[i + 2]!, placements[i + 3]!];
    const [middleX, middleY, reach] = [placements[i]! + across / 2, placements[i + 1]! + down / 2, Math.hypot(across, down) / 2];
    const turn = (-(angles[i / 4] ?? 0) * Math.PI) / 180, [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    const range = (middle: number, side: number) => [Math.max(0, Math.floor(((middle - reach) / side) * POINTS)), Math.min(POINTS, Math.ceil(((middle + reach) / side) * POINTS))] as const;
    const [[left, right], [top, bottom]] = [range(middleX, width), range(middleY, height)];
    for (let row = top; row < bottom; row++)
      for (let column = left; column < right; column++) {
        const [x, y] = [((column + 0.5) / POINTS) * width - middleX, ((row + 0.5) / POINTS) * height - middleY];
        if (isInOutline(x * cos - y * sin, x * sin + y * cos, across, down, outline)) isCovered[row * POINTS + column] = 1;
      }
  }
  return isCovered.reduce((sum, one) => sum + one, 0) < isCovered.length * (1 - LEAST_BACKGROUND);
}

const shareOf = (outline: string) => (outline === "hexagon" ? 3 / 4 : outline === "circle" ? Math.PI / 4 : 1);

function hasRoom(placements: ArrayLike<number>, outline: string, canvasArea: number): boolean {
  let covered = 0;
  for (let i = 0; i < placements.length; i += 4) covered += placements[i + 2]! * placements[i + 3]! * shareOf(outline);
  return covered < canvasArea * (1 - LEAST_ROOM);
}

/** What a picture shows isn't known here, so it counts as gray too. */
function seenColors(background: Background): readonly Color[] {
  const colors = colorsOf(background);
  return background.kind === "photo" || background.kind === "image" ? [...colors, [0.5, 0.5, 0.5, 1]] : colors;
}

function hasNewColor(colors: readonly Color[], others: readonly Color[]): boolean {
  return colors.some((color) => others.every((other) => Math.max(...[0, 1, 2].map((i) => Math.abs(color[i]! - other[i]!))) >= LEAST_COLOR));
}
