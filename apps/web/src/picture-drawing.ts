import { adjustmentAmounts, cornerRadiusOf, drawnPhotoStyle, edgeAlongShape, figuresOf, FLOATS_PER_TINT, hexagonCorners, outlineOf, outsideFigures, photoArea, softCopyOf, speckSize, stripUnder, wholeCanvas } from "@quilto/engine";
import type { AdjustmentAmounts, Figure, Outline, PhotoCrop } from "@quilto/engine";
import { coverCrop, turnOf } from "@quilto/renderer";
import { adjustingWorkersFor, createPhotoAdjusting } from "./photo-adjusting.ts";
import type { PhotoAdjusting } from "./photo-adjusting.ts";
import { createPictureBackground, drawnScale } from "./picture-background.ts";
import { canHaveShape } from "./photo-shape.ts";
import { UndecodedPhoto, UnreadablePhotos } from "./picture-problem.ts";
import { drawShrunk, smoothingFor } from "./picture-shrinking.ts";
import type { OpenTiles } from "./picture-tiles.ts";
import { cutToShape } from "./shape-cutting.ts";
import type { ShapeCut } from "./shape-cutting.ts";
import { savingMemory } from "./saving-memory.ts";
import type { SavingMemory } from "./saving-memory.ts";
import { FEW, unlessSilent } from "./silent-files.ts";
import { decodeSmaller, smallerBy, tryReadingSmaller } from "./smaller-decoding.ts";
import type { DrawnEffect, PhotoToDraw, Picture, PictureSize } from "./picture.ts";
import { drawStickers } from "./sticker-drawing.ts";
import { drawTexts } from "./text-drawing.ts";
import { drawCaptions, placeCaptions } from "./captions.ts";
import { drawFrameAround, openCollage, viewIn } from "./collage-frame.ts";

/** Rows handed over at once. */
const STRIP_ROWS = 64;
const SPARE_ROWS = 8;
/** After so long without waiting for anything, the worker takes a break. Without one, browsers need up to two seconds to stop it after Cancel. */
const BREAK_MS = 50;

/**
 * Draws the picture from the original files and hands it over from top to bottom, in strips of straight RGBA rows. It waits until each is taken.
 * The fonts of its texts have to be there. It draws one band of the picture at a time.
 * A photo that reaches into the next band is cut out as a whole and its rest stays until its last band, so its original is decoded once. When there is no room, it is decoded again,
 * and so is a see-through one on whole pixels, because that comes out a little different in two steps.
 */
