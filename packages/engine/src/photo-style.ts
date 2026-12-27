import { turned } from "./arrangement.ts";
import type { Color } from "./background.ts";
import type { Collage, Outline } from "./collage.ts";
import { cornerRadiusOf, outlineOf } from "./outline.ts";
import { seedOf } from "./photo-effects.ts";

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
  /**
   * As of a print that lies on something, under a lamp at the upper left: also dark and close where the paper touches, to the lower right,
   * and farther away at one of the lower corners, which curls up a little. The more the tile is turned, the more it does.
   */
  readonly lying?: true;
}

/**
 * A frame takes its room from the photo and never grows outward. So gaps, layouts, tiles and handles stay as they are,
 * and the photo is cropped to what is left: see `photoArea`.
 */
export type PhotoFrame =
  /**
   * An even line in one color. What is see-through in a photo stays see-through. `edge` is its width along the outline of a
   * shape, where that is wider than between the photos. `most` is how much of a tile's short side it takes at most. Without
   * it that is little, as in the presets and in every collage from before there were wide borders.
   */
  | { readonly kind: "border"; readonly width: number; readonly color: Color; readonly edge?: number; readonly most?: number }
  /** An even white edge, on white paper. */
  | { readonly kind: "print"; readonly width: number }
  /** Warm white paper with a lower edge that is wider than `width`, as on an instant photo. */
  | { readonly kind: "paper"; readonly width: number }
  /** Two thin lines in one color, with the background between them. */
  | { readonly kind: "double"; readonly width: number; readonly color: Color }
  /** A frame in one color around a wide white mat, as on a wall. */
  | { readonly kind: "framed"; readonly width: number; readonly color: Color }
  /** Black film with see-through holes along the two long sides. */
  | { readonly kind: "film"; readonly width: number }
  /** White paper with the edge of a stamp. */
  | { readonly kind: "stamp"; readonly width: number }
  /** White paper held by a strip of tape in one color. The tape reaches past the paper, so the paper begins lower than the tile. */
  | { readonly kind: "tape"; readonly width: number; readonly color: Color }
  /** White paper under a round magnet, which lies wholly on it and covers no photo. Without a color for all, each photo has one of `magnetColors` and keeps it. */
  | { readonly kind: "magnet"; readonly width: number; readonly color?: Color }
  /** Warm paper with a torn edge. */
  | { readonly kind: "torn"; readonly width: number };

export const frameKinds = ["border", "print", "paper", "double", "framed", "film", "stamp", "tape", "torn", "magnet"] as const satisfies readonly PhotoFrame["kind"][];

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
const MOST = { softness: 0.25, distance: 0.08, border: 0.05, print: 0.08, paper: 0.05, double: 0.05, framed: 0.12, film: 0.13, stamp: 0.07, tape: 0.07, magnet: 0.07, torn: 0.07 };
/** Of its tile, or of the part of it within the outline, a photo keeps at least this much inside a wide border. */
const LEFT_IN_WIDE_BORDER = 0.6;
/** Of the edge along a shape. More would leave little of a small photo there. */
export const MOST_ALONG_SHAPE = 0.2;
/** Times the paper frame's width. */
const PAPER_LOWER_EDGE = 3.5;
/** Between two pictures on film, as a part of the frame's width. */
const FILM_BETWEEN = 0.2;
/** The paper above a photo under a magnet, in widths of the frame. The magnet fits on it, so it covers no photo. */
const MAGNET_EDGE = 3;
/** Red, yellow, blue and green. */
export const magnetColors: readonly Color[] = [[0.886, 0.282, 0.239, 1], [0.965, 0.773, 0.184, 1], [0.184, 0.435, 0.788, 1], [0.243, 0.62, 0.384, 1]];
/** So many magnets are restless. From here on about every third photo has one. */
const MANY_MAGNETS = 40;

/** Which of `magnetColors` holds a photo. -1 is the color that was chosen for all, and -2 none. A photo always gets the same one. */
export function magnetOf({ color }: Extract<PhotoFrame, { readonly kind: "magnet" }>, photoId: string, photoCount: number): number {
  const seed = seedOf(photoId);
  if (photoCount >= MANY_MAGNETS && seed % 3 !== 0) return -2;
  return color ? -1 : Math.floor(seed / 3) % magnetColors.length;
}

