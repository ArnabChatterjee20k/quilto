import type { Thumbnail } from "@quilto/engine";
import { THUMBNAIL_SIZE } from "@quilto/renderer";
import type { SharperCopy } from "@quilto/renderer";
import { sampleOf } from "./photo-sample.ts";
import { copyForGraphicsCard } from "./picture-copy.ts";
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
  /** It was not made now. */
  readonly wasKept: boolean;
}

/**
 * WebKit on Linux sends a whole decoded photo to the graphics card and back to shrink it, so there it is shrunk while it is
 * decoded. Chromium is slower that way.
 */
const shrinksWhileDecoding = !hasWebGL();

addEventListener("message", async ({ data }: MessageEvent<PhotoRequest>) => {
  const bitmap = data.kept && (await openCopy(data.kept));
  if (data.kept && bitmap) {
    const { photoId, kept: { small, width, height } } = data;
    const sample = sampleOf(bitmap);
    postMessage({ photoId, bitmap, width, height, sample } satisfies DecodedPhoto, { transfer: [bitmap] });
    return postMessage({ photoId, small, width, height, sample, wasKept: true } satisfies SmallCopy);
  }
  await makeAnew(data);
});

async function makeAnew(request: PhotoRequest): Promise<void> {
  const decoded = await decode(request);
  if (!decoded.bitmap || !decoded.sample) return postMessage(decoded, { transfer: decoded.bitmap ? [decoded.bitmap] : [] });
  const { photoId, bitmap, width, height, sample } = decoded;
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  canvas.getContext("2d", { willReadFrequently: true })!.drawImage(bitmap, 0, 0); // Encoding reads it.
  postMessage(decoded, { transfer: [bitmap] });
  const isOpaque = sample.pixels.every((value, i) => i % 4 !== 3 || value === 255);
  const small = await canvas.convertToBlob(isOpaque ? { type: "image/jpeg", quality: 0.9 } : { type: "image/png" });
  postMessage({ photoId, small: new Uint8Array(await small.arrayBuffer()), width, height, sample, wasKept: false } satisfies SmallCopy);
}

async function decode({ photoId, file, copy }: PhotoRequest): Promise<DecodedPhoto> {
  let original: ImageBitmap | undefined;
  try {
    const shape = shrinksWhileDecoding && !copy ? await readPhotoShape(file) : undefined;
    if (shape) {
      const bitmap = await makeThumbnail(file, shape);
      return { photoId, bitmap, ...shape, sample: sampleOf(bitmap) };
    }
    // One decode gives both the size and the pixels. It is upright: EXIF rotation is already applied.
    original = await createImageBitmap(file);
    const { width, height } = original;
    if (copy) return { photoId, bitmap: copyForGraphicsCard(original, copy, copy.copyWidth, copy.copyHeight), width, height };
    const bitmap = await makeThumbnail(original, original);
    return { photoId, bitmap, width, height, sample: sampleOf(bitmap) };
  } catch {
    return { photoId, bitmap: null };
  } finally {
    original?.close();
  }
}

function makeThumbnail(original: ImageBitmap | File, { width, height }: PhotoShape): Promise<ImageBitmap> {
  const scale = Math.min(1, THUMBNAIL_SIZE / Math.max(width, height));
  // The default quality skips pixels when shrinking this much, which makes fine detail shimmer.
  return createImageBitmap(original, {
    resizeWidth: Math.max(1, Math.round(width * scale)),
    resizeHeight: Math.max(1, Math.round(height * scale)),
    resizeQuality: "high",
  });
}