export async function drawPicture(
  picture: Picture, size: PictureSize, onStrip: (rgba: Uint8ClampedArray<ArrayBuffer>) => void | Promise<void>, onProgress: (part: number) => void, memory: SavingMemory = savingMemory.usual,
  openTiles?: OpenTiles, adjustingWorkerUrl?: string, adjustingWorkers = Math.min(memory.mostAdjustingWorkers, adjustingWorkersFor(size, picture.effects?.some(Boolean) ?? false)),
): Promise<void> {
  if (memory.readsSmaller) await tryReadingSmaller();
  // A photomosaic has photos more than once. Each is then drawn everywhere in the band before the next, so its original is decoded once.
  const firstWith = new Map<File, number>();
  picture.photos.forEach(({ file }, i) => firstWith.has(file) || firstWith.set(file, i));
  const firstOf = picture.photos.map(({ file }) => firstWith.get(file)!);
  const bandRows = Math.min(size.height, Math.max(STRIP_ROWS, Math.floor(memory.bandPixels / size.width)));
  const figures = figuresOf(picture.collage);
  const boxes = picture.photos.map((_, i) => boxOf(picture, i, size, figures));
  const toDecode = toDecodeFor(picture, boxes, memory);
  const bands = Array.from({ length: Math.ceil(size.height / bandRows) }, (_, band) => {
    const top = band * bandRows;
    const bottom = Math.min(size.height, top + bandRows);
    return { top, bottom, indexes: boxes.flatMap((box, i) => (box && box.top < bottom && box.bottom > top ? [i] : [])) };
  });
  // A photo takes about as long as this many strips. Only the progress bar depends on it.
  const photoSteps = 4;
  const steps = Math.ceil(size.height / STRIP_ROWS) + bands.reduce((total, { indexes }) => total + indexes.length * photoSteps, 0);
  let stepsDone = 0;
  const advance = (by: number) => onProgress(Math.min(1, (stepsDone += by) / steps));

  const context = new OffscreenCanvas(size.width, bandRows).getContext("2d", { willReadFrequently: true });
  if (!context) throw new RangeError("No memory for the canvas");
  const background = await createPictureBackground(picture, size, async (photo, timesSmaller) => {
    const bitmap = await decode({ photo, by: memory.readsSmaller ? smallerBy(photo, timesSmaller, memory.mostDecodedPixels) : 1 });
    if (!bitmap) throw new UnreadablePhotos([photo.file.name]);
    return bitmap;
  }, openTiles, memory.mostBackgroundPixels);
  const adjusting = createPhotoAdjusting(adjustingWorkers, adjustingWorkerUrl);
  const { levels } = background;
  const captions = placeCaptions(picture);
  const largest = toDecode.reduce((most, photo) => Math.max(most, pixelsOf(photo)), 0);
  const mostCutPixels = Math.max(0, Math.min(memory.mostCutPixels, memory.mostDecodedPixels - largest));
  /** The rest of photos that started in an earlier band. */
  const cutOuts = new Map<number, CutOut>();
  const seeThrough = new Set<number>();
  const highestLevel = levels.reduce((highest, level) => Math.max(highest, level), 0);
  try {
    for (const { top, bottom, indexes } of bands) {
      await background.draw(context, top, 0);
      const view = viewIn(picture.collage, size, top);
      const closeCollage = openCollage(context, picture.collage, view);
      let level = 0;
      const drawUpTo = async (nextLevel: number) => {
        while (level < nextLevel) await background.draw(context, top, ++level);
      };
      indexes.sort((a, b) => levels[a]! - levels[b]! || firstOf[a]! - firstOf[b]! || a - b);
      const cutWhole = new Set<number>();
      let cutPixels = [...cutOuts.values()].reduce((total, { canvas }) => total + canvas.width * canvas.height, 0);
      let mostHeld = cutPixels;
      for (const i of indexes) {
        const box = boxes[i]!, cutOut = cutOuts.get(i);
        if (cutOut) {
          if (box.bottom <= bottom) cutPixels -= cutOut.canvas.width * cutOut.canvas.height;
          continue;
        }
        if (box.bottom <= bottom || bottom === size.height || seeThrough.has(i)) continue;
        const part = partToDraw(box, size.width, top, size.height);
        const width = part.right - part.left, pixels = width * (part.bottom - bottom);
        if (width <= 0 || width * (part.bottom - part.top) > memory.mostCutPixels || cutPixels + pixels > mostCutPixels) continue;
        cutWhole.add(i);
        cutPixels += pixels;
        mostHeld = Math.max(mostHeld, cutPixels);
      }
      let next = 0;
      const drawCutOutsUpTo = async (end: number) => {
        for (; next < end; next++) {
          const i = indexes[next]!, cutOut = cutOuts.get(i);
          if (!cutOut) continue;
          await drawUpTo(levels[i]!);
          context.drawImage(cutOut.canvas, cutOut.left, cutOut.top - top);
          if (boxes[i]!.bottom <= bottom) {
            free(cutOut);
            cutOuts.delete(i);
          }
          advance(photoSteps);
        }
      };
      const positions = indexes.flatMap((i, position) => (cutOuts.has(i) ? [] : [position]));
      await inOrder(positions.map((position) => toDecode[indexes[position]!]!), memory.mostDecodedPixels - mostHeld, memory.mostDecodedPhotos, async (bitmap, at) => {
        const i = indexes[positions[at]!]!;
        await drawCutOutsUpTo(positions[at]!);
        await drawUpTo(levels[i]!);
        next++;
        // Whole rows only, so a photo comes out the same in every band.
        context.setTransform(1, 0, 0, 1, 0, -top);
        const cutOut = await drawPhoto(context, bitmap, boxes[i]!, picture.crops[i], adjustmentAmounts(picture.collage.adjustments, picture.adjustments[i], picture.matches?.[i]), picture.effects?.[i], adjusting, top, cutWhole.has(i) ? size.height : bottom, cutWhole.has(i), picture.tints?.subarray(i * FLOATS_PER_TINT, (i + 1) * FLOATS_PER_TINT));
        if (cutOut) cutOuts.set(i, below(cutOut, bottom));
        else if (cutWhole.has(i)) seeThrough.add(i);
        context.resetTransform();
        advance(photoSteps);
      });
      await drawCutOutsUpTo(indexes.length);
      await drawUpTo(highestLevel); // Shadows and frames can reach into the band when their photos don't.
      drawCaptions(context, captions, picture.captionFont, view);
      drawStickers(context, picture.stickers, picture.collage.canvas, view);
      drawTexts(context, picture.texts, picture.collage.canvas, view);
      closeCollage();
      if (picture.frame) drawFrameAround(context, picture.frame, picture.collage, view);
      for (let y = top; y < bottom; y += STRIP_ROWS) {
        await onStrip(context.getImageData(0, y - top, size.width, Math.min(STRIP_ROWS, bottom - y)).data);
        advance(1);
      }
      await background.checkDrawn();
    }
  } finally {
    for (const cutOut of cutOuts.values()) free(cutOut);
    adjusting.dispose();
    background.dispose();
  }
}

