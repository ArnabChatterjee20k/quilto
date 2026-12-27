import type { Page } from "@playwright/test";

export interface PhotoSpec {
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly color: string;
  /** Color of the stored picture's top half. */
  readonly topColor?: string;
  /** Draws a simple face: its middle as parts of the width and height, and half its width as part of the width. */
  readonly face?: readonly [x: number, y: number, size: number];
  /** Their necks in another shade than the faces, for tests that count the pixels of faces. */
  readonly neck?: string;
  /** The same for several people. */
  readonly faces?: readonly (readonly [x: number, y: number, size: number])[];
  /** Fills the photo with things in many sizes. The same `place` is the same thing again, and `zoom` and `x` are how the person moved. A circle in its middle has the photo's `color`. */
  readonly scene?: { readonly place: number; readonly zoom?: number; readonly x?: number };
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
    const base64 = await page.evaluate(async ({ width, height, color, topColor, noisy, face, neck, scene, faces = face ? [face] : [] }) => {
      /** Three times the mean of the pixels around is close to a real blur. */
      const blurPixels = ({ data, width, height }: ImageData, radius: number) => {
        for (let round = 0; round < 3; round++)
          for (const [step, length, lines, nextLine] of [[4, width, height, width * 4], [width * 4, height, width, 4]] as const) {
            const line = new Float32Array(length);
            for (let at = 0; at < lines; at++)
              for (let channel = 0; channel < 3; channel++) {
                const start = at * nextLine + channel;
                for (let i = 0; i < length; i++) line[i] = data[start + i * step]!;
                for (let i = 0; i < length; i++) {
                  let sum = 0;
                  for (let away = -radius; away <= radius; away++) sum += line[Math.min(length - 1, Math.max(0, i + away))]!;
                  data[start + i * step] = sum / (2 * radius + 1);
                }
              }
          }
      };
      const canvas = new OffscreenCanvas(width, height);
      const context = canvas.getContext("2d")!;
      context.fillStyle = color;
      context.fillRect(0, 0, width, height);
      context.fillStyle = topColor ?? color;
      context.fillRect(0, 0, width, height / 2);
      for (const face of faces) {
        const [x, y, size] = [face[0] * width, face[1] * height, face[2] * width];
        const canBlur = Boolean(context.filter); // Not in Safari.
        const oval = (dx: number, dy: number, across: number, down: number, fill: string) => {
          context.fillStyle = fill;
          context.beginPath();
          context.ellipse(x + dx * size, y + dy * size, across * size, down * size, 0, 0, 7);
          context.fill();
        };
        if (canBlur) context.filter = `blur(${size * 0.03}px)`;
        const [skin, hair] = ["#8a5a3c", "#2a1c14"];
        oval(0, 1.2, 0.4, 0.7, neck ?? skin);
        oval(0, -0.25, 1.02, 1.3, hair);
        oval(0, 0, 0.85, 1.15, skin);
        for (const side of [-1, 1]) {
          oval(side * 0.36, -0.32, 0.22, 0.05, hair);
          oval(side * 0.36, -0.1, 0.17, 0.09, "#ffffff");
          oval(side * 0.36, -0.1, 0.085, 0.09, hair);
        }
        oval(0, 0.25, 0.16, 0.1, "#0003");
        oval(0, 0.58, 0.32, 0.09, "#9a4038");
        if (canBlur) context.filter = "none";
        else {
          const [left, top] = [Math.max(0, Math.floor(x - size * 1.5)), Math.max(0, Math.floor(y - size * 2))];
          const part = context.getImageData(left, top, Math.min(width - left, Math.ceil(size * 3)), Math.min(height - top, Math.ceil(size * 4.5)));
          blurPixels(part, Math.max(1, Math.round(size * 0.03)));
          context.putImageData(part, left, top);
        }
      }
      if (scene) {
        let seed = scene.place * 7919;
        const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
        const [zoom, right] = [scene.zoom ?? 1, scene.x ?? 0];
        const circle = (x: number, y: number, radius: number, fill: string) => {
          context.fillStyle = fill;
          context.beginPath();
          context.arc(width * (x + 0.5), height / 2 + y * width, radius * width, 0, 7);
          context.fill();
        };
        for (let i = 1; i < 40; i++) {
          const fill = `hsl(${random() * 360} ${40 + random() * 50}% ${15 + random() * 50}%)`;
          circle((random() - 0.5) * zoom + right, (random() - 0.5) * zoom, (0.3 / Math.sqrt(i)) * zoom, fill);
        }
        circle(0, 0, 0.06, color);
      }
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

/** The photo with a date that a camera would have written. */
export function taken(photo: PhotoFile, date: string): PhotoFile {
  const tag = (id: number, type: number, count: number, value: number) => {
    const bytes = Buffer.alloc(18);
    bytes.writeUInt16LE(1);
    bytes.writeUInt16LE(id, 2);
    bytes.writeUInt16LE(type, 4);
    bytes.writeUInt32LE(count, 6);
    bytes.writeUInt32LE(value, 10);
    return bytes;
  };
  const exif = Buffer.concat([Buffer.from("Exif\0\0II*\0\x08\0\0\0", "latin1"), tag(0x8769, 4, 1, 26), tag(0x9003, 2, 20, 44), Buffer.from(`${date}\0`)]);
  const head = Buffer.from([0xff, 0xe1, 0, 0]);
  head.writeUInt16BE(exif.length + 2, 2);
  return { ...photo, buffer: Buffer.concat([photo.buffer.subarray(0, 2), head, exif, photo.buffer.subarray(2)]) };
}
