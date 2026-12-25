import { neededPart } from "./photo-zoom.ts";
import type { NeededPart, Size, Zoom } from "./photo-zoom.ts";
import { copyForGraphicsCard } from "./picture-copy.ts";

/** Asks for what shows of a photo in an area, sharp. */
export interface LookRequest {
  readonly photoId: string;
  readonly file: File;
  /** In pixels of the screen. */
  readonly area: Size;
  readonly zoom: Zoom;
}

export interface LargePhoto {
  readonly photoId: string;
  /** Missing when the file can't be read. */
  readonly read?: { readonly bitmap: ImageBitmap; readonly part: NeededPart; readonly original: Size };
}

addEventListener("message", async ({ data: { photoId, file, area, zoom } }: MessageEvent<LookRequest>) => {
  let original: ImageBitmap | undefined;
  try {
    original = await createImageBitmap(file);
    const size: Size = { width: original.width, height: original.height };
    const part = neededPart(size, area, zoom);
    const side = (length: number) => Math.max(1, Math.round(length * part.scale));
    const bitmap = await copyForGraphicsCard(original, part, side(part.width), side(part.height));
    postMessage({ photoId, read: { bitmap, part, original: size } } satisfies LargePhoto, { transfer: [bitmap] });
  } catch {
    postMessage({ photoId } satisfies LargePhoto);
  } finally {
    original?.close();
  }
});
