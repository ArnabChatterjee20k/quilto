import type { Thumbnail } from "@quilto/engine";
import { THUMBNAIL_SIZE } from "@quilto/renderer";
import type { SharperCopy } from "@quilto/renderer";
import { sampleOf } from "./photo-sample.ts";

/** Asks for a thumbnail, or for `copy` when there is one. */
export interface PhotoRequest {
  readonly photoId: string;
  readonly file: File;
  readonly copy?: SharperCopy;
}

/** The longer side of the copy that faces are looked for in. In a smaller one, small faces are missed. */
const FACE_PICTURE_SIZE = 256;

/** `width` and `height` are the original's upright pixels. Thumbnails come with a `sample` and a small copy to find faces in. A file that can't be read has no bitmap. */
export type DecodedPhoto =
  | { readonly photoId: string; readonly bitmap: ImageBitmap; readonly width: number; readonly height: number; readonly sample?: Thumbnail; readonly facePicture?: Blob }
  | { readonly photoId: string; readonly bitmap: null };

addEventListener("message", async ({ data }: MessageEvent<PhotoRequest>) => {
  const decoded = await decode(data);
  postMessage(decoded, { transfer: decoded.bitmap ? [decoded.bitmap] : [] });
});

async function decode({ photoId, file, copy }: PhotoRequest): Promise<DecodedPhoto> {
  let original: ImageBitmap | undefined;
  let small: ImageBitmap | undefined;
  try {
    // One decode gives both the size and the pixels. It is upright: EXIF rotation is already applied.
    original = await createImageBitmap(file);
    const { width, height } = original;
    if (copy) return { photoId, bitmap: makeSharperCopy(original, copy), width, height };
    small = await shrink(original, original, FACE_PICTURE_SIZE);
    const bitmap = await shrink(small, original, THUMBNAIL_SIZE);
    return { photoId, bitmap, width, height, sample: sampleOf(bitmap), facePicture: await jpegOf(small) };
  } catch {
    return { photoId, bitmap: null };
  } finally {
    original?.close();
    small?.close();
  }
}

function shrink(source: ImageBitmap, { width, height }: { width: number; height: number }, longerSide: number): Promise<ImageBitmap> {
  const scale = Math.min(1, longerSide / Math.max(width, height));
  // The default quality skips pixels when shrinking this much, which makes fine detail shimmer.
  return createImageBitmap(source, {
    resizeWidth: Math.max(1, Math.round(width * scale)),
    resizeHeight: Math.max(1, Math.round(height * scale)),
    resizeQuality: "high",
  });
}

/** Compressed, because the copies of many photos can wait for their turn. */
function jpegOf(bitmap: ImageBitmap): Promise<Blob> {
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
  return canvas.convertToBlob({ type: "image/jpeg", quality: 0.9 });
}

/** Drawn on a canvas because Chromium skips pixels when createImageBitmap crops and shrinks at once. */
function makeSharperCopy(original: ImageBitmap, { x, y, width, height, copyWidth, copyHeight }: SharperCopy): ImageBitmap {
  const canvas = new OffscreenCanvas(copyWidth, copyHeight);
  const context = canvas.getContext("2d")!;
  context.imageSmoothingQuality = "high";
  context.drawImage(original, x, y, width, height, 0, 0, copyWidth, copyHeight);
  return canvas.transferToImageBitmap();
}