/** In a circle or hexagon, as a part of its width. */
const FILM_WITHOUT_HOLES = 0.4;
/** What a frame has at its outer edge that isn't paper: a line, a bar, or what is cut or torn off. As parts of its width. */
export const frameRims = { double: 0.28, framed: 0.32, stamp: 0.27, torn: 0.6 } as const;
const WHITE_PAPER: Color = [1, 1, 1, 1];
const WARM_PAPER: Color = [0.985, 0.975, 0.95, 1];
const BLACK_FILM: Color = [0.085, 0.08, 0.078, 1];
const NOTHING: Color = [0, 0, 0, 0];

/** Film, a stamp and the like have sharp corners themselves. In them, the corner radius rounds the photo. */
const hasSharpCorners = (frame: PhotoFrame | undefined) => frame !== undefined && ["film", "stamp", "tape", "torn", "magnet"].includes(frame.kind);

/** The corner radius of the tiles with their frames, where `cornerRadiusOf` is what the person chose. */
export function tileCornerRadiusOf(collage: Collage): number {
  return outlineOf(collage) === "rectangle" && hasSharpCorners(visiblePhotoStyle(collage.photoStyle).frame) ? 0 : cornerRadiusOf(collage);
}

/** How wide a frame is drawn at the sides without holes, tape or a wider lower edge. */
function edgeOf(tileWidth: number, tileHeight: number, frame: PhotoFrame | undefined, outline: Outline): number {
  if (!frame) return 0;
  if (frame.kind === "border" && frame.most !== undefined) return Math.min(shareOf(tileWidth, tileHeight, frame.width, frame.most), widestBorder(tileWidth, tileHeight, outline));
  // Without its holes, all of it would look heavy.
  return shareOf(tileWidth, tileHeight, frame.width, MOST[frame.kind]) * (frame.kind === "film" && outline !== "rectangle" ? FILM_WITHOUT_HOLES : 1);
}

function shareOf(width: number, height: number, length: number, most: number): number {
  return length > 0 ? Math.min(length, Math.max(0, Math.min(width, height)) * most) : 0;
}

/** How wide a frame is where the outline of a shape cuts this tile. */
export function edgeAlongShape(tileWidth: number, tileHeight: number, frame: PhotoFrame): number {
  const even = edgeOf(tileWidth, tileHeight, frame, "rectangle");
  return frame.kind === "border" && frame.edge !== undefined ? Math.max(even, shareOf(tileWidth, tileHeight, frame.edge, MOST_ALONG_SHAPE)) : even;
}

/** The widest this kind of frame gets around a tile. Asking for more changes nothing. */
export function widestFrame(kind: PhotoFrame["kind"], tileWidth: number, tileHeight: number): number {
  return shareOf(tileWidth, tileHeight, Infinity, MOST[kind]);
}

/** The widest a border gets, however large its `most` is. */
export function widestBorder(tileWidth: number, tileHeight: number, outline: Outline): number {
  if (!(tileWidth > 0 && tileHeight > 0)) return 0;
  // In a hexagon, it takes more of the height: see `photoArea`.
  const height = outline === "hexagon" ? (tileHeight * tileWidth) / Math.hypot(tileWidth, tileHeight / 2) : tileHeight;
  // Solves (width - 2 * edge) * (height - 2 * edge) = left * width * height.
  const sum = tileWidth + height;
  return (sum - Math.sqrt(sum ** 2 - 4 * (1 - LEFT_IN_WIDE_BORDER) * tileWidth * height)) / 4;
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
  const edge = edgeOf(tileWidth, tileHeight, frame, outline);
  if (outline === "hexagon") {
    // Straight across a slanted side the frame is as wide as at the upright ones, so it takes more of the height.
    const upperEdge = edge > 0 ? (edge * Math.hypot(tileWidth, tileHeight / 2)) / tileWidth : 0;
    return { x: edge, y: upperEdge, width: tileWidth - edge * 2, height: tileHeight - upperEdge * 2, cornerRadius: 0 };
  }
  if (outline === "circle") {
    const width = tileWidth - edge * 2, height = tileHeight - edge * 2;
    return { x: edge, y: edge, width, height, cornerRadius: Math.max(0, Math.min(radius - edge, width / 2, height / 2)) };
  }
  const isFilm = frame?.kind === "film";
  const isUpright = tileHeight > tileWidth;
  const side = isFilm && !isUpright ? edge * FILM_BETWEEN : edge;
  const upperEdge = isFilm && isUpright ? edge * FILM_BETWEEN : frame?.kind === "tape" ? edge * 2 : frame?.kind === "magnet" ? edge * MAGNET_EDGE : edge;
  const lowerEdge = Math.max(strip, frame?.kind === "paper" ? edge * PAPER_LOWER_EDGE : isFilm ? upperEdge : edge);
  const width = tileWidth - side * 2, height = tileHeight - upperEdge - lowerEdge;
  return { x: side, y: upperEdge, width, height, cornerRadius: Math.max(0, Math.min(hasSharpCorners(frame) ? radius : radius - edge, width / 2, height / 2)) };
}

