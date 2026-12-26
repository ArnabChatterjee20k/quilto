import type { Thumbnail } from "@quilto/engine";
import { THUMBNAIL_SIZE } from "@quilto/renderer";
import type { SharperCopy } from "@quilto/renderer";
import { FACE_PICTURE_SIZE } from "./face-picture.ts";
import { untilFilesCanBeRead } from "./file-reading.ts";
import { sampleOf } from "./photo-sample.ts";
import { copyForGraphicsCard } from "./picture-copy.ts";
import { drawShrunk, SHRINKING } from "./picture-shrinking.ts";
import { decodeSmaller, smallerBy } from "./smaller-decoding.ts";
import { readPhotoShape } from "./photo-shape.ts";
import type { PhotoShape } from "./photo-shape.ts";
import { hasWebGL } from "./picture-tiles.ts";
import { openCopy } from "./small-copies.ts";
import type { KeptCopy } from "./small-copies.ts";

/** Asks for a thumbnail, or for `copy` when there is one. */
export interface PhotoRequest {
  readonly photoId: string;
  readonly file: File;
  readonly copy?: SharperCopy;
  /** From an earlier import, for a thumbnail. */
  readonly kept?: KeptCopy;
  /** Never decodes the photo in full when a smaller one is enough. A few pixels come out a little different. */
  readonly isLean?: boolean;
}

/** `width` and `height` are the original's upright pixels. Thumbnails come with a `sample`. A file that can't be read has no bitmap. */
export type DecodedPhoto =
  | { readonly photoId: string; readonly bitmap: ImageBitmap; readonly width: number; readonly height: number; readonly sample?: Thumbnail }
  | { readonly photoId: string; readonly bitmap: null; /** This program itself couldn't be loaded, so nothing is known about the file. */ readonly isUntried?: true };

/** One that is made now comes a little after the thumbnail, so that doesn't wait for it. */
export interface SmallCopy extends Omit<KeptCopy, "small"> {
  readonly photoId: string;
  /** Undefined when it couldn't be made. Then the original has to do. */
  readonly small: Uint8Array<ArrayBuffer> | undefined;
  readonly sample: Thumbnail;
  /** A larger copy, to find faces in. Compressed, because the copies of many photos can wait for their turn. Undefined when only the original has more pixels. */
  readonly facePicture: Blob | undefined;
  /** It was not made now. */
  readonly wasKept: boolean;
}

const ENCODE_TRIES = 3;

/** A phone holds only two larger ones decoded at once, in all workers together. */
const MOST_PIXELS_BESIDE_OTHERS = 4_000_000;
const LARGE_AT_ONCE = 2;

/** Waits until this worker may decode a large photo, and gives what ends its turn. */
function takeTurn(): Promise<() => void> {
  return new Promise((resolve) => {
    if (!navigator.locks) return resolve(() => {});
    // The first one that is free. The other request is withdrawn, or ends at once.
    let isTaken = false;
    const others = new AbortController();
    for (let i = 0; i < LARGE_AT_ONCE; i++) void navigator.locks.request(`quilto-large-photo-${i}`, { signal: others.signal }, () => {
      if (isTaken) return undefined;
      isTaken = true;
      others.abort();
      return new Promise<void>((endTurn) => resolve(endTurn));
    }).catch(() => {});
  });
}

/**
 * WebKit on Linux sends a whole decoded photo to the graphics card and back to shrink it, so there it is shrunk while it is
 * decoded. Chromium is slower that way.
 */
const shrinksWhileDecoding = !hasWebGL();

addEventListener("message", async ({ data }: MessageEvent<PhotoRequest>) => {
  const bitmap = data.kept && (await openCopy(data.kept));
  if (data.kept && bitmap) {
    const { photoId, kept: { width, height } } = data;
    const sample = sampleOf(bitmap);
    // First, so that the photo is at its faces from the first frame.
    postMessage({ ...data.kept, photoId, sample, facePicture: undefined, wasKept: true } satisfies SmallCopy);
    return postMessage({ photoId, bitmap, width, height, sample } satisfies DecodedPhoto, { transfer: [bitmap] });
  }
  await makeAnew(data);
});