/** Where one photo goes in the file, in its pixels, without its frame. */
interface PhotoBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly radius: number;
  readonly outline: Outline;
  /** How far the outline lies outside, in pixels. Without a gap hexagons reach over each other, as on screen. */
  readonly reach: number;
  /** Cosine and sine of the clockwise turn around the center. */
  readonly turn: readonly [number, number];
  readonly speckPx: number;
  /** Only when a shape cuts this photo. */
  readonly cut?: ShapeCut | undefined;
  /** All pixels it can touch. */
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

function boxOf({ collage, placements, angles }: Picture, index: number, size: PictureSize, figures?: readonly Figure[]): PhotoBox | undefined {
  // The sides are rounded to whole pixels, so each has its own scale. They differ by under half a pixel over the whole side.
  // Shadows and frames have one scale, and the photo has to fit them.
  const { shadow, frame } = drawnPhotoStyle(collage);
  const whole = wholeCanvas(collage);
  const { x: startX, y: startY } = collage.within ?? { x: 0, y: 0 };
  const scaleX = shadow || frame ? drawnScale(collage, size) : size.width / whole.width;
  const scaleY = shadow || frame ? scaleX : size.height / whole.height;
  const turn = turnOf(angles?.[index]);
  const [cos, sin] = [Math.abs(turn[0]), Math.abs(turn[1])];
  const isStraight = cos === 0 || sin === 0;
  let width = placements[index * 4 + 2]! * scaleX;
  let height = placements[index * 4 + 3]! * scaleY;
  let middleX = (startX + placements[index * 4]!) * scaleX + width / 2;
  let middleY = (startY + placements[index * 4 + 1]!) * scaleY + height / 2;
  if (!(width > 0 && height > 0)) return undefined;
  const outline = outlineOf(collage);
  let cornerRadius = cornerRadiusOf(collage);
  let cut = figures && { figures, scale: scaleX, inset: 0, startX, startY };
  if (frame) {
    const area = photoArea(placements[index * 4 + 2]!, placements[index * 4 + 3]!, cornerRadius, frame, outline, stripUnder(collage, index));
    const fromMiddleX = (area.x + area.width / 2) * scaleX - width / 2, fromMiddleY = (area.y + area.height / 2) * scaleY - height / 2;
    middleX += fromMiddleX * turn[0] - fromMiddleY * turn[1];
    middleY += fromMiddleX * turn[1] + fromMiddleY * turn[0];
    if (cut) cut = { ...cut, inset: edgeAlongShape(placements[index * 4 + 2]!, placements[index * 4 + 3]!, frame) * scaleX };
    [width, height, cornerRadius] = [area.width * scaleX, area.height * scaleY, area.cornerRadius];
  }
  // Two smoothed edges that touch would let the background through as a thin line. The renderer does the same.
  if (collage.gap <= 0 && isStraight && !frame?.width && outline === "rectangle") {
    const [across, down] = [width * cos + height * sin, width * sin + height * cos];
    const [left, top] = [Math.round(middleX - across / 2), Math.round(middleY - down / 2)];
    // The next photo starts here, stored as a slightly different number. Rounded up a little early, they overlap instead of leaving a line.
    const [right, bottom] = [Math.round(middleX + across / 2 + 0.01), Math.round(middleY + down / 2 + 0.01)];
    [middleX, middleY] = [(left + right) / 2, (top + bottom) / 2];
    [width, height] = cos === 1 ? [right - left, bottom - top] : [bottom - top, right - left];
    if (!(width > 0 && height > 0)) return undefined;
  }
  const reachX = (width * cos + height * sin) / 2 + 1, reachY = (width * sin + height * cos) / 2 + 1;
  // Most photos are far enough inside.
  if (cut && outsideFigures(cut.figures, middleX / scaleX - startX, middleY / scaleX - startY) * scaleX + cut.inset < -Math.hypot(width, height) / 2 - 1) cut = undefined;
  return {
    x: middleX - width / 2, y: middleY - height / 2, width, height, turn, outline, cut, speckPx: speckSize(collage.canvas) * scaleX,
    reach: outline === "hexagon" && collage.gap <= 0 && !frame ? 0.5 : 0,
    radius: Math.max(0, Math.min(cornerRadius * scaleX, width / 2, height / 2)),
    left: middleX - reachX, right: middleX + reachX, top: middleY - reachY, bottom: middleY + reachY,
  };
}

