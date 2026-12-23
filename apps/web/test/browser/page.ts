import { placePhotos } from "@quilto/engine";
import type { Collage } from "@quilto/engine";
import { createRenderer } from "@quilto/renderer";
import { drawPicture, UnreadablePhotos } from "../../src/picture-drawing.ts";
import { pictureSize } from "../../src/picture.ts";
import type { PhotoToDraw, Picture, PictureChoices } from "../../src/picture.ts";
import { savePicture } from "../../src/save-picture.ts";

export interface CheckResult {
  readonly name: string;
  /** Empty when the check passed. */
  readonly problem: string;
}
declare global {
  interface Window {
    runChecks(): Promise<CheckResult[]>;
    save(choices: PictureChoices): Promise<unknown>;
    /** Compares a saved file with the same picture drawn at once. */
    compareSaved(base64: string, choices: PictureChoices): Promise<string>;
  }
}

/** Colors change with the place in the photo, so a wrong crop, turn or stretch shows. */
async function photo(name: string, width: number, height: number, opacity = 1): Promise<PhotoToDraw> {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d")!;
  const pixels = context.createImageData(width, height);
  for (let i = 0, y = 0; y < height; y++)
    for (let x = 0; x < width; x++, i += 4)
      pixels.data.set([(x / width) * 255, (y / height) * 255, 255 - (x / width) * 200, (x + y) / (width + height) < 0.5 ? 255 : opacity * 255], i);
  context.putImageData(pixels, 0, 0);
  return { file: new File([await canvas.convertToBlob()], name), width, height };
}

const shapes = [[900, 600], [600, 900], [1000, 400], [300, 300], [200, 1100], [1600, 1200], [640, 480]] as const;
const photos = Promise.all(shapes.map(([width, height], i) => photo(`photo-${i}.png`, width, height, i === 3 ? 0.4 : 1)));

async function pictureOf(changes: Partial<Collage> = {}): Promise<Picture> {
  const collage: Collage = {
    canvas: { width: 1200, height: 800 }, layout: { kind: "justified", rows: "auto" },
    margin: 40, gap: 13.3, cornerRadius: 0, background: [0.9, 0.5, 0.2, 1], ...changes,
  };
  const all = await photos;
  return { collage, photos: all, placements: placePhotos(all.map(({ width, height }, i) => ({ id: `${i}`, width, height })), collage) };
}

async function drawn(picture: Picture, scale: number, bandPixels?: number): Promise<Uint8ClampedArray> {
  const size = pictureSize(picture.collage, scale);
  const pixels = new Uint8ClampedArray(size.width * size.height * 4);
  let at = 0;
  let progress = 0;
  await drawPicture(picture, size, (rgba) => {
    pixels.set(rgba, at);
    at += rgba.length;
  }, (part) => {
    if (part < progress || part > 1) throw new Error(`progress went from ${progress} to ${part}`);
    progress = part;
  }, bandPixels);
  if (at !== pixels.length || progress !== 1) throw new Error(`${at} of ${pixels.length} bytes drawn, progress ${progress}`);
  return pixels;
}

/** What the app shows, with one screen pixel for each pixel of the file. */
async function preview({ collage, photos: all, placements }: Picture, scale: number): Promise<Uint8ClampedArray> {
  const { width, height } = pictureSize(collage, scale);
  const element = document.createElement("canvas");
  const renderer = createRenderer(element, { onRestored() {} });
  renderer.resize(width, height, 1);
  for (const [i, { file }] of all.entries()) {
    const original = await createImageBitmap(file);
    const shrink = 128 / Math.max(original.width, original.height);
    const small = await createImageBitmap(original, { resizeWidth: Math.round(original.width * shrink), resizeHeight: Math.round(original.height * shrink), resizeQuality: "high" });
    renderer.setThumbnail(`${i}`, small, original);
  }
  renderer.setCollage(collage, all.map((_, i) => `${i}`), placements);
  renderer.setView({ scale: width / collage.canvas.width, offsetX: 0, offsetY: 0 });
  renderer.draw();
  const context = new OffscreenCanvas(width, height).getContext("2d")!;
  context.drawImage(element, 0, 0);
  renderer.dispose();
  return context.getImageData(0, 0, width, height).data;
}

/** How many pixels are more than `tolerance` apart, and the most any is. */
function compare(a: Uint8ClampedArray, b: Uint8ClampedArray, tolerance: number): { count: number; most: number; at: number } {
  if (a.length !== b.length) throw new Error(`sizes differ: ${a.length} and ${b.length}`);
  const result = { count: 0, most: 0, at: -1 };
  for (let i = 0; i < a.length; i += 4) {
    const off = Math.max(...[0, 1, 2, 3].map((channel) => Math.abs(a[i + channel]! - b[i + channel]!)));
    if (off > tolerance) result.count++;
    if (off > result.most) [result.most, result.at] = [off, i / 4];
  }
  return result;
}

function expect(holds: boolean, what: string): void {
  if (!holds) throw new Error(what);
}

