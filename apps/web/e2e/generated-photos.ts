import type { Page } from "@playwright/test";

export interface PhotoSpec {
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly color: string;
  /** Color of the stored picture's top half. */
  readonly topColor?: string;
  /** EXIF orientation. 6 means "turn a quarter clockwise to view". */
  readonly orientation?: number;
  /** Adds camera-like noise, so the file is as big and as slow to decode as a real photo. */
  readonly noisy?: boolean;
}

export interface PhotoFile {
  readonly name: string;
  readonly mimeType: string;
  readonly buffer: Buffer;
}

/** Draws photos in the browser and returns them as JPEG files. */
export async function generatePhotos(page: Page, specs: readonly PhotoSpec[]): Promise<PhotoFile[]> {
  const files: PhotoFile[] = [];
  for (const spec of specs) {
    const base64 = await page.evaluate(async ({ width, height, color, topColor, noisy }) => {
      const canvas = new OffscreenCanvas(width, height);
      const context = canvas.getContext("2d")!;
      context.fillStyle = color;
      context.fillRect(0, 0, width, height);
      context.fillStyle = topColor ?? color;
      context.fillRect(0, 0, width, height / 2);
      if (noisy) {
        const pixels = context.getImageData(0, 0, width, height);
        for (let i = 0; i < pixels.data.length; i++)
          if (i % 4 !== 3) pixels.data[i]! += 24 * Math.sin(i / 7919) + (Math.random() - 0.5) * 28;
        context.putImageData(pixels, 0, 0);
      }
      const blob = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.9 });
      const reader = new FileReader();
      await new Promise((resolve) => {
        reader.onload = resolve;
        reader.readAsDataURL(blob);
      });
      return (reader.result as string).split(",")[1]!;
    }, spec);
    const jpeg = Buffer.from(base64, "base64");
    files.push({
      name: spec.name,
      mimeType: "image/jpeg",
      buffer: spec.orientation ? withOrientation(jpeg, spec.orientation) : jpeg,
    });
  }
  return files;
}

/** Inserts an EXIF block holding only the orientation after the JPEG's start marker. */
function withOrientation(jpeg: Buffer, orientation: number): Buffer {
  const exif = Buffer.from("ffe10022457869660000" + "4d4d002a00000008" + "0001" + "0112000300000001" + "00000000" + "00000000", "hex");
  exif.writeUInt16BE(orientation, 28);
  return Buffer.concat([jpeg.subarray(0, 2), exif, jpeg.subarray(2)]);
}
