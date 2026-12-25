import { copyForGraphicsCard } from "./picture-copy.ts";

/** Asks for a photo as large as fits in `width` by `height` pixels. */
export interface LookRequest {
  readonly photoId: string;
  readonly file: File;
  readonly width: number;
  readonly height: number;
}

/** Without a bitmap when the file can't be read. */
export interface LargePhoto extends Omit<LookRequest, "file"> {
  readonly bitmap: ImageBitmap | null;
}

addEventListener("message", async ({ data: { photoId, file, width, height } }: MessageEvent<LookRequest>) => {
  let original: ImageBitmap | undefined;
  try {
    original = await createImageBitmap(file);
    const scale = Math.min(1, width / original.width, height / original.height); // Never larger than it is.
    const side = (length: number) => Math.max(1, Math.round(length * scale));
    const bitmap = await copyForGraphicsCard(original, { x: 0, y: 0, width: original.width, height: original.height }, side(original.width), side(original.height));
    postMessage({ photoId, width, height, bitmap } satisfies LargePhoto, { transfer: [bitmap] });
  } catch {
    postMessage({ photoId, width, height, bitmap: null } satisfies LargePhoto);
  } finally {
    original?.close();
  }
});
