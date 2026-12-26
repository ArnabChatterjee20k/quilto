import { clamp, turned } from "./arrangement.ts";
import type { FaceBox, Outline, Photo, PhotoCrop, Point, View } from "./collage.ts";

/** Most of the photo's details are gone at 8 times: a 12 MP photo then shows a part of about 500 x 380 pixels. */
export const photoZoomLimits = { min: 1, max: 8 };

/**
 * The part of a photo's lost height that comes off the top. The rest comes off the bottom, because heads are usually
 * in the upper part. The sides lose the same on both.
 */
const TOP_LOSS = 1 / 3;
/** The curve of a circle and the slanted sides of a hexagon cut into heads that are close to the top, so they stay lower. */
const TOP_LOSS_IN_OUTLINE = 1 / 8;
/** The most of a photo's height that comes off the top. An upright photo loses a lot in a wide frame, and a third of that can be the whole head. */
const MOST_OFF_TOP = 0.08;
/** Room for hair above a face, and a little on its other sides, as parts of the face. */
const [ROOM_ABOVE, ROOM_AROUND] = [0.35, 0.1];
/** More room on every side, where a circle or hexagon cuts corners off. */
const ROOM_IN_OUTLINE = 0.25;
/** With room below faces, their middle is at most this far down the frame. */
const LOWEST_MIDDLE = 0.45;
/** Smaller ones than this part of the largest face are in the background. */
const IN_BACKGROUND = 0.5;
/** The part of a face with the eyes and the mouth. When the whole face doesn't fit, this has to do. */
const [EYES_START, MOUTH_END] = [0.25, 0.9];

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
  photoWidth: number, photoHeight: number, cellWidth: number, cellHeight: number, crop: PhotoCrop | undefined, outline: Outline,
): [number, number, number, number] {
  const zoom = usablePhotoZoom(crop);
  const unzoomedWidth = Math.min(photoWidth, photoHeight * cellWidth / cellHeight);
  const unzoomedHeight = Math.min(photoHeight, photoWidth * cellHeight / cellWidth);
  const [width, height] = [unzoomedWidth / zoom, unzoomedHeight / zoom];
  const [lostWidth, lostHeight] = [photoWidth - unzoomedWidth, photoHeight - unzoomedHeight];
  // The same part of the loss at every zoom, so zooming in never jumps.
  let leftLoss = 1 / 2;
  let topLoss = Math.min(outline === "rectangle" ? TOP_LOSS : TOP_LOSS_IN_OUTLINE, (MOST_OFF_TOP * photoHeight) / lostHeight);
  if (crop?.faces?.length) {
    const more = outline === "rectangle" ? 0 : ROOM_IN_OUTLINE;
    // One of the two is 0, or almost after rounding.
    if (lostWidth > photoWidth * 1e-9)
      leftLoss = startWithFaces(photoWidth, unzoomedWidth, lostWidth * leftLoss, crop.faces.map((face) => faceSpans(face.x, face.width, photoWidth, [-ROOM_AROUND - more, 1 + ROOM_AROUND + more], [ROOM_AROUND, 1 - ROOM_AROUND]))) / lostWidth;
    if (lostHeight > photoHeight * 1e-9)
      topLoss = startWithFaces(photoHeight, unzoomedHeight, crop.hasRoomBelow ? startWithRoomBelow(photoHeight, unzoomedHeight, lostHeight * topLoss, crop.faces, ROOM_ABOVE + more) : lostHeight * topLoss, crop.faces.map((face) => faceSpans(face.y, face.height, photoHeight, [-ROOM_ABOVE - more, 1 + ROOM_AROUND + more], [EYES_START, MOUTH_END]))) / lostHeight;
  }
  return [partStart(photoWidth, width, leftLoss, crop?.x), partStart(photoHeight, height, topLoss, crop?.y), width, height];
}

type Span = readonly [from: number, to: number];

/** Where a face is in one direction. `roomy` and `least` are parts of the face. */
function faceSpans(start: number, length: number, whole: number, roomy: Span, least: Span) {
  const spanOf = ([from, to]: Span): Span => [clamp(start + from * length, 0, 1) * whole, clamp(start + to * length, 0, 1) * whole];
  return { roomy: spanOf(roomy), bare: spanOf([0, 1]), least: spanOf(least) };
}