/** A photo as it goes into the picture, and where. */
interface CutOut {
  readonly canvas: OffscreenCanvas;
  readonly left: number;
  readonly top: number;
}

/** Frees it now instead of at some later moment. */
function free({ canvas }: Pick<CutOut, "canvas">): void {
  canvas.width = canvas.height = 0;
}

/** Only its rows from `row` on, so that the ones that are drawn don't take memory. */
function below({ canvas, left, top }: CutOut, row: number): CutOut {
  const rest = new OffscreenCanvas(canvas.width, top + canvas.height - row);
  const context = rest.getContext("2d", { willReadFrequently: true });
  if (!context) throw new RangeError("No memory for the rest of a photo");
  context.drawImage(canvas, 0, top - row);
  free({ canvas });
  return { canvas: rest, left, top: row };
}

/** In this part of its canvas, or as much of it as there is. */
function isOpaque(context: OffscreenCanvasRenderingContext2D, x: number, y: number, width: number, height: number): boolean {
  const left = Math.max(0, x), right = Math.min(context.canvas.width, x + width), bottom = Math.min(context.canvas.height, y + height);
  for (let top = Math.max(0, y); top < bottom; top += STRIP_ROWS) {
    const { data } = context.getImageData(left, top, right - left, Math.min(STRIP_ROWS, bottom - top));
    for (let i = 3; i < data.length; i += 4) if (data[i]! < 255) return false;
  }
  return true;
}

/** A few rows more than asked for: smoothing comes out a little different where a shape leaves its canvas. */
const partToDraw = (box: PhotoBox, pictureWidth: number, top: number, bottom: number) => ({
  left: Math.max(0, Math.floor(box.left)), right: Math.min(pictureWidth, Math.ceil(box.right)),
  top: Math.max(top - SPARE_ROWS, Math.floor(box.top)), bottom: Math.min(bottom + SPARE_ROWS, Math.ceil(box.bottom)),
});

const timesSmallerIn = (crop: readonly [number, number, number, number], box: PhotoBox) => Math.min(crop[2] / box.width, crop[3] / box.height);

