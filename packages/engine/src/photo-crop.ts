import { clamp, turned } from "./arrangement.ts";
import type { Outline, Photo, PhotoCrop, View } from "./collage.ts";

/** Most of the photo's details are gone at 8 times: a 12 MP photo then shows a part of about 500 x 380 pixels. */
export const photoZoomLimits = { min: 1, max: 8 };

/**
 * The part of a photo's lost height that comes off the top. The rest comes off the bottom, because heads are usually
 * in the upper part. The sides lose the same on both.
 */
const TOP_LOSS = 1 / 3;
/** The curve of a circle and the slanted sides of a hexagon cut into heads that are close to the top, so they stay lower. */
const TOP_LOSS_IN_OUTLINE = 1 / 8;

/** The zoom that is drawn: within the limits, and 1 when it is not a number. */
export function usablePhotoZoom(crop: PhotoCrop | undefined): number {
  const zoom = crop?.zoom ?? 1;
  return zoom > photoZoomLimits.min ? Math.min(zoom, photoZoomLimits.max) : photoZoomLimits.min;
}

/**
 * The part of a photo (x, y, width, height) that fills a cell without stretching. It never reaches outside the photo.
 * The photo's size can be that of the original or of any smaller copy; the answer is in the same pixels.
 */
export function coverCrop(
  photoWidth: number, photoHeight: number, cellWidth: number, cellHeight: number, crop?: PhotoCrop, outline: Outline = "rectangle",
): [number, number, number, number] {
  const zoom = usablePhotoZoom(crop);
  const width = Math.min(photoWidth, photoHeight * cellWidth / cellHeight) / zoom;
  const height = Math.min(photoHeight, photoWidth * cellHeight / cellWidth) / zoom;
  return [partStart(photoWidth, width, 1 / 2, crop?.x), partStart(photoHeight, height, outline === "rectangle" ? TOP_LOSS : TOP_LOSS_IN_OUTLINE, crop?.y), width, height];
}

/** `usualLoss` is the part of what is cut off that comes off the start when no point is chosen. */
function partStart(whole: number, part: number, usualLoss: number, point: number | undefined): number {
  // A saved collage can hold null for unset.
  if (point == null || Number.isNaN(point)) return (whole - part) * usualLoss;
  return clamp(point * whole - part / 2, 0, whole - part);
}

/**
 * The crop after dragging a photo inside its frame, so the photo follows the pointer.
 * `photo` is as it was when the drag began, and `dx` and `dy` are the whole way since then, in CSS pixels on screen.
 * `frame` is the size of its `photoArea`, which is its placement without a drawn frame, and `angle` its turn in clockwise degrees.
 * At the photo's edge the point is that edge, 0 or 1, so what was dragged into view there still shows in every other
 * frame shape. Zooming in then stays at that edge too.
 * A direction in which the frame already shows the whole photo keeps its old point, also when that is unset.
 * It gives a crop also when nothing moved, so don't store the answer for a click: that would be an undo step without a change.
 */
export function movePhotoInFrame(
  photo: Photo, frame: { readonly width: number; readonly height: number }, angle: number, view: View, dx: number, dy: number, outline?: Outline,
): PhotoCrop {
  const [x, y, width, height] = coverCrop(photo.width, photo.height, frame.width, frame.height, photo.crop, outline);
  // The photo's own directions, in the photo's pixels.
  const move = turned(dx, dy, -angle || 0);
  const perPixel = width / (frame.width * view.scale);
  const pointAfter = (whole: number, start: number, part: number, moved: number, point: number | undefined) => {
    const next = start - moved * perPixel;
    // Less than this can be left over from rounding when nothing is cut off.
    const canMove = whole - part > whole * 1e-9;
    if (!(Math.abs(moved) > 1e-6 && canMove && Number.isFinite(next))) return point;
    if (next <= 0) return 0;
    return next >= whole - part ? 1 : (next + part / 2) / whole;
  };
  const nextX = pointAfter(photo.width, x, width, move.x, photo.crop?.x);
  const nextY = pointAfter(photo.height, y, height, move.y, photo.crop?.y);
  return {
    zoom: usablePhotoZoom(photo.crop),
    ...(nextX == null ? {} : { x: nextX }),
    ...(nextY == null ? {} : { y: nextY }),
  };
}