/** How much at the upper and the lower end of a photo's strip isn't paper, so nothing can be written there. */
export function rimsOfStrip(tileWidth: number, tileHeight: number, frame: PhotoFrame | undefined): readonly [above: number, below: number] {
  if (!frame || !(frame.kind in frameRims)) return [0, 0];
  const rim = edgeOf(tileWidth, tileHeight, frame, "rectangle") * frameRims[frame.kind as keyof typeof frameRims];
  return [frame.kind === "double" ? rim : 0, rim]; // Its second line is around the photo.
}

/** What casts the shadow of a tile, from its top left corner, and how deep the frame's edge can be cut into. */
export function paperArea(tileWidth: number, tileHeight: number, frame: PhotoFrame | undefined, outline: Outline): Omit<PhotoArea, "cornerRadius"> & { readonly cutInto: number } {
  const edge = edgeOf(tileWidth, tileHeight, frame, outline);
  const above = outline !== "rectangle" ? 0 : frame?.kind === "tape" ? edge : 0;
  return { x: 0, y: above, width: tileWidth, height: tileHeight - above, cutInto: frame?.kind === "stamp" || frame?.kind === "torn" ? edge : 0 };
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

/** At most, where the corner curls up. */
export const LYING = { softer: 1.45, farther: 2.7 } as const;

/** The shadow of one tile. `reach` is how far from the tile anything of it can be seen. */
export function photoShadow(tileWidth: number, tileHeight: number, shadow: PhotoShadow): { deviation: number; distance: number; reach: number } {
  const deviation = shareOf(tileWidth, tileHeight, shadow.softness, MOST.softness) / 2;
  const distance = shareOf(tileWidth, tileHeight, shadow.distance, MOST.distance);
  return { deviation, distance, reach: shadow.lying ? deviation * 4 * LYING.softer + distance * LYING.farther : deviation * 4 + distance };
}

/** What a frame is made of. */
export interface FrameMaterial {
  readonly color: Color;
  /** It also lies under the photo, where that is see-through. */
  readonly isPaper: boolean;
  /** Of the lines, the outer frame or the tape. */
  readonly secondColor: Color;
}

/** `behind` is the color between two lines when captions are there. Without captions the background is. */
export function frameMaterial(frame: PhotoFrame, behind: Color = NOTHING): FrameMaterial {
  switch (frame.kind) {
    case "border": return { color: frame.color, isPaper: false, secondColor: NOTHING };
    case "double": return { color: behind, isPaper: false, secondColor: frame.color };
    case "framed":
    case "magnet": return { color: WHITE_PAPER, isPaper: true, secondColor: frame.color ?? magnetColors[0]! };
    case "tape": return { color: WHITE_PAPER, isPaper: true, secondColor: frame.color };
    case "print":
    case "stamp": return { color: WHITE_PAPER, isPaper: true, secondColor: NOTHING };
    case "film": return { color: BLACK_FILM, isPaper: true, secondColor: NOTHING };
    case "paper":
    case "torn": return { color: WARM_PAPER, isPaper: true, secondColor: NOTHING };
  }
}