/** Draws the rows of a photo from `firstRow` to `endRow`. Gives what it drew when that `isKept`. */
async function drawPhoto(context: OffscreenCanvasRenderingContext2D, bitmap: ImageBitmap, box: PhotoBox, photoCrop: PhotoCrop | undefined, amounts: AdjustmentAmounts | undefined, effect: DrawnEffect | undefined, adjusting: PhotoAdjusting, firstRow: number, endRow: number, isKept: boolean, tint?: Float32Array): Promise<CutOut | undefined> {
  const crop = coverCrop(bitmap.width, bitmap.height, box.width, box.height, photoCrop, box.outline);
  const { x, y, width, height, radius, outline, reach, turn: [cos, sin] } = box;
  const timesSmaller = timesSmallerIn(crop, box);
  const fillsWholePixels = radius === 0 && outline === "rectangle" && cos === 1 && [x, y, width, height].every(Number.isInteger);
  const drawWhole = (on: OffscreenCanvasRenderingContext2D) => {
    on.imageSmoothingQuality = smoothingFor(timesSmaller);
    drawShrunk(bitmap, timesSmaller, (source, scale) => on.drawImage(source, ...scaled(crop, scale), x, y, width, height));
  };
  const isPlain = !amounts && !effect && !tint && !box.cut && fillsWholePixels;
  if (isPlain && !isKept) return void drawWhole(context);
  // Canvas doesn't smooth the edges of pictures and clips, only of filled shapes. So the photo is drawn a little too
  // large on a canvas of its own, and the shape is cut out of it.
  const { left, right, top, bottom } = partToDraw(box, context.canvas.width, firstRow, endRow);
  if (left >= right || top >= bottom) return;
  const cutOut = new OffscreenCanvas(right - left, bottom - top);
  const shape = cutOut.getContext("2d", { willReadFrequently: true });
  if (!shape) throw new RangeError("No memory for a photo");
  if (isPlain) {
    shape.translate(-left, -top);
    drawWhole(shape);
    if (isOpaque(shape, x - left, y - top, width, height)) {
      context.drawImage(cutOut, left, top);
      return { canvas: cutOut, left, top };
    }
    free({ canvas: cutOut });
    return void drawWhole(context);
  }
  shape.imageSmoothingQuality = smoothingFor(timesSmaller);
  shape.translate(x + width / 2 - left, y + height / 2 - top);
  shape.transform(cos, sin, -sin, cos, 0, 0);
  const reachX = width / 2 + 1, reachY = height / 2 + 1;
  drawShrunk(bitmap, timesSmaller, (source, scale) => {
    const part = scaled(crop, scale);
    if (!fillsWholePixels) shape.drawImage(source, ...part, -reachX, -reachY, reachX * 2, reachY * 2);
    // Then once more at its real size. Only the smoothed edge keeps the larger one. Copied, because a see-through photo
    // would get stronger from a second drawing.
    const drawInside = (clip: () => void, how: GlobalCompositeOperation) => {
      shape.save();
      shape.beginPath();
      clip();
      shape.globalCompositeOperation = how;
      shape.drawImage(source, ...part, -width / 2, -height / 2, width, height);
      shape.restore();
    };
    if (cos !== 0 && sin !== 0) {
      // Slanted, the photo's own edge is smoothed already and would fade twice.
      drawInside(() => {
        shape.rect(-width / 2 + 1, -height / 2 + 1, width - 2, height - 2);
        shape.clip();
      }, "copy");
      return;
    }
    // WebKit also smooths an edge that ends inside of a pixel, so those pixels are drawn over the larger one instead.
    const transform = shape.getTransform();
    const [across, down] = cos === 0 ? [height, width] : [width, height];
    const [firstX, firstY] = [Math.ceil(transform.e - across / 2 - 0.01), Math.ceil(transform.f - down / 2 - 0.01)];
    const [endX, endY] = [Math.floor(transform.e + across / 2 + 0.01), Math.floor(transform.f + down / 2 + 0.01)];
    const clipToWholePixels = (isOutside: boolean) => () => {
      shape.resetTransform();
      if (isOutside) shape.rect(0, 0, cutOut.width, cutOut.height);
      shape.rect(firstX, firstY, Math.max(0, endX - firstX), Math.max(0, endY - firstY));
      shape.clip("evenodd");
      shape.setTransform(transform);
    };
    drawInside(clipToWholePixels(false), "copy");
    if (!fillsWholePixels) drawInside(clipToWholePixels(true), "source-atop");
  });
  // At the file's size, as the screen does it after shrinking the photo.
  if (tint) {
    const pixels = shape.getImageData(0, 0, cutOut.width, cutOut.height);
    tintPixels(pixels.data, tint);
    shape.putImageData(pixels, 0, 0);
  }
  const around = effect?.sample && { soft: softCopyOf(effect.sample), part: [crop[0] / bitmap.width, crop[1] / bitmap.height, crop[2] / bitmap.width, crop[3] / bitmap.height] as const };
  if (amounts || effect) await adjusting.adjust(shape, left, top, { amounts, effect, around }, { middleX: x + width / 2, middleY: y + height / 2, halfWidth: width / 2, halfHeight: height / 2, turn: box.turn, speckPx: box.speckPx });
  if (!fillsWholePixels) {
    shape.globalCompositeOperation = "destination-in";
    shape.beginPath();
    if (outline === "hexagon") {
      // Its slanted sides move out by as much as its upright ones.
      const halfWidth = width / 2 + reach, halfHeight = height / 2 + (reach * Math.hypot(width, height / 2)) / width;
      for (const [cornerX, cornerY] of hexagonCorners) shape.lineTo(cornerX * halfWidth, cornerY * halfHeight);
    } else shape.roundRect(-width / 2, -height / 2, width, height, radius);
    shape.fill();
  }
  if (box.cut) cutToShape(shape, left, top, box.cut);
  context.drawImage(cutOut, left, top);
  if (isKept) return { canvas: cutOut, left, top };
  free({ canvas: cutOut });
}