async function makeAnew(request: PhotoRequest): Promise<void> {
  const [decoded, larger] = await decode(request);
  if (!decoded.bitmap || !decoded.sample || !larger) return postMessage(decoded, { transfer: decoded.bitmap ? [decoded.bitmap] : [] });
  const { photoId, bitmap, width, height, sample } = decoded;
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  canvas.getContext("2d", { willReadFrequently: true })!.drawImage(bitmap, 0, 0); // Encoding reads it.
  postMessage(decoded, { transfer: [bitmap] });
  const isOpaque = sample.pixels.every((value, i) => i % 4 !== 3 || value === 255);
  const small = await encoded(canvas, isOpaque ? { type: "image/jpeg", quality: 0.9 } : { type: "image/png" });
  const facePicture = await larger.convertToBlob({ type: "image/jpeg", quality: 0.9 }).catch(() => undefined);
  postMessage({ photoId, small, width, height, sample, facePicture, wasKept: false } satisfies SmallCopy);
}

async function encoded(canvas: OffscreenCanvas, options: ImageEncodeOptions): Promise<Uint8Array<ArrayBuffer> | undefined> {
  for (let i = 0; i < ENCODE_TRIES; i++) {
    try {
      return new Uint8Array(await (await canvas.convertToBlob(options)).arrayBuffer());
    } catch (error) {
      console.warn("The small copy can’t be made:", error);
      await untilFilesCanBeRead(); // Not while the page is about to go (#934).
    }
  }
  return undefined;
}

/** Along with a thumbnail comes the larger copy that it was made from. */
async function decode({ photoId, file, copy, isLean }: PhotoRequest): Promise<[DecodedPhoto, larger?: OffscreenCanvas]> {
  let decoded: ImageBitmap | undefined;
  let endTurn = () => {};
  try {
    const shape = isLean || (shrinksWhileDecoding && !copy) ? await readPhotoShape(file) : undefined;
    const by = isLean && shape ? smallerBy({ file, ...shape }, copy ? Math.min(copy.width / copy.copyWidth, copy.height / copy.copyHeight) : Math.max(shape.width, shape.height) / FACE_PICTURE_SIZE) : 1;
    const smaller = shape && by > 1 ? await decodeSmaller({ file, ...shape }, by) : undefined;
    if (isLean && !smaller && !(shape && shape.width * shape.height <= MOST_PIXELS_BESIDE_OTHERS)) endTurn = await takeTurn();
    // One decode gives both the size and the pixels. It is upright: EXIF rotation is already applied.
    decoded = smaller ?? await createImageBitmap(file, shrinksWhileDecoding && !copy && shape ? resizedTo(shape, FACE_PICTURE_SIZE) : undefined);
    const { width, height } = shape ?? decoded;
    if (copy) {
      const part = smaller ? { x: copy.x / by, y: copy.y / by, width: copy.width / by, height: copy.height / by } : copy;
      return [{ photoId, bitmap: copyForGraphicsCard(decoded, part, copy.copyWidth, copy.copyHeight), width, height }];
    }
    const larger = shrink(decoded, FACE_PICTURE_SIZE);
    // The default quality skips pixels when shrinking this much, which makes fine detail shimmer.
    const bitmap = await createImageBitmap(larger, resizedTo(larger, THUMBNAIL_SIZE));
    return [{ photoId, bitmap, width, height, sample: sampleOf(bitmap) }, larger];
  } catch {
    return [{ photoId, bitmap: null }];
  } finally {
    decoded?.close();
    endTurn();
  }
}

/** Never larger than it is. */
function resizedTo({ width, height }: PhotoShape, longerSide: number) {
  const scale = Math.min(1, longerSide / Math.max(width, height));
  return { resizeWidth: Math.max(1, Math.round(width * scale)), resizeHeight: Math.max(1, Math.round(height * scale)), resizeQuality: SHRINKING } as const;
}

function shrink(picture: ImageBitmap, longerSide: number): OffscreenCanvas {
  const { resizeWidth, resizeHeight } = resizedTo(picture, longerSide);
  const canvas = new OffscreenCanvas(resizeWidth, resizeHeight);
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  context.imageSmoothingQuality = SHRINKING;
  drawShrunk(picture, picture.width / canvas.width, (source, scale) =>
    context.drawImage(source, 0, 0, picture.width * scale, picture.height * scale, 0, 0, canvas.width, canvas.height), true);
  return canvas;
}
