import type { PhotoToDraw } from "./picture.ts";

/**
 * How many times smaller a photo can be read for a place where it is drawn `timesSmaller`. A JPEG is stored in blocks of 8 pixels, and some
 * browsers can skip the detail in them. Only sizes that divide evenly, so that no edge moves.
 */
export function smallerBy({ file, width, height }: PhotoToDraw, timesSmaller: number): number {
  if (file.type !== "image/jpeg" || !("ImageDecoder" in globalThis)) return 1;
  return [8, 4, 2].find((by) => by <= timesSmaller && width % by === 0 && height % by === 0) ?? 1;
}

/** Never holds the photo in full. Upright, in the same colors as `createImageBitmap(file)`. Nothing when the browser can't do it. */
export async function decodeSmaller({ file, width, height }: PhotoToDraw, by: number): Promise<ImageBitmap | undefined> {
  const [desiredWidth, desiredHeight] = [width / by, height / by];
  let decoder: ImageDecoder | undefined;
  let frame: VideoFrame | undefined;
  try {
    decoder = new ImageDecoder({ type: file.type, data: file.stream(), desiredWidth, desiredHeight });
    frame = (await decoder.decode()).image;
    if (frame.displayWidth !== desiredWidth || frame.displayHeight !== desiredHeight) return undefined;
    return await createImageBitmap(frame); // Chromium skips pixels when it draws the frame itself smaller.
  } catch {
    return undefined;
  } finally {
    frame?.close();
    decoder?.close();
  }
}
