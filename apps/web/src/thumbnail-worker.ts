import { THUMBNAIL_SIZE } from "@quilto/renderer";

export interface ThumbnailRequest {
  readonly photoId: string;
  readonly file: File;
}

/** Width and height are the original's upright pixels. A file that can't be read has no thumbnail. */
export type ThumbnailResult =
  | { readonly photoId: string; readonly thumbnail: ImageBitmap; readonly width: number; readonly height: number }
  | { readonly photoId: string; readonly thumbnail: null };

addEventListener("message", async ({ data }: MessageEvent<ThumbnailRequest>) => {
  const result = await readThumbnail(data);
  postMessage(result, { transfer: result.thumbnail ? [result.thumbnail] : [] });
});

async function readThumbnail({ photoId, file }: ThumbnailRequest): Promise<ThumbnailResult> {
  let original: ImageBitmap | undefined;
  try {
    // One decode gives both the size and the pixels. It is upright: EXIF rotation is already applied.
    original = await createImageBitmap(file);
    const { width, height } = original;
    const scale = Math.min(1, THUMBNAIL_SIZE / Math.max(width, height));
    // The default quality skips pixels when shrinking this much, which makes fine detail shimmer.
    const thumbnail = await createImageBitmap(original, {
      resizeWidth: Math.max(1, Math.round(width * scale)),
      resizeHeight: Math.max(1, Math.round(height * scale)),
      resizeQuality: "high",
    });
    return { photoId, thumbnail, width, height };
  } catch {
    return { photoId, thumbnail: null };
  } finally {
    original?.close();
  }
}
