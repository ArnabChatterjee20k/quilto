import { sharpnessOf } from "@quilto/engine";
import type { Thumbnail } from "@quilto/engine";
import { THUMBNAIL_SIZE } from "@quilto/renderer";
import type { SharperCopy } from "@quilto/renderer";
import { FACE_PICTURE_SIZE } from "./face-picture.ts";
import { untilFilesCanBeRead } from "./file-reading.ts";
import { waitForTurn } from "./large-photos.ts";
import { sampleOf } from "./photo-sample.ts";
import { copyForGraphicsCard } from "./picture-copy.ts";
import { drawShrunk, SHRINKING } from "./picture-shrinking.ts";
import { decodeSmaller, smallerBy, tryReadingSmaller } from "./smaller-decoding.ts";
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
  /** The page that asks, for its turns with large photos. */
  readonly page?: string;
}

/** `width` and `height` are the original's upright pixels. Thumbnails come with a `sample`. A file that can't be read has no bitmap. */
export type DecodedPhoto =
  | { readonly photoId: string; readonly bitmap: ImageBitmap; readonly width: number; readonly height: number; readonly sample?: Thumbnail; readonly sharpness?: number }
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

/** Smaller ones are decoded beside any others on a phone. */
const MOST_PIXELS_BESIDE_OTHERS = 4_000_000;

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
    const { sharpness } = data.kept;
    return postMessage({ photoId, bitmap, width, height, sample, ...(sharpness !== undefined && { sharpness }) } satisfies DecodedPhoto, { transfer: [bitmap] });
  }
  await makeAnew(data);
});

async function makeAnew(request: PhotoRequest): Promise<void> {
  const [decoded, larger] = await decode(request);
  if (!decoded.bitmap || !decoded.sample || !larger) return postMessage(decoded, { transfer: decoded.bitmap ? [decoded.bitmap] : [] });
  const { photoId, bitmap, width, height, sample, sharpness } = decoded;
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  canvas.getContext("2d", { willReadFrequently: true })!.drawImage(bitmap, 0, 0); // Encoding reads it.
  postMessage(decoded, { transfer: [bitmap] });
  const isOpaque = sample.pixels.every((value, i) => i % 4 !== 3 || value === 255);
  const small = await encoded(canvas, isOpaque ? { type: "image/jpeg", quality: 0.9 } : { type: "image/png" });
  const facePicture = await larger.convertToBlob({ type: "image/jpeg", quality: 0.9 }).catch(() => undefined);
  postMessage({ photoId, small, width, height, sample, ...(sharpness !== undefined && { sharpness }), facePicture, wasKept: false } satisfies SmallCopy);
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
async function decode({ photoId, file, copy, isLean, page = "" }: PhotoRequest): Promise<[DecodedPhoto, larger?: OffscreenCanvas]> {
  let decoded: ImageBitmap | undefined;
  let endTurn = () => {};
  try {
    if (isLean) await tryReadingSmaller();
    const shape = isLean || (shrinksWhileDecoding && !copy) ? await readPhotoShape(file) : undefined;
    const by = isLean && shape ? smallerBy({ file, ...shape }, copy ? Math.min(copy.width / copy.copyWidth, copy.height / copy.copyHeight) : Math.max(shape.width, shape.height) / FACE_PICTURE_SIZE) : 1;
    const smaller = shape && by > 1 ? await decodeSmaller({ file, ...shape }, by) : undefined;
    if (isLean && !smaller && !(shape && shape.width * shape.height <= MOST_PIXELS_BESIDE_OTHERS)) endTurn = await waitForTurn(page);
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
    const sample = sampleOf(bitmap);
    if (hasEmptyPart(sample) && (await isJpeg(file))) throw new Error("A part of the file is missing");
    const sharpness = sharpnessOf({ width: larger.width, height: larger.height, pixels: larger.getContext("2d")!.getImageData(0, 0, larger.width, larger.height).data }); // Before the thumbnail is too small to tell.
    return [{ photoId, bitmap, width, height, sample, ...(sharpness !== undefined && { sharpness }) }, larger];
  } catch {
    return [{ photoId, bitmap: null }];
  } finally {
    decoded?.close();
    endTurn();
  }
}

const hasEmptyPart = ({ pixels }: Thumbnail) => pixels.some((value, i) => i % 4 === 3 && value === 0);

/** These have no transparent pixels. WebKit leaves them where the file ends too early. Other browsers don't open such a file. */
async function isJpeg(file: Blob): Promise<boolean> {
  const [first, second] = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  return first === 0xff && second === 0xd8;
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
