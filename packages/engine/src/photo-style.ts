import { turned } from "./arrangement.ts";
import type { Color } from "./background.ts";
import type { Collage, Outline } from "./collage.ts";

/*
 * Lengths are in canvas pixels, as for the gap and the corner radius. On small photos they are held back to a share of
 * the photo's short side, so that a style made for 5 photos still looks right with 1,000. `photoArea` and `photoShadow`
 * give the lengths that are drawn.
 */

/**
 * A black shadow with the shape of the whole tile, straight below it on the canvas however the tile is turned.
 * It falls on the background and on every tile near it on a lower level: see `stackLevels`. So tiles that only touch
 * don't shade each other, unless one of them is raised by lying on another tile.
 */
export interface PhotoShadow {
  /** Opacity where nothing is faded: 0 (none) to 1 (black). */
  readonly strength: number;
  /** The width of the faded edge. It is a Gaussian with half of this as its standard deviation. 0 is a sharp edge. */
  readonly softness: number;
  /** How far down the shadow lies. */
  readonly distance: number;
}

/**
 * A frame takes its room from the photo and never grows outward. So gaps, layouts, tiles and handles stay as they are,
 * and the photo is cropped to what is left: see `photoArea`.
 */
export type PhotoFrame =
  /** An even line in one color. What is see-through in a photo stays see-through. */
  | { readonly kind: "border"; readonly width: number; readonly color: Color }
  /** An even white edge, on white paper. */
  | { readonly kind: "print"; readonly width: number }
  /** Warm white paper with a lower edge that is wider than `width`, as on an instant photo. */
  | { readonly kind: "paper"; readonly width: number };

/** How every photo of a collage looks. */
export interface PhotoStyle {
  readonly shadow?: PhotoShadow;
  readonly frame?: PhotoFrame;
}

/** Leaves out what would not show, so that it costs nothing. */
export function visiblePhotoStyle({ shadow, frame }: PhotoStyle = {}): PhotoStyle {
  return { ...(shadow && shadow.strength > 0 ? { shadow } : {}), ...(frame && frame.width > 0 ? { frame } : {}) };
}

/** The style that is drawn. Strips for captions without a frame are in one that takes no room itself. */
export function drawnPhotoStyle({ photoStyle, captionStrips }: Pick<Collage, "photoStyle" | "captionStrips">): PhotoStyle {
  const visible = visiblePhotoStyle(photoStyle);
  return captionStrips && !visible.frame ? { ...visible, frame: { kind: "border", width: 0, color: captionStrips.color } } : visible;
}

/** How high the strip under a photo is. */
export const stripUnder = ({ captionStrips }: Pick<Collage, "captionStrips">, index: number) => captionStrips?.heights[index] ?? 0;

/** What parsePhotoStyle accepts. */
export const photoStyleLimits = {
  maxShadowSoftness: 1000,
  maxShadowDistance: 1000,
  maxFrameWidth: 1000,
} as const;

/** Most of the tile's short side that each length takes. */
const MOST = { softness: 0.25, distance: 0.08, border: 0.05, print: 0.08, paper: 0.05 };
/** Times the paper frame's width. */
const PAPER_LOWER_EDGE = 3.5;
const WHITE_PAPER: Color = [1, 1, 1, 1];
const WARM_PAPER: Color = [0.985, 0.975, 0.95, 1];

function shareOf(width: number, height: number, length: number, most: number): number {
  return length > 0 ? Math.min(length, Math.max(0, Math.min(width, height)) * most) : 0;
}

/** The widest this kind of frame gets around a tile. Asking for more changes nothing. */
export function widestFrame(kind: PhotoFrame["kind"], tileWidth: number, tileHeight: number): number {
  return shareOf(tileWidth, tileHeight, Infinity, MOST[kind]);
}

/** Where the photo is inside its tile, from the tile's top left corner before turning. */
export interface PhotoArea {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly cornerRadius: number;
}

/**
 * The part of a tile the photo fills. Without a frame that is all of it. Give its size to `coverCrop`, and
 * `photoInTile` to what moves the photo or shows all of it. Its corners have the same center as the tile's, unless it is too small for that.
 * In a hexagon or circle the photo has the same outline as the tile, and paper has no wider lower edge: it would not
 * look like an instant photo. Give a circle its corner radius as well: see `cornerRadiusOf`. `strip` is what `stripUnder` gives.
 */
export function photoArea(
  tileWidth: number, tileHeight: number, tileCornerRadius: number, frame: PhotoFrame | undefined, outline: Outline, strip = 0,
): PhotoArea {
  const radius = Math.max(0, Math.min(tileCornerRadius, tileWidth / 2, tileHeight / 2)) || 0;
  const edge = frame ? shareOf(tileWidth, tileHeight, frame.width, MOST[frame.kind]) : 0;
  if (outline === "hexagon") {
    // Straight across a slanted side the frame is as wide as at the upright ones, so it takes more of the height.
    const upperEdge = edge > 0 ? (edge * Math.hypot(tileWidth, tileHeight / 2)) / tileWidth : 0;
    return { x: edge, y: upperEdge, width: tileWidth - edge * 2, height: tileHeight - upperEdge * 2, cornerRadius: 0 };
  }
  const lowerEdge = outline === "rectangle" ? Math.max(strip, frame?.kind === "paper" ? edge * PAPER_LOWER_EDGE : edge) : edge;
  const width = tileWidth - edge * 2, height = tileHeight - edge - lowerEdge;
  return { x: edge, y: edge, width, height, cornerRadius: Math.max(0, Math.min(radius - edge, width / 2, height / 2)) };
}

/** The placement of the photo in a tile, from the placement of the tile. Like that one, it is given as it lies before turning around its own middle. */
export function photoInTile(
  tile: ArrayLike<number>, angle: number, tileCornerRadius: number, frame: PhotoFrame | undefined, outline: Outline, strip = 0,
): [number, number, number, number] {
  const [tileX, tileY, tileWidth, tileHeight] = Array.from(tile) as [number, number, number, number];
  const { x, y, width, height } = photoArea(tileWidth, tileHeight, tileCornerRadius, frame, outline, strip);
  const fromMiddle = turned(x + (width - tileWidth) / 2, y + (height - tileHeight) / 2, angle);
  return [tileX + (tileWidth - width) / 2 + fromMiddle.x, tileY + (tileHeight - height) / 2 + fromMiddle.y, width, height];
}

/** The shadow of one tile. */
export function photoShadow(tileWidth: number, tileHeight: number, shadow: PhotoShadow): { deviation: number; distance: number } {
  return {
    deviation: shareOf(tileWidth, tileHeight, shadow.softness, MOST.softness) / 2,
    distance: shareOf(tileWidth, tileHeight, shadow.distance, MOST.distance),
  };
}

/** The frame's color, and whether it also lies under the photo, where that is see-through. */
export function frameMaterial(frame: PhotoFrame): { readonly color: Color; readonly isPaper: boolean } {
  switch (frame.kind) {
    case "border": return { color: frame.color, isPaper: false };
    case "print": return { color: WHITE_PAPER, isPaper: true };
    case "paper": return { color: WARM_PAPER, isPaper: true };
  }
}
