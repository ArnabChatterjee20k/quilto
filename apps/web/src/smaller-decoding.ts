import type { PhotoToDraw } from "./picture.ts";

/** From so many times as large as its place on, a photo lost nothing that could be measured. */
const CLEARLY_LARGER = 1.5;

let canReadSmaller = false;
let trial: Promise<boolean> | undefined;

/**
 * Finds out whether the browser can read a JPEG smaller than it is. Safari has an `ImageDecoder` too, but it takes no notice of the wanted
 * size, so each photo would be decoded twice, and more of them in full at once than there is memory for. Await it before `smallerBy`.
 */
export function tryReadingSmaller(): Promise<boolean> {
  return (trial ??= (async () => {
    if (!("ImageDecoder" in globalThis)) return false;
    const canvas = new OffscreenCanvas(16, 16);
    canvas.getContext("2d");
    const file = new File([await canvas.convertToBlob({ type: "image/jpeg" })], "", { type: "image/jpeg" });
    const bitmap = await decodeSmaller({ file, width: 16, height: 16 }, 2);
    bitmap?.close();
    return (canReadSmaller = bitmap !== undefined);
  })().catch(() => false));
}

/**
 * How many times smaller a photo can be read for a place where it is drawn `timesSmaller`. A JPEG is stored in blocks of 8 pixels, and some
 * browsers can skip the detail in them. Only sizes that divide evenly, so that no edge moves.
 * One that is hardly larger than its place loses some of its finest detail, so then the next larger size is read when it has at most `mostPixels`.
 */
export function smallerBy({ file, width, height }: PhotoToDraw, timesSmaller: number, mostPixels = 0): number {
  if (!canReadSmaller || file.type !== "image/jpeg") return 1;
  const by = [8, 4, 2].find((by) => by <= timesSmaller && width % by === 0 && height % by === 0) ?? 1;
  const isLarger = by > 1 && timesSmaller < by * CLEARLY_LARGER && (width * height * 4) / by ** 2 <= mostPixels;
  return isLarger ? by / 2 : by;
}

let isAble: Promise<boolean> | undefined;
/** Tried once with a tiny picture. Some browsers have the decoder, but give the full size. */
export const canDecodeSmaller = () => (isAble ??= (async () => {
  if (!("ImageDecoder" in globalThis)) return false;
  const canvas = new OffscreenCanvas(16, 16);
  canvas.getContext("2d");
  const file = new File([await canvas.convertToBlob({ type: "image/jpeg" })], "", { type: "image/jpeg" });
  const bitmap = await decodeSmaller({ file, width: 16, height: 16 }, 2);
  bitmap?.close();
  return bitmap !== undefined;
})().catch(() => false));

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
