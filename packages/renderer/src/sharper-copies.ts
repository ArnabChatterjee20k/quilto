import { coverCrop, outlineOf, usablePhotoZoom, type Collage, type PhotoCrop, type Placements, type View } from "@quilto/engine";
import { turnOf } from "./turn.ts";
import { SLOT_SIZE } from "./thumbnail-atlas.ts";

/**
 * A larger copy of the shown part of one photo, for a photo shown bigger than its thumbnail can cover.
 * x, y, width and height are the part of the upright original to copy, in its pixels.
 */
export interface SharperCopy {
  /** Tells this request from other ones for the same photo. A later one replaces it, unless it is still good enough. */
  readonly request: number;
  readonly photoId: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** Size of the bitmap to make from that part. Each side is stretched on its own by a few pixels at most. */
  readonly copyWidth: number;
  readonly copyHeight: number;
}

/** All sharper copies share one square texture. With mipmaps, 4096 px take 89 MB. */
export const LARGEST_TEXTURE_SIZE = 4096;
/** Full size down to a sixteenth. A thumbnail takes over before that is too large. */
export const SHARPER_MIP_LEVELS = 5;
/** Copy sides are a multiple of this, so every mipmap level ends exactly at the copy's edge. */
const SIDE_STEP = 2 ** (SHARPER_MIP_LEVELS - 1);
export const SMALLEST_SQUARE = 64;
/** Extra pixels and extra surroundings, so small changes of zoom or cell shape need no new copy. */
export const SPARE = 1.2;
/** A thumbnail blown up by less than this still looks sharp. */
const THUMBNAIL_STRETCH = 1.1;

export interface PhotoSize { readonly width: number; readonly height: number }

/** A photo that needs more pixels than its thumbnail has, and how large it is shown. */
export interface ShownPhoto {
  readonly photo: PhotoSize;
  /** Device pixels per pixel of the original. */
  readonly scale: number;
  /** The part of the original inside the cell, in its pixels. */
  readonly shownX: number;
  readonly shownY: number;
  readonly shownWidth: number;
  readonly shownHeight: number;
  /** How much of the canvas on screen it covers, in square canvas pixels. 0 when it is off screen. */
  readonly visibleArea: number;
}

/** The photos that need more pixels than their thumbnail has, on screen or not. */
export function photosNeedingMore(
  collage: Collage, photoIds: readonly string[], placements: Placements, view: View, pixelRatio: number,
  element: PhotoSize, sizeOf: (photoId: string) => PhotoSize | undefined, angles?: Float32Array,
  crops?: readonly (PhotoCrop | undefined)[],
): Map<string, ShownPhoto> {
  const found = new Map<string, ShownPhoto>();
  const canvasScale = view.scale * pixelRatio;
  // What is on screen, in canvas pixels.
  const left = Math.max(0, -view.offsetX / view.scale);
  const top = Math.max(0, -view.offsetY / view.scale);
  const right = Math.min(collage.canvas.width, (element.width / pixelRatio - view.offsetX) / view.scale);
  const bottom = Math.min(collage.canvas.height, (element.height / pixelRatio - view.offsetY) / view.scale);
  const count = Math.min(photoIds.length, Math.floor(placements.length / 4));
  const outline = outlineOf(collage);
  for (let i = 0; i < count; i++) {
    const x = placements[i * 4]!, y = placements[i * 4 + 1]!;
    const width = placements[i * 4 + 2]!, height = placements[i * 4 + 3]!;
    if (!(width > 0 && height > 0)) continue;
    const photo = sizeOf(photoIds[i]!);
    if (!photo) continue;
    const longestSide = Math.max(photo.width, photo.height);
    const scale = Math.max(width / photo.width, height / photo.height) * usablePhotoZoom(crops?.[i]) * canvasScale;
    if (longestSide <= SLOT_SIZE || !(longestSide * scale > SLOT_SIZE * THUMBNAIL_STRETCH)) continue;
    const [shownX, shownY, shownWidth, shownHeight] = coverCrop(photo.width, photo.height, width, height, crops?.[i], outline);
    // How much of the box around the turned tile is on screen stands for how much of the tile is.
    const [cos, sin] = turnOf(angles?.[i]).map(Math.abs) as [number, number];
    const reachX = (width * cos + height * sin) / 2, reachY = (width * sin + height * cos) / 2;
    const centerX = x + width / 2, centerY = y + height / 2;
    const visibleX = Math.max(0, Math.min(right, centerX + reachX) - Math.max(left, centerX - reachX));
    const visibleY = Math.max(0, Math.min(bottom, centerY + reachY) - Math.max(top, centerY - reachY));
    const visibleArea = width * height * (visibleX * visibleY) / (reachX * reachY * 4);
    // A photo can be in the collage more than once. One copy then holds every part shown.
    const other = found.get(photoIds[i]!);
    const firstX = Math.min(shownX, other?.shownX ?? Infinity), firstY = Math.min(shownY, other?.shownY ?? Infinity);
    found.set(photoIds[i]!, {
      photo,
      scale: Math.max(scale, other?.scale ?? 0),
      shownX: firstX,
      shownY: firstY,
      shownWidth: Math.max(shownX + shownWidth, other ? other.shownX + other.shownWidth : 0) - firstX,
      shownHeight: Math.max(shownY + shownHeight, other ? other.shownY + other.shownHeight : 0) - firstY,
      visibleArea: visibleArea + (other?.visibleArea ?? 0),
    });
  }
  return found;
}