const checks: Record<string, () => Promise<void>> = {
  "never lets the background through between photos that touch": async () => {
    for (const layout of [{ kind: "grid", columns: 3 }, { kind: "justified", rows: 3 }, { kind: "masonry", columns: 3 }, { kind: "mosaic", seed: 5 }] as const) {
      const all = Array.from({ length: 11 }, (_, i) => i);
      const opaque = (await photos)[0]!;
      const collage: Collage = { canvas: { width: 1201, height: 807 }, layout, margin: 0, gap: 0, cornerRadius: 0, background: [0, 1, 0, 0] };
      const picture = { collage, photos: all.map(() => opaque), placements: placePhotos(all.map((i) => ({ id: `${i}`, width: 900, height: 600 })), collage) };
      for (const scale of [0.5, 1, 1.37]) {
        const pixels = await drawn(picture, scale);
        const clear = pixels.findIndex((value, i) => i % 4 === 3 && value < 255);
        expect(clear < 0, `${layout.kind} at ${scale}: pixel ${(clear - 3) / 4} is see-through`);
      }
    }
  },
  "is the same whatever the height of the bands": async () => {
    for (const [changes, angles] of [[{ cornerRadius: 30 }, []], [{ gap: 0 }, []], [{ cornerRadius: 30 }, [0, 20, 0, -35, 0, 90, 0]]] as const) {
      const picture = { ...(await pictureOf(changes)), angles: Float32Array.from(angles) };
      const whole = await drawn(picture, 1);
      for (const rows of [64, 101, 400]) {
        // Chromium rounds some colors one step differently at another height, and smooths a few pixels of a curved or turned edge differently.
        const { count, most, at } = compare(await drawn(picture, 1, 1200 * rows), whole, 1);
        const problem = `bands of ${rows} rows, ${angles.length} turned: ${count} pixels differ, most ${most} at ${at % 1200},${Math.floor(at / 1200)}`;
        expect("gap" in changes ? count === 0 : count <= (angles.length > 0 ? 1000 : 60) && most <= 24, problem);
      }
    }
  },
  "leaves what no photo covers as see-through as the background": async () => {
    const pixels = await drawn(await pictureOf({ background: [1, 0, 0, 0.5] }), 1);
    expect(`${pixels.slice(0, 4)}` === "255,0,0,128", `the corner is ${pixels.slice(0, 4)}`);
  },
  "turns photos around their center": async () => {
    const [first] = await photos;
    const collage: Collage = { canvas: { width: 300, height: 300 }, layout: { kind: "grid", columns: 1 }, margin: 0, gap: 0, cornerRadius: 0, background: [1, 1, 1, 1] };
    const picture = { collage, photos: [first!], placements: Float32Array.of(50, 100, 200, 100), angles: Float32Array.of(90) };
    const pixels = await drawn(picture, 1);
    const at = (x: number, y: number) => [...pixels.slice((y * 300 + x) * 4, (y * 300 + x) * 4 + 3)];
    // A quarter turn clockwise: the photo's left side is on top, and it covers 100 to 200 by 50 to 250.
    expect(at(150, 55)[0]! < 15 && at(150, 245)[0]! > 240, `top is ${at(150, 55)}, bottom is ${at(150, 245)}`);
    expect(at(105, 150)[1]! > at(195, 150)[1]!, `left is ${at(105, 150)}, right is ${at(195, 150)}`);
    expect(at(95, 150).every((value) => value === 255), `beside it is ${at(95, 150)}`);
  },
  "names every photo that is not the one that was added": async () => {
    const picture = await pictureOf();
    const changed = picture.photos.map((entry, i) => i === 1 ? { ...entry, width: 601 } : i === 4 ? { ...entry, file: new File(["not a photo"], "broken.png") } : entry);
    const error = await drawn({ ...picture, photos: changed }, 1).catch((reason: unknown) => reason);
    expect(error instanceof UnreadablePhotos, `it ended with ${error}`);
    expect((error as UnreadablePhotos).names.includes("photo-1.png"), `it names ${(error as UnreadablePhotos).names}`);
  },
};
for (const layout of [{ kind: "grid", columns: 3 }, { kind: "justified", rows: 2 }, { kind: "masonry", columns: 3 }, { kind: "mosaic", seed: 3 }] as const)
  for (const scale of [0.5, 1])
    checks[`looks like the preview: ${layout.kind} at ${scale}`] = async () => {
      for (const [gap, cornerRadius] of [[13.3, 0], [13.3, 45], [0, 0], [0, 45]] as const) {
        const picture = await pictureOf({ layout, gap, cornerRadius });
        const { width } = pictureSize(picture.collage, scale);
        const [saved, shown] = [await drawn(picture, scale), await preview(picture, scale)];
        const problem = (name: string, { count, most, at }: ReturnType<typeof compare>) =>
          `gap ${gap}, corners ${cornerRadius}: ${count} ${name}, most ${most} at ${at % width},${Math.floor(at / width)}`;
        // Only smoothed edges may differ in color. A crop that is a few percent off would change whole photos.
        const colors = compare(saved, shown, 6);
        expect(colors.count <= saved.length / 4 * 0.015, problem("pixels have another color", colors));
        // A hard edge that ends halfway in a pixel can go to either side.
        const edges = compare(saved, shown, 40);
        expect(edges.count <= (gap === 0 ? 2 * width : 60), problem("pixels are far off", edges));
      }
    };

window.runChecks = async () => {
  const results: CheckResult[] = [];
  for (const [name, check] of Object.entries(checks))
    results.push({ name, problem: await check().then(() => "", (error: unknown) => String(error)) });
  return results;
};
window.save = async (choices) => savePicture(await pictureOf({ cornerRadius: 20 }), choices, 300, () => {}).result;
window.compareSaved = async (base64, choices) => {
  const bitmap = await createImageBitmap(await (await fetch(`data:application/octet-stream;base64,${base64}`)).blob());
  const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d")!;
  context.drawImage(bitmap, 0, 0);
  const saved = context.getImageData(0, 0, bitmap.width, bitmap.height).data;
  const { most } = compare(saved, await drawn(await pictureOf({ cornerRadius: 20 }), choices.scale), 0);
  return most <= (choices.format === "png" ? 0 : 60) ? "" : `off by ${most}`;
};