const scaled = (part: readonly [number, number, number, number], scale: number) => part.map((side) => side * scale) as [number, number, number, number];

/** What the renderer does with a tint, for straight colors. */
function tintPixels(pixels: Uint8ClampedArray, tint: Float32Array): void {
  for (let channel = 0; channel < 3; channel++) {
    const [multiply, screen] = [tint[channel]!, tint[channel + 3]!];
    const tinted = Uint8ClampedArray.from({ length: 256 }, (_, value) => 255 * (1 - (1 - (value / 255) * multiply) * (1 - screen)));
    for (let i = channel; i < pixels.length; i += 4) pixels[i] = tinted[pixels[i]!]!;
  }
}

interface PhotoToDecode {
  readonly photo: PhotoToDraw;
  /** This many times smaller than it is. */
  readonly by: number;
}

/** A photo that is there more than once is read for its largest place. */
function toDecodeFor({ photos, crops }: Picture, boxes: readonly (PhotoBox | undefined)[], { readsSmaller, mostDecodedPixels }: SavingMemory): PhotoToDecode[] {
  if (!readsSmaller) return photos.map((photo) => ({ photo, by: 1 }));
  const timesSmaller = new Map<File, number>();
  photos.forEach(({ file, width, height }, i) => {
    const box = boxes[i];
    if (box) timesSmaller.set(file, Math.min(timesSmaller.get(file) ?? Infinity, timesSmallerIn(coverCrop(width, height, box.width, box.height, crops[i], box.outline), box)));
  });
  return photos.map((photo) => ({ photo, by: smallerBy(photo, timesSmaller.get(photo.file) ?? 1, mostDecodedPixels) }));
}

const pixelsOf = ({ photo: { width, height }, by }: PhotoToDecode) => (width / by) * (height / by);