/**
 * Gives each photo on screen a square in the texture: side in pixels by photo id. When they don't all fit, squares are
 * halved where the least blur per freed pixel shows, so what fills the screen stays sharpest. Equal photos are halved
 * together. Sides are powers of two, so whatever fits by area can also be placed.
 */
export function shareTexture(shown: ReadonlyMap<string, ShownPhoto>, textureSize: number): Map<string, number> {
  const squares = [...shown].filter(([, { visibleArea }]) => visibleArea > 0).map(([photoId, { photo, scale, shownWidth, shownHeight, visibleArea }]) => {
    const longestShown = Math.max(shownWidth, shownHeight);
    const needed = longestShown * Math.min(1, scale);
    // Smaller squares hold hardly more detail than the thumbnail and are not worth decoding the photo for.
    const thumbnailPixels = longestShown * SLOT_SIZE / Math.max(photo.width, photo.height);
    const smaller = (side: number) => side > SMALLEST_SQUARE && side / 2 > thumbnailPixels * THUMBNAIL_STRETCH ? side / 2 : 0;
    const blur = (side: number) => Math.log2(Math.max(1, needed / Math.max(side, thumbnailPixels)));
    const lossPerPixel = (side: number) => {
      const half = smaller(side);
      return visibleArea * (blur(half) - blur(side)) / (side * side - half * half);
    };
    const side = Math.min(textureSize, Math.max(SMALLEST_SQUARE, 2 ** Math.ceil(Math.log2(needed))));
    return { photoId, side, loss: lossPerPixel(side), smaller, lossPerPixel };
  });
  let area = squares.reduce((total, { side }) => total + side * side, 0);
  while (area > textureSize * textureSize) {
    let least = Infinity;
    for (const { side, loss } of squares) if (side > 0) least = Math.min(least, loss);
    for (const square of squares) {
      if (square.side === 0 || square.loss > least * 1.01) continue;
      const half = square.smaller(square.side);
      area -= square.side * square.side - half * half;
      square.side = half;
      square.loss = square.lossPerPixel(half);
    }
  }
  return new Map(squares.filter(({ side }) => side > 0).map(({ photoId, side }) => [photoId, side]));
}