/** The place closest to `usual` where the part shows the first face, and as much as possible of the next ones with it. */
function startWithFaces(whole: number, part: number, usual: number, faces: readonly ReturnType<typeof faceSpans>[]): number {
  let [first, last] = [0, whole - part];
  /** Keeps this in the part from now on, if it fits with what is kept already. */
  const keep = ([from, to]: Span) => {
    const [lowest, highest] = [Math.max(first, to - part), Math.min(last, from)];
    if (lowest > highest) return false;
    [first, last] = [lowest, highest];
    return true;
  };
  const { bare, least } = faces[0]!;
  if (!keep(bare) && !keep(least)) first = last = clamp((least[0] + least[1] - part) / 2, first, last);
  for (const kind of ["least", "bare", "roomy"] as const) for (const face of faces) keep(face[kind]);
  return clamp(usual, first, last);
}

/** Further down than usual when faces would be low in the part, but not into the hair of any. */
function startWithRoomBelow(whole: number, part: number, usual: number, faces: readonly FaceBox[], above: number): number {
  const large = faces.filter(({ height }) => height >= faces[0]!.height * IN_BACKGROUND);
  const [top, bottom] = [Math.min(...large.map(({ y }) => y)), Math.max(...large.map(({ y, height }) => y + height))];
  const highest = Math.min(...large.map(({ y, height }) => y - above * height));
  return Math.max(usual, Math.min(((top + bottom) / 2) * whole - LOWEST_MIDDLE * part, highest * whole));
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
  photo: Photo, frame: { readonly width: number; readonly height: number }, angle: number, view: View, dx: number, dy: number, outline: Outline,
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

/**
 * The crop after zooming a photo by `factor`, so what is at `at` stays there until an edge of the photo is in the way.
 * `at` is where the pointer is from the middle of the frame, in CSS pixels on screen.
 * It gives a crop also when nothing changed, like `movePhotoInFrame`.
 */
export function zoomPhotoInFrame(
  photo: Photo, frame: { readonly width: number; readonly height: number }, angle: number, view: View, factor: number, at: Point, outline: Outline,
): PhotoCrop {
  const zoom = usablePhotoZoom({ zoom: usablePhotoZoom(photo.crop) * factor });
  const [x, y, width, height] = coverCrop(photo.width, photo.height, frame.width, frame.height, photo.crop, outline);
  const zoomed: Photo = { ...photo, crop: { ...photo.crop, zoom } };
  const [zoomedX, zoomedY, zoomedWidth, zoomedHeight] = coverCrop(photo.width, photo.height, frame.width, frame.height, zoomed.crop, outline);
  // How far the zoom alone takes that place away, along the photo's own directions. Moving the photo takes it back.
  const perPixel = (frame.width * view.scale) / zoomedWidth;
  const place = turned(at.x, at.y, -angle || 0);
  const [partX, partY] = [place.x / (frame.width * view.scale) + 1 / 2, place.y / (frame.height * view.scale) + 1 / 2];
  const back = turned(
    (zoomedX + partX * zoomedWidth - (x + partX * width)) * perPixel,
    (zoomedY + partY * zoomedHeight - (y + partY * height)) * perPixel, angle,
  );
  return movePhotoInFrame(zoomed, frame, angle, view, back.x, back.y, outline);
}

/** Where all of the photo is, also what the frame at `placement` cuts off, before turning around its own center. */
export function wholePhotoPlacement(photo: Photo, placement: ArrayLike<number>, angle: number, outline: Outline): [number, number, number, number] {
  const [frameX, frameY, frameWidth, frameHeight] = Array.from(placement) as [number, number, number, number];
  const [x, y, partWidth, partHeight] = coverCrop(photo.width, photo.height, frameWidth, frameHeight, photo.crop, outline);
  const scale = frameWidth / partWidth;
  const [width, height] = [photo.width * scale, photo.height * scale];
  const fromFrame = turned((photo.width / 2 - x - partWidth / 2) * scale, (photo.height / 2 - y - partHeight / 2) * scale, angle);
  return [frameX + frameWidth / 2 + fromFrame.x - width / 2, frameY + frameHeight / 2 + fromFrame.y - height / 2, width, height];
}