/** Decodes a few photos ahead, as many as fit in `mostPixels`, but draws them in order and closes each at once. The same file again right after itself isn't decoded again. */
async function inOrder(photos: readonly PhotoToDecode[], mostPixels: number, mostPhotos: number, draw: (bitmap: ImageBitmap, index: number) => Promise<void>): Promise<void> {
  const ahead: { decoded: Promise<ImageBitmap | undefined>; pixels: number }[] = [];
  let pixels = 0;
  let started = 0;
  const unreadable: string[] = [];
  const isSameAsBefore = (i: number) => i > 0 && photos[i]!.photo.file === photos[i - 1]!.photo.file;
  let bitmap: ImageBitmap | undefined;
  let lastBreak = performance.now();
  for (let i = 0; i < photos.length; i++) {
    while (started < photos.length && unreadable.length === 0) {
      const photo = photos[started]!;
      if (isSameAsBefore(started)) {
        started++;
        continue;
      }
      const photoPixels = pixelsOf(photo);
      if (ahead.length > 0 && (ahead.length >= mostPhotos || pixels + photoPixels > mostPixels)) break;
      const decoded = decode(photo);
      decoded.catch(() => {}); // It is told when it is this one's turn.
      ahead.push({ decoded, pixels: photoPixels });
      pixels += photoPixels;
      started++;
    }
    if (!isSameAsBefore(i)) {
      const next = ahead.shift();
      if (!next) break;
      bitmap = await next.decoded;
      pixels -= next.pixels;
      if (!bitmap) unreadable.push(photos[i]!.photo.file.name);
      lastBreak = performance.now();
    } else if (performance.now() - lastBreak > BREAK_MS) {
      await new Promise((resolve) => setTimeout(resolve));
      lastBreak = performance.now();
    }
    if (bitmap && unreadable.length === 0) await draw(bitmap, i);
    if (i + 1 === photos.length || !isSameAsBefore(i + 1)) bitmap?.close();
  }
  if (unreadable.length > 0) throw new UnreadablePhotos(unreadable);
}

/** Files that answered when the picture was begun, and then no more. A photo can be decoded again for the next band. */
const silent = new Set<File>();
let onSilent = (_file: File) => {};

/** `tell` gets each file that falls silent, so that the next save doesn't ask it again. */
export function whenSilent(tell: (file: File) => void): void {
  onSilent = tell;
}

/** From the kept file when the chosen one went away, fell silent or can't be decoded since the picture was begun. After a few silent ones, the kept file comes first. */
export async function decode({ photo, by }: PhotoToDecode): Promise<ImageBitmap | undefined> {
  let undecoded: UndecodedPhoto | undefined;
  for (const file of silent.size < FEW ? [photo.file, photo.kept] : [photo.kept, photo.file]) {
    if (!file || silent.has(file)) continue;
    const decoding = decodeFile({ photo: { ...photo, file }, by });
    const bitmap = await unlessSilent(file, decoding, file === photo.file && photo.kept !== undefined).catch((error: unknown) => {
      if (!(error instanceof UndecodedPhoto)) throw error;
      undecoded ??= error;
      return undefined;
    });
    if (bitmap === "silent") {
      if (!silent.has(file)) onSilent(file);
      silent.add(file);
      void decoding.then((late) => late?.close(), () => {});
    } else if (bitmap) return bitmap;
  }
  if (undecoded) throw undecoded;
  return undefined;
}

/** Nothing when the file can't be read, or holds a picture of another size than the one that was added. */
async function decodeFile({ photo, by }: PhotoToDecode): Promise<ImageBitmap | undefined> {
  const { file, width, height } = photo;
  const smaller = by > 1 ? await decodeSmaller(photo, by) : undefined;
  if (smaller) return smaller;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file); // Upright: EXIF rotation is applied.
  } catch (error) {
    const isThere = await file.arrayBuffer().then((bytes) => canHaveShape(new DataView(bytes), photo), () => false);
    if (isThere) throw new UndecodedPhoto(file.name, error);
    return undefined;
  }
  if (bitmap.width === width && bitmap.height === height) return bitmap;
  bitmap.close();
  return undefined;
}
