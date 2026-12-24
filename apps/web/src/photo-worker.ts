import type { Thumbnail } from "@quilto/engine";
import { THUMBNAIL_SIZE } from "@quilto/renderer";
import type { SharperCopy } from "@quilto/renderer";
import { FACE_PICTURE_SIZE } from "./face-picture.ts";
import { sampleOf } from "./photo-sample.ts";

/** Asks for a thumbnail, or for `copy` when there is one. */
export interface PhotoRequest {
  readonly photoId: string;
  readonly file: File;
  readonly copy?: SharperCopy;
}

/** `width` and `height` are the original's upright pixels. Thumbnails come with a `sample`. A file that can't be read has no bitmap. */
export type DecodedPhoto =
  | { readonly photoId: string; readonly bitmap: ImageBitmap; readonly width: number; readonly height: number; readonly sample?: Thumbnail }
  | { readonly photoId: string; readonly bitmap: null };

/** Comes a little after the thumbnail, so that doesn't wait for it. */
export interface SmallCopy {
  readonly photoId: string;
  /** The thumbnail as a JPEG or PNG file. */
  readonly small: Uint8Array<ArrayBuffer>;
  readonly width: number;
  readonly height: number;
  readonly sample: Thumbnail;
  /** A larger copy, to find faces in. Compressed, because the copies of many photos can wait for their turn. */
  readonly facePicture: Blob | undefined;
}

addEventListener("message", async ({ data }: MessageEvent<PhotoRequest>) => {
  const [decoded, larger] = await decode(data);
  if (!decoded.bitmap || !decoded.sample || !larger) return postMessage(decoded, { transfer: decoded.bitmap ? [decoded.bitmap] : [] });
  const { photoId, bitmap, width, height, sample } = decoded;
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  canvas.getContext("2d", { willReadFrequently: true })!.drawImage(bitmap, 0, 0); // Encoding reads it.
  postMessage(decoded, { transfer: [bitmap] });
  const isOpaque = sample.pixels.every((value, i) => i % 4 !== 3 || value === 255);
  const small = await canvas.convertToBlob(isOpaque ? { type: "image/jpeg", quality: 0.9 } : { type: "image/png" });
  const facePicture = await larger.convertToBlob({ type: "image/jpeg", quality: 0.9 }).catch(() => undefined); // The photo is kept without it.
  postMessage({ photoId, small: new Uint8Array(await small.arrayBuffer()), width, height, sample, facePicture } satisfies SmallCopy);
});

/** Along with a thumbnail comes the larger copy that it was made from. */
async function decode({ photoId, file, copy }: PhotoRequest): Promise<[DecodedPhoto, larger?: OffscreenCanvas]> {
  let original: ImageBitmap | undefined;
  try {
    // One decode gives both the size and the pixels. It is upright: EXIF rotation is already applied.
    original = await createImageBitmap(file);
    const { width, height } = original;
    if (copy) return [{ photoId, bitmap: makeSharperCopy(original, copy), width, height }];
    const larger = shrink(original, FACE_PICTURE_SIZE);
    const bitmap = await makeThumbnail(larger);
    return [{ photoId, bitmap, width, height, sample: sampleOf(bitmap) }, larger];
  } catch {
    return [{ photoId, bitmap: null }];
  } finally {
    original?.close();
  }
}

function shrink(original: ImageBitmap, longerSide: number): OffscreenCanvas {
  const scale = Math.min(1, longerSide / Math.max(original.width, original.height));
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(original.width * scale)), Math.max(1, Math.round(original.height * scale)));
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  context.imageSmoothingQuality = "high";
  context.drawImage(original, 0, 0, canvas.width, canvas.height);
  return canvas;
}

function makeThumbnail(original: OffscreenCanvas): Promise<ImageBitmap> {
  const { width, height } = original;
  const scale = Math.min(1, THUMBNAIL_SIZE / Math.max(width, height));
  // The default quality skips pixels when shrinking this much, which makes fine detail shimmer.
  return createImageBitmap(original, {
    resizeWidth: Math.max(1, Math.round(width * scale)),
    resizeHeight: Math.max(1, Math.round(height * scale)),
    resizeQuality: "high",
  });
}

/** Drawn on a canvas because Chromium skips pixels when createImageBitmap crops and shrinks at once. */
function makeSharperCopy(original: ImageBitmap, { x, y, width, height, copyWidth, copyHeight }: SharperCopy): ImageBitmap {
  const canvas = new OffscreenCanvas(copyWidth, copyHeight);
  const context = canvas.getContext("2d")!;
  context.imageSmoothingQuality = "high";
  context.drawImage(original, x, y, width, height, 0, 0, copyWidth, copyHeight);
  return canvas.transferToImageBitmap();
}