/** The copy that fills a square of `side` pixels as well as the photo needs. */
export function copyToMake(request: number, photoId: string, shownPhoto: ShownPhoto, side: number): SharperCopy {
  const { photo, scale, shownX, shownY, shownWidth, shownHeight } = shownPhoto;
  const copyScale = Math.min(1, scale * SPARE, side / Math.max(shownWidth, shownHeight));
  // What is cut off is shared by the two sides as in the cell, so the copy holds all that shows, and usually some more all around.
  const crop = (whole: number, shownStart: number, shown: number) => {
    const part = Math.min(whole, shown * SPARE, side / copyScale);
    const loss = whole - part;
    const startLoss = whole > shown ? shownStart / (whole - shown) : 0;
    const start = Math.floor(loss * startLoss + 1e-6);
    return [start, whole - Math.floor(loss * (1 - startLoss) + 1e-6) - start] as const;
  };
  const [x, width] = crop(photo.width, shownX, shownWidth);
  const [y, height] = crop(photo.height, shownY, shownHeight);
  const copySide = (part: number) => Math.min(side, Math.ceil(part * copyScale / SIDE_STEP) * SIDE_STEP);
  return { request, photoId, x, y, width, height, copyWidth: copySide(width), copyHeight: copySide(height) };
}

/** Side of the smallest square a copy fits in. */
export function squareFor({ copyWidth, copyHeight }: SharperCopy): number {
  return Math.max(SMALLEST_SQUARE, 2 ** Math.ceil(Math.log2(Math.max(copyWidth, copyHeight))));
}

/** Whether a copy shows everything in the cell as sharply as a new one in a square of `side` would. */
export function isSharpEnough(copy: SharperCopy, shown: ShownPhoto, side: number): boolean {
  const { scale, shownX, shownY, shownWidth, shownHeight } = shown;
  const holds = (start: number, length: number, shownStart: number, shownLength: number) =>
    start <= shownStart + 0.5 && start + length >= shownStart + shownLength - 0.5 && length >= shownLength - 0.5;
  const scaleNeeded = Math.min(1, scale, side / Math.max(shownWidth, shownHeight));
  return holds(copy.x, copy.width, shownX, shownWidth) && holds(copy.y, copy.height, shownY, shownHeight)
    && Math.min(copy.copyWidth / copy.width, copy.copyHeight / copy.height) >= scaleNeeded * 0.95;
}

export interface Square { readonly x: number; readonly y: number; readonly side: number }

/**
 * Where a new copy goes: the place, aligned to its own side, with the least to clear away. `cost` rates each square
 * already there. Undefined when every place is taken by a square with infinite cost that is as large or larger.
 */
export function placeInTexture<S extends Square>(
  side: number, textureSize: number, squares: Iterable<S>, cost: (square: S) => number,
): { x: number; y: number; inTheWay: S[] } | undefined {
  const cells = textureSize / SMALLEST_SQUARE;
  const span = side / SMALLEST_SQUARE;
  const owners = new Array<S | undefined>(cells * cells);
  for (const square of squares) {
    const from = square.x / SMALLEST_SQUARE;
    for (let row = 0; row < square.side / SMALLEST_SQUARE; row++) {
      const start = (square.y / SMALLEST_SQUARE + row) * cells + from;
      owners.fill(square, start, start + square.side / SMALLEST_SQUARE);
    }
  }
  let best: { x: number; y: number; inTheWay: S[] } | undefined;
  let bestCost = Infinity;
  for (let y = 0; y < cells; y += span) {
    for (let x = 0; x < cells; x += span) {
      const inTheWay = new Set<S>();
      for (let row = y; row < y + span; row++) {
        for (let column = x; column < x + span; column++) {
          const owner = owners[row * cells + column];
          if (owner) inTheWay.add(owner);
        }
      }
      const total = [...inTheWay].reduce((sum, square) => sum + cost(square), 0);
      if (total < bestCost) {
        bestCost = total;
        best = { x: x * SMALLEST_SQUARE, y: y * SMALLEST_SQUARE, inTheWay: [...inTheWay] };
        if (total === 0 && inTheWay.size === 0) return best;
      }
    }
  }
  return best;
}
