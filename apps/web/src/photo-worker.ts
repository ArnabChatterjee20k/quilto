import type { Thumbnail } from "@quilto/engine";
import { THUMBNAIL_SIZE } from "@quilto/renderer";
import type { SharperCopy } from "@quilto/renderer";
import { FACE_PICTURE_SIZE } from "./face-picture.ts";
import { sampleOf } from "./photo-sample.ts";
import { copyForGraphicsCard } from "./picture-copy.ts";
import { openCopy } from "./small-copies.ts";
import type { KeptCopy } from "./small-copies.ts";

/** Asks for a thumbnail, or for `copy` when there is one. */
export interface PhotoRequest {
  readonly photoId: string;
  readonly file: File;
  readonly copy?: SharperCopy;
  /** From an earlier import, for a thumbnail. */
  readonly kept?: KeptCopy;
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
  /** A larger copy, to find faces in. Compressed, because the copies of many photos can wait for their turn. Undefined when only the original has more pixels. */
  readonly facePicture: Blob | undefined;
  /** It was not made now. */
  readonly wasKept: boolean;
}

addEventListener("message", async ({ data }: MessageEvent<PhotoRequest>) => {
  const bitmap = data.kept && (await openCopy(data.kept));
  if (data.kept && bitmap) {
    const { photoId, kept: { small, width, height } } = data;
    const sample = sampleOf(bitmap);
    postMessage({ photoId, bitmap, width, height, sample } satisfies DecodedPhoto, { transfer: [bitmap] });
    return postMessage({ photoId, small, width, height, sample, facePicture: undefined, wasKept: true } satisfies SmallCopy);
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
  const small = await canvas.convertToBlob(isOpaque ? { type: "image/jpeg", quality: 0.9 } : { type: "image/png" });
  const facePicture = await larger.convertToBlob({ type: "image/jpeg", quality: 0.9 }).catch(() => undefined);
  postMessage({ photoId, small: new Uint8Array(await small.arrayBuffer()), width, height, sample, facePicture, wasKept: false } satisfies SmallCopy);
}

/** Along with a thumbnail comes the larger copy that it was made from. */
async function decode({ photoId, file, copy }: PhotoRequest): Promise<[DecodedPhoto, larger?: OffscreenCanvas]> {
  let original: ImageBitmap | undefined;
  try {
    // One decode gives both the size and the pixels. It is upright: EXIF rotation is already applied.
    original = await createImageBitmap(file);
    const { width, height } = original;
    if (copy) return [{ photoId, bitmap: copyForGraphicsCard(original, copy, copy.copyWidth, copy.copyHeight), width, height }];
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
