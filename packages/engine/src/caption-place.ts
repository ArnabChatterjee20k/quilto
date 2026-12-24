import { turned } from "./arrangement.ts";
import type { CanvasSize, Outline } from "./collage.ts";
import { photoArea } from "./photo-style.ts";
import type { PhotoFrame } from "./photo-style.ts";

/** Where the one line of a photo's caption goes, in canvas pixels before it is turned around its middle, by the angle of its tile. */
export interface CaptionPlace {
  /** The middle of its box. */
  readonly x: number;
  readonly y: number;
  /** The most that the box can have. */
  readonly width: number;
  readonly height: number;
  /** The font size. */
  readonly size: number;
  /** In the wide lower border of paper, where it needs nothing behind it. Otherwise it is on the photo. */
  readonly isOnPaper: boolean;
}

/** The font size on a photo, as a part of its short side. */
const PART_OF_PHOTO = 0.08;
/** The largest font size, as a part of the canvas's side if it were a square. */
const PART_OF_CANVAS = 0.028;
/** The font size in the border, as a part of the border's height. */
const PART_OF_BORDER = 0.55;
/** With letters smaller than this part of the usual size, the border is too thin for them. */
const LEAST_IN_BORDER = 0.75;
/** The box's height and the space around it, in font sizes. */
const [BOX_HEIGHT, SPACE] = [1.5, 0.5];
/** What a shape may have lost of its width on each side where the caption is. In a circle or hexagon it goes up until then, and very round paper has no room for it. */
const MOST_LOST = 0.15;
/** How far apart the higher places are, as a part of the box's height. */
const STEP = 0.25;

/** `tile`, `angle` and `tileCornerRadius` are as for `photoInTile`. Undefined when the tile has no size. */
export function captionPlace(
  tile: ArrayLike<number>, angle: number, tileCornerRadius: number, frame: PhotoFrame | undefined, outline: Outline, canvas: CanvasSize,
): CaptionPlace | undefined {
  const captioned = captionedPhoto(tile, angle, tileCornerRadius, frame, outline, canvas);
  if (!captioned) return undefined;
  const { tileWidth, tileHeight, area, usualSize, placed } = captioned;
  const border = tileHeight - area.y - area.height;
  if (frame?.kind === "paper") { // Around circles and hexagons it is too thin.
    const size = Math.min(usualSize, border * PART_OF_BORDER);
    const y = (tileHeight - border) / 2;
    const radius = Math.min(tileCornerRadius || 0, tileWidth / 2, tileHeight / 2);
    const width = Math.min(area.width, widthAt(y + (size * BOX_HEIGHT) / 2, tileWidth, tileHeight, radius, outline));
    if (size >= usualSize * LEAST_IN_BORDER && width >= area.width * (1 - MOST_LOST * 2)) return placed(0, y, width, size, true);
  }
  return onPhoto(captioned, outline, 0);
}

/** Other places for when something lies on the usual one, all on the photo, from its lower edge up. */
export function higherCaptionPlaces(
  tile: ArrayLike<number>, angle: number, tileCornerRadius: number, frame: PhotoFrame | undefined, outline: Outline, canvas: CanvasSize,
): readonly CaptionPlace[] {
  const captioned = captionedPhoto(tile, angle, tileCornerRadius, frame, outline, canvas);
  if (!captioned) return [];
  const step = captioned.usualSize * BOX_HEIGHT * STEP;
  const count = Math.ceil(captioned.area.height / step);
  return Array.from({ length: count }, (_, i) => onPhoto(captioned, outline, i * step)).filter((place) => place !== undefined);
}

type CaptionedPhoto = NonNullable<ReturnType<typeof captionedPhoto>>;

function captionedPhoto(tile: ArrayLike<number>, angle: number, tileCornerRadius: number, frame: PhotoFrame | undefined, outline: Outline, canvas: CanvasSize) {
  const [tileX, tileY, tileWidth, tileHeight] = Array.from(tile) as [number, number, number, number];
  if (!(tileWidth > 0 && tileHeight > 0 && Number.isFinite(tileX + tileY + tileWidth + tileHeight))) return undefined;
  const area = photoArea(tileWidth, tileHeight, tileCornerRadius || 0, frame, outline);
  const usualSize = Math.min(Math.min(area.width, area.height) * PART_OF_PHOTO, Math.sqrt(canvas.width * canvas.height) * PART_OF_CANVAS);
  /** From the middle of the tile. */
  const placed = (x: number, y: number, width: number, size: number, isOnPaper: boolean): CaptionPlace => {
    const fromMiddle = turned(x, y, angle || 0);
    return { x: tileX + tileWidth / 2 + fromMiddle.x, y: tileY + tileHeight / 2 + fromMiddle.y, width, height: size * BOX_HEIGHT, size, isOnPaper };
  };
  return { tileWidth, tileHeight, area, usualSize, placed };
}

/** `up` is how far above the lowest place. Undefined where it would reach out of the photo at the top. */
function onPhoto({ tileWidth, tileHeight, area, usualSize, placed }: CaptionedPhoto, outline: Outline, up: number): CaptionPlace | undefined {
  const [space, height] = [usualSize * SPACE, usualSize * BOX_HEIGHT];
  const lowerEdge = Math.min(area.height / 2 - space, lowestWideEnough(area.width, area.height, area.cornerRadius, outline)) - up;
  if (up > 0 && lowerEdge - height < space - area.height / 2) return undefined;
  // A shape is as wide above its middle as below.
  const width = Math.min(...[lowerEdge, height - lowerEdge].map((y) => widthAt(y, area.width, area.height, area.cornerRadius, outline))) - space * 2;
  if (up > 0 && width <= 0) return undefined;
  return placed(area.x + (area.width - tileWidth) / 2, area.y + (area.height - tileHeight) / 2 + lowerEdge - height / 2, width, usualSize, false);
}

/** How wide a shape is at a height below its middle. */
function widthAt(y: number, width: number, height: number, cornerRadius: number, outline: Outline): number {
  if (outline === "hexagon") return Math.min(width, width * 2 * (1 - (2 * y) / height));
  const intoCorner = Math.max(0, y - height / 2 + cornerRadius);
  return width - 2 * (cornerRadius - Math.sqrt(Math.max(0, cornerRadius ** 2 - intoCorner ** 2)));
}

/** How far below its middle a shape has still lost no more than `MOST_LOST` on each side. */
function lowestWideEnough(width: number, height: number, cornerRadius: number, outline: Outline): number {
  if (outline === "hexagon") return (height / 2) * (1 - (1 - MOST_LOST * 2) / 2);
  const lost = Math.min(cornerRadius, width * MOST_LOST);
  return height / 2 - cornerRadius + Math.sqrt(cornerRadius ** 2 - (cornerRadius - lost) ** 2);
}
