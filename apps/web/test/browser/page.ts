import { adjustmentAmounts, cellTint, FLOATS_PER_TINT, gradientPresets, meshPresets, noAdjustments, photoLooks, placePhotos, placeTiles } from "@quilto/engine";
import { copyForGraphicsCard } from "../../src/picture-copy.ts";
import type { Arrangement, Background, Collage, PhotoAdjustments, PhotoCrop, PhotoStyle } from "@quilto/engine";
import { BACKGROUND_PICTURE_SIZE, createRenderer } from "@quilto/renderer";
import { drawPicture } from "../../src/picture-drawing.ts";
import { drawnScale } from "../../src/picture-background.ts";
import { UnreadablePhotos } from "../../src/picture-problem.ts";
import { drawTilesFor, openTilesOnPage } from "../../src/page-tiles.ts";
import type { OpenTiles } from "../../src/picture-tiles.ts";
import { drawShrunk, SHRINKING } from "../../src/picture-shrinking.ts";
import { pictureSize } from "../../src/picture.ts";
import type { PhotoToDraw, Picture, PictureChoices } from "../../src/picture.ts";
import { removeOldPictures } from "../../src/picture-file.ts";
import type { PictureProblem } from "../../src/picture-problem.ts";
import { savePicture, saveToFolder } from "../../src/save-picture.ts";
import { loadTextFonts } from "../../src/text-fonts.ts";
import { captionChecks } from "./captions.ts";
import { mixedTexts, textChecks } from "./text.ts";

const CANVAS = { width: 1200, height: 800 };

export interface CheckResult {
  readonly name: string;
  /** Empty when the check passed. */
  readonly problem: string;
}
declare global {
  interface Window {
    /** Those with `only` in their name. */
    runChecks(only: string): Promise<CheckResult[]>;
    /** Stops the browser's graphics process. From the runner. */
    stopGraphics(): Promise<void>;
    /** Draws a background while the graphics process stops, and returns what it says. */
    drawWithoutGraphics(isStyled: boolean): Promise<string>;
    save(choices: PictureChoices, isStyled?: boolean): Promise<unknown>;
    /** Saves a photo with nothing behind it. */
    saveOnClear(format: "png" | "jpeg"): Promise<unknown>;
    /** The color of the first pixel. */
    cornerOf(base64: string): Promise<string>;
    /** Compares a saved file with the same picture drawn at once. By default a PNG has to be the same. */
    compareSaved(base64: string, choices: PictureChoices, isStyled?: boolean, mostOff?: number): Promise<string>;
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

/** Every original that is decoded and not closed yet. */
const open = new Map<ImageBitmap, number>();
const mostOpen = { photos: 0, pixels: 0 };
let opened = 0;
const { createImageBitmap: create } = window;
window.createImageBitmap = (async (...source: Parameters<typeof create>) => {
  const bitmap = await create(...source);
  if (!(source[0] instanceof Blob)) return bitmap;
  opened++;
  open.set(bitmap, bitmap.width * bitmap.height);
  mostOpen.photos = Math.max(mostOpen.photos, open.size);
  mostOpen.pixels = Math.max(mostOpen.pixels, [...open.values()].reduce((sum, pixels) => sum + pixels, 0));
  return bitmap;
}) as typeof create;
const { transferToImageBitmap } = OffscreenCanvas.prototype;
OffscreenCanvas.prototype.transferToImageBitmap = function () {
  const bitmap = transferToImageBitmap.call(this);
  opened++;
  open.set(bitmap, bitmap.width * bitmap.height);
  return bitmap;
};
const { close } = ImageBitmap.prototype;
ImageBitmap.prototype.close = function () {
  open.delete(this);
  close.call(this);
};

/** Large blocks and a dark border: it moves or gets thinner when a photo is enlarged a little or cut off. */
async function borderedPhoto(name: string, width: number, height: number): Promise<PhotoToDraw> {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#e8dcc0";
  context.fillRect(0, 0, width, height);
  context.fillStyle = "#28405a";
  for (let y = 0; y < height; y += 200) for (let x = 0; x < width; x += 200) context.fillRect(x, y, 100, 100);
  context.lineWidth = 24;
  context.strokeStyle = "#101010";
  context.strokeRect(12, 12, width - 24, height - 24);
  return { file: new File([await canvas.convertToBlob()], name), width, height };
}
const borderedPhotos = Promise.all([[900, 600], [600, 900], [800, 800]].map(([width, height], i) => borderedPhoto(`bordered-${i}.png`, width!, height!)));

const shapes = [[900, 600], [600, 900], [1000, 400], [300, 300], [200, 1100], [1600, 1200], [640, 480]] as const;
const photos = Promise.all(shapes.map(([width, height], i) => photo(`photo-${i}.png`, width, height, i === 3 ? 0.4 : 1)));

async function pictureOf(changes: Partial<Collage> = {}): Promise<Picture> {
  const collage: Collage = {
    canvas: CANVAS, layout: { kind: "justified", rows: "auto" },
    margin: 40, gap: 13.3, cornerRadius: 0, background: [0.9, 0.5, 0.2, 1], ...changes,
  };
  const all = await photos;
  return { collage, photos: all, placements: placePhotos(all.map(({ width, height }, i) => ({ id: `${i}`, width, height })), collage), angles: undefined, crops: [], adjustments: [], texts: [], captions: [], captionFont: "montserrat", captionSides: [], faces: [], backgroundPhoto: undefined };
}

/** Photos moved, resized, turned and stacked by hand. Some hang over the canvas's edge. */
async function freeformPicture(changes: Partial<Collage> = {}): Promise<Picture> {
  const all = await photos;
  const tile = (i: number, x: number, y: number, width: number, height: number, angle: number) => ({ photoId: `${i}`, x, y, width, height, angle, locked: false });
  const arrangement: Arrangement = { ...CANVAS, tiles: [
    tile(5, -300, -150, 620, 470, 0), tile(1, 180, 60, 260, 520, -24.5), tile(0, -120, 120, 480, 180, 12), tile(3, 60, -40, 210, 200, 45),
    tile(6, 560, 300, 330, 240, 170), tile(2, 420, -250, 380, 300, 90), tile(4, -520, 260, 300, 330, -90),
  ] };
  const { photoIds, placements, angles } = placeTiles(arrangement, changes.canvas ?? CANVAS);
  return { ...(await pictureOf(changes)), photos: photoIds.map((id) => all[Number(id)]!), placements, angles };
}

/** Parts the person chose, and photos without one in between. */
const chosenCrops: readonly (PhotoCrop | undefined)[] = [{ zoom: 2.5, x: 0.8, y: 0.3 }, undefined, { zoom: 1, x: 0 }, { zoom: 1.4 }, undefined, { zoom: 4, x: 1, y: 1 }, { zoom: 1.2, y: 0.9 }];

const PHOTO_BACKGROUND: Background = { kind: "photo", photoId: "behind", blur: 0, color: [0, 0, 1, 1], grain: 0 };
const IMAGE_BACKGROUND: Background = { kind: "image", imageId: "behind", fit: "cover", blur: 0, color: [0, 0, 1, 1], grain: 0 };
/** Every kind, plain ones and ones that let something through. */
const backgrounds: Record<string, Background> = {
  "plain color with grain": { kind: "solid", color: [0.3, 0.5, 0.4, 1], grain: 1 },
  "linear gradient": { ...gradientPresets[0]!.background, grain: 0.3 } as Background,
  "linear gradient that fades out": { kind: "linear-gradient", angle: 37, grain: 0, stops: [{ position: 0.1, color: [1, 0, 0, 1] }, { position: 0.8, color: [0, 0.4, 1, 0] }] },
  "radial gradient": { kind: "radial-gradient", x: 0.2, y: 0.9, radius: 0.6, grain: 0, stops: [{ position: 0, color: [1, 1, 0, 0.3] }, { position: 1, color: [0, 0.5, 0.2, 1] }] },
  mesh: meshPresets[0]!.background,
  dots: { kind: "pattern", shape: "dots", spacing: 37, size: 0.6, angle: 20, shapeColor: [1, 1, 1, 1], color: [0.1, 0.2, 0.3, 1], grain: 0 },
  lines: { kind: "pattern", shape: "lines", spacing: 23, size: 0.4, angle: -33, shapeColor: [1, 0.8, 0, 1], color: [0.1, 0.2, 0.3, 0.5], grain: 0 },
  checks: { kind: "pattern", shape: "checks", spacing: 51, size: 1, angle: 10, shapeColor: [0.8, 0.2, 0.2, 1], color: [1, 1, 1, 1], grain: 0 },
  photo: PHOTO_BACKGROUND,
  "blurred photo": { ...PHOTO_BACKGROUND, blur: 0.4 },
  "image that fits inside": { ...IMAGE_BACKGROUND, fit: "contain", color: [0, 0, 1, 0.4] },
  "repeated image": { ...IMAGE_BACKGROUND, fit: "tile", grain: 0.2 },
  "blurred image": { ...IMAGE_BACKGROUND, blur: 0.1 },
  clear: { kind: "transparent" },
};
const hasPicture = (background: Background) => background.kind === "photo" || background.kind === "image";

async function onlyBackground(background: Background): Promise<Picture> {
  const { collage } = await pictureOf({ background });
  return { collage, photos: [], placements: new Float32Array(), angles: undefined, crops: [], adjustments: [], texts: [], captions: [], captionFont: "montserrat", captionSides: [], faces: [], backgroundPhoto: hasPicture(background) ? (await photos)[5] : undefined };
}

/** Most checks have photos that are not turned, on a color. */
type SimplePicture = Omit<Picture, "angles" | "adjustments" | "backgroundPhoto" | "crops" | "texts" | "captions" | "captionFont" | "captionSides" | "faces"> & Partial<Pick<Picture, "angles" | "adjustments" | "backgroundPhoto" | "crops" | "texts" | "captions" | "captionFont" | "captionSides" | "faces">>;

async function drawn(picture: SimplePicture, scale: number, bandPixels?: number, openTiles?: OpenTiles, adjustingWorkers?: number): Promise<Uint8ClampedArray> {
  const size = pictureSize(picture.collage, scale);
  const pixels = new Uint8ClampedArray(size.width * size.height * 4);
  let at = 0;
  let progress = 0;
  await drawPicture({ angles: undefined, crops: [], adjustments: [], texts: [], captions: [], captionFont: "montserrat", captionSides: [], faces: [], backgroundPhoto: undefined, ...picture }, size, (rgba) => {
    pixels.set(rgba, at);
    at += rgba.length;
  }, (part) => {
    if (part < progress || part > 1) throw new Error(`progress went from ${progress} to ${part}`);
    progress = part;
  }, bandPixels, openTiles, adjustingWorkers);
  if (at !== pixels.length || progress !== 1) throw new Error(`${at} of ${pixels.length} bytes drawn, progress ${progress}`);
  return pixels;
}

/** What the app shows, with one screen pixel for each pixel of the file. */
async function preview({ collage, photos: all, placements, angles, crops, adjustments, backgroundPhoto, tints }: SimplePicture, scale: number): Promise<Uint8ClampedArray> {
  const { width, height } = pictureSize(collage, scale);
  const element = document.createElement("canvas");
  const renderer = createRenderer(element, { onRestored() {} });
  renderer.resize(width, height, 1);
  const originals = await Promise.all(all.map(({ file }) => create(file)));
  for (const [i, original] of originals.entries()) {
    const shrink = 128 / Math.max(original.width, original.height);
    const small = await createImageBitmap(original, { resizeWidth: Math.round(original.width * shrink), resizeHeight: Math.round(original.height * shrink), resizeQuality: SHRINKING });
    renderer.setThumbnail(`${i}`, small, original);
  }
  renderer.setCollage(collage, all.map((_, i) => `${i}`), placements, angles, crops, undefined, adjustments, tints);
  const { background } = collage;
  if (backgroundPhoto && "kind" in background && (background.kind === "photo" || background.kind === "image")) {
    const bitmap = await create(backgroundPhoto.file);
    expect(Math.max(bitmap.width, bitmap.height) <= BACKGROUND_PICTURE_SIZE, "the app would shrink this first");
    const isTaken = renderer.setBackgroundPicture({ request: renderer.requestBackgroundPicture(), kind: background.kind, id: "behind", bitmap, width: bitmap.width, height: bitmap.height });
    expect(isTaken, "the preview has no background picture");
  }
  renderer.setView({ scale: drawnScale(collage, { width, height }), offsetX: 0, offsetY: 0 });
  for (const copy of renderer.updateSharperCopies()) {
    const bitmap = await copyForGraphicsCard(originals[Number(copy.photoId)]!, copy, copy.copyWidth, copy.copyHeight);
    renderer.setSharperCopy(copy, bitmap);
    bitmap.close();
  }
  renderer.draw();
  for (const original of originals) original.close();
  const context = new OffscreenCanvas(width, height).getContext("2d")!;
  context.drawImage(element, 0, 0);
  renderer.dispose();
  return context.getImageData(0, 0, width, height).data;
}

/** Colors as strong as they look: a nearly clear pixel can have any color. */
function premultiplied(pixels: Uint8ClampedArray): Uint8ClampedArray {
  return pixels.map((value, i) => (i % 4 === 3 ? value : (value * pixels[i | 3]!) / 255));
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
  ...textChecks,
  ...captionChecks,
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
  "draws photos that touch without a line between them, wherever they touch": async () => {
    // One photo on each side of an edge, which is just before another 128th of a pixel in every row. The second photo
    // starts where the first ends, but stored as a slightly larger number. In half of the rows they are turned.
    const [opaque] = await borderedPhotos;
    const collage: Collage = { canvas: { width: 40, height: 1024 }, layout: { kind: "grid", columns: 2 }, margin: 0, gap: 0, cornerRadius: 0, background: [0, 1, 0, 0] };
    const rows = Array.from({ length: 256 }, (_, row) => ({ top: row * 4, edge: 20 + (row % 128) / 128 - 0.0001, turned: row >= 128 }));
    const place = (x: number, y: number, width: number, height: number, turned: boolean) =>
      turned ? [x + width / 2 - height / 2, y + height / 2 - width / 2, height, width] : [x, y, width, height];
    const sideways = rows.flatMap(({ top, edge, turned }) => [...place(0, top, edge, 4, turned), ...place(edge + 0.0002, top, 40 - edge, 4, turned)]);
    const angles = Float32Array.from(rows.flatMap(({ turned }) => (turned ? [90, -90] : [0, 180])));
    for (const isUpright of [false, true]) {
      // The same turned by a quarter: the edges are above each other.
      const placements = Float32Array.from(isUpright ? sideways.flatMap((_, i) => (i % 4 === 0 ? [sideways[i + 1]!, sideways[i]!, sideways[i + 3]!, sideways[i + 2]!] : [])) : sideways);
      const canvas = isUpright ? { width: 1024, height: 40 } : collage.canvas;
      const pixels = await drawn({ collage: { ...collage, canvas }, photos: rows.flatMap(() => [opaque!, opaque!]), placements, angles }, 1);
      const clear = pixels.findIndex((value, i) => i % 4 === 3 && value < 255);
      expect(clear < 0, `pixel ${((clear - 3) / 4) % canvas.width},${Math.floor(clear / 4 / canvas.width)} is see-through`);
    }
  },
  "holds few photos decoded, and closes them all": async () => {
    for (const [width, height, count, mostPhotos] of [[4000, 3000, 12, 4], [6000, 5000, 3, 1]] as const) {
      const canvas = new OffscreenCanvas(width, height);
      canvas.getContext("2d")!.fillRect(0, 0, width, height);
      const large = { file: new File([await canvas.convertToBlob({ type: "image/jpeg" })], "large.jpg"), width, height };
      const collage: Collage = { canvas: CANVAS, layout: { kind: "grid", columns: 4 }, margin: 0, gap: 10, cornerRadius: 0, background: [1, 1, 1, 1] };
      const placements = placePhotos(Array.from({ length: count }, (_, i) => ({ id: `${i}`, width, height })), collage);
      expect(open.size === 0, `${open.size} photos are still open from earlier checks`);
      mostOpen.photos = mostOpen.pixels = 0;
      await drawn({ collage, photos: Array.from({ length: count }, (_, i) => ({ ...large, file: new File([large.file], `large-${i}.jpg`) })), placements }, 0.5);
      expect(open.size === 0, `${open.size} photos were not closed`);
      expect(mostOpen.photos <= mostPhotos && mostOpen.pixels <= 50_000_000, `${mostOpen.photos} photos and ${mostOpen.pixels} pixels were open at once`);
    }
  },
  "saves the tiles of a photomosaic in the colors that the screen shows, and decodes each photo once in a band": async () => {
    const all = await photos;
    const [columns, rows] = [12, 8];
    const tiles = Array.from({ length: columns * rows }, (_, i) => i);
    const [width, height] = [CANVAS.width / columns, CANVAS.height / rows];
    const tints = Float32Array.from(tiles.flatMap((i) => {
      const { multiply, screen } = cellTint([0.5, 0.4, 0.45], [((i * 7) % 11) / 10, ((i * 5) % 9) / 8, (i % 6) / 5], 0.6);
      return [...multiply, ...screen];
    }));
    expect(tints.length === tiles.length * FLOATS_PER_TINT, "a tile has another number of floats");
    for (const [gap, cornerRadius] of [[0, 0], [6, 0], [6, 14]] as const) {
      const placements = Float32Array.from(tiles.flatMap((i) => [(i % columns) * width + gap / 2, Math.floor(i / columns) * height + gap / 2, width - gap, height - gap]));
      const { collage } = await pictureOf({ gap, cornerRadius });
      const picture = { collage, photos: tiles.map((i) => all[(i * 3) % all.length]!), placements, tints };
      for (const adjustments of [[], tiles.map((i) => (i % 5 === 0 ? { ...noAdjustments, warmth: 60, contrast: 30 } : undefined))]) {
        opened = 0;
        const before = open.size;
        const saved = await drawn({ ...picture, adjustments }, 1);
        expect(opened === all.length, `${opened} originals were decoded for ${all.length} photos`);
        expect(open.size === before, `${open.size - before} photos were not closed`);
        const { count, most, at } = compare(premultiplied(saved), premultiplied(await preview({ ...picture, adjustments }, 1)), 8);
        expect(open.size === before, `${open.size - before} pictures of the preview were not closed`);
        // Each photo is shrunk to a tenth here, where the two smooth fine lines differently.
        expect(count <= (saved.length / 4) * 0.03, `gap ${gap}, corners ${cornerRadius}: ${count} pixels are off, most ${most} at ${at % CANVAS.width},${Math.floor(at / CANVAS.width)}`);
        const { count: untinted } = compare(premultiplied(saved), premultiplied(await drawn({ ...picture, adjustments, tints: undefined }, 1)), 8);
        expect(untinted > (saved.length / 4) * 0.5, "the tints hardly change anything");
      }
    }
  },
  "closes the picture behind the collage, also when it is shrunk": async () => {
    for (const [width, height] of [[900, 600], [5000, 4000]] as const) {
      const canvas = new OffscreenCanvas(width, height);
      canvas.getContext("2d")!.fillRect(0, 0, width, height);
      const backgroundPhoto = { file: new File([await canvas.convertToBlob({ type: "image/jpeg" })], "behind.jpg"), width, height };
      expect(open.size === 0, `${open.size} pictures are still open from earlier checks`);
      await drawn({ ...(await onlyBackground(PHOTO_BACKGROUND)), backgroundPhoto }, 0.5);
      expect(open.size === 0, `${open.size} pictures were not closed`);
    }
  },
  "removes pictures of earlier visits once they were downloaded, but none of an open tab": async () => {
    const folder = (await navigator.storage.getDirectory()) as FileSystemDirectoryHandle & { keys(): AsyncIterable<string> };
    const names = async () => {
      const found: string[] = [];
      for await (const name of folder.keys()) found.push(name);
      return found.sort().join();
    };
    // The last two are what older versions left.
    const all = ["picture_closed_0", "picture_open_0", "picture-1", "unfinished-5-0.5"];
    for (const name of all) await folder.getFileHandle(name, { create: true });
    let closeTab = () => {};
    await new Promise<void>((resolve) => void navigator.locks.request("quilto-pictures-open", () => {
      resolve();
      return new Promise<void>((close) => (closeTab = close));
    }));
    const { now } = Date;
    try {
      await removeOldPictures();
      expect((await names()) === all.toSorted().join(), `new pictures are gone, ${await names()} are left`);
      Date.now = () => now() + 61_000;
      await removeOldPictures();
      expect((await names()) === "picture_open_0", `${await names()} are left while a tab is open`);
      closeTab();
      await new Promise((resolve) => setTimeout(resolve, 50));
      await removeOldPictures();
      expect((await names()) === "", `${await names()} are left`);
    } finally {
      Date.now = now;
    }
  },
  "leaves nothing behind after Cancel just before the end": async () => {
    const folder = (await navigator.storage.getDirectory()) as FileSystemDirectoryHandle & { keys(): AsyncIterable<string> };
    const names = async () => {
      const found: string[] = [];
      for await (const name of folder.keys()) found.push(name);
      return found.sort().join();
    };
    const before = await names();
    const picture = await pictureOf();
    for (let i = 0; i < 5; i++) {
      await new Promise<void>((resolve) => {
        const saving = savePicture(picture, { format: "jpeg", scale: 0.5 }, 300, "test", (part) => {
          if (part < 1) return;
          saving.cancel();
          resolve();
        });
      });
    }
    for (let i = 0; i < 40 && (await names()) !== before; i++) await new Promise((resolve) => setTimeout(resolve, 100));
    expect((await names()) === before, `${await names()} are there, and ${before} before`);
  },
  "leaves nothing behind after Cancel at any moment, also when the browser is slow to let go": async () => {
    const folder = (await navigator.storage.getDirectory()) as FileSystemDirectoryHandle & { keys(): AsyncIterable<string> };
    const before: string[] = [];
    for await (const name of folder.keys()) before.push(name);
    const unfinished = async () => {
      let count = 0;
      for await (const name of folder.keys()) if (!before.includes(name)) count++;
      return count;
    };
    const picture = await pictureOf({ cornerRadius: 20 });
    const { removeEntry } = FileSystemDirectoryHandle.prototype;
    let refusals = 0;
    FileSystemDirectoryHandle.prototype.removeEntry = async function (name) {
      if (refusals-- > 0) throw new DOMException("In use", "NoModificationAllowedError");
      return removeEntry.call(this, name);
    };
    try {
      for (const wait of [0, 30, 60, 100, 200, 400]) {
        refusals = 6;
        const saving = savePicture({ ...picture, photos: Array(200).fill(picture.photos[5]!), placements: Float32Array.from({ length: 800 }, (_, i) => [0, 0, 1200, 800][i % 4]!) }, { format: "png", scale: 1 }, 300, "test", () => {});
        await new Promise((resolve) => setTimeout(resolve, wait));
        saving.cancel();
      }
      await new Promise((resolve) => setTimeout(resolve, 3000));
      for (let i = 0; i < 40 && (await unfinished()) > 0; i++) await new Promise((resolve) => setTimeout(resolve, 100));
      expect((await unfinished()) === 0, `${await unfinished()} files are left`);
    } finally {
      FileSystemDirectoryHandle.prototype.removeEntry = removeEntry;
    }
  },
  "removes only the canceled picture, not one that another tab just saved": async () => {
    const folder = (await navigator.storage.getDirectory()) as FileSystemDirectoryHandle & { keys(): AsyncIterable<string> };
    const names = async () => {
      const found: string[] = [];
      for await (const name of folder.keys()) found.push(name);
      return found.sort();
    };
    for (const name of await names()) await folder.removeEntry(name);
    const long = await pictureOf({ cornerRadius: 20 });
    const canceled = savePicture({ ...long, photos: Array(200).fill(long.photos[5]!), placements: Float32Array.from({ length: 800 }, (_, i) => [0, 0, 1200, 800][i % 4]!) }, { format: "png", scale: 1 }, 300, "test", () => {});
    while ((await names()).length === 0) await new Promise((resolve) => setTimeout(resolve, 20));
    const [first] = await names();
    expect((await savePicture(long, { format: "jpeg", scale: 0.5 }, 300, "test", () => {}).result).kind === "finished", "the other picture was not saved");
    expect((await names()).length === 2, `there are ${await names()} before Cancel`);
    canceled.cancel();
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const left = await names();
    expect(left.length === 1 && left[0] !== first, `${left} are left, and ${first} was canceled`);
  },
  "is the same whatever the height of the bands": async () => {
    for (const [changes, angles] of [[{ cornerRadius: 30 }, []], [{ gap: 0 }, []], [{ cornerRadius: 30 }, [0, 20, 0, -35, 0, 90, 0]]] as const) {
      const picture = { ...(await pictureOf(changes)), angles: Float32Array.from(angles), crops: chosenCrops };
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
for (const layout of [{ kind: "grid", columns: 3 }, { kind: "justified", rows: 2 }, { kind: "masonry", columns: 3 }, { kind: "mosaic", seed: 3 }, { kind: "honeycomb" }, { kind: "circles" }] as const)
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

for (const [name, background] of Object.entries(backgrounds))
  checks[`has the background of the preview: ${name}`] = async () => {
    const picture = await onlyBackground(background);
    // At 2 the picture is wider than what the graphics card draws at once.
    for (const [scale, rows] of [[0.5, 400], [1, 101], [2, 700]] as const) {
      const saved = await drawn(picture, scale, CANVAS.width * scale * rows);
      const { most, at } = compare(premultiplied(saved), premultiplied(await preview(picture, scale)), 0);
      const width = CANVAS.width * scale;
      const colorAt = (pixels: Uint8ClampedArray) => [...pixels.slice(at * 4, at * 4 + 4)];
      expect(most <= 3, `at ${scale} in bands of ${rows} rows: off by ${most} at ${at % width},${Math.floor(at / width)}, saved ${colorAt(saved)}`);
      if (background.kind === "transparent") expect(saved.every((value) => value === 0), "something was drawn");
    }
  };

/** As for a worker without WebGL2. */
async function drawnWithPageTiles(picture: SimplePicture, scale: number): Promise<Uint8ClampedArray> {
  const { port1, port2 } = new MessageChannel();
  const stop = drawTilesFor(port2);
  try {
    return await drawn(picture, scale, undefined, (request) => openTilesOnPage(port1, request));
  } finally {
    stop();
  }
}

checks["is the same when the page draws for a worker without WebGL2"] = async () => {
  await loadTextFonts(mixedTexts);
  const pictures = [["shadows, frames and texts", { ...(await styledPicture()), texts: mixedTexts }] as const, ...await Promise.all(Object.entries(backgrounds).map(async ([name, background]) => [name, await onlyBackground(background)] as const))];
  const { collage, ...turned } = await freeformPicture({ background: backgrounds.mesh!, photoStyle: styles["a sharp shadow and a border"]! });
  for (const { name, adjustments } of photoLooks) pictures.push([name, { ...turned, collage: { ...collage, adjustments }, adjustments: ownAdjustments }]);
  for (const [name, picture] of pictures) {
    const { most } = compare(await drawnWithPageTiles(picture, 1), await drawn(picture, 1), 0);
    expect(most <= 1, `${name} is off by ${most}`); // See-through shadows can be rounded differently.
  }
};
checks["covers the last pixels of sides that were rounded"] = async () => {
  const picture = await onlyBackground(backgrounds.mesh!);
  for (const canvas of [{ width: 4961, height: 3508 }, { width: 1001, height: 333 }]) {
    const pixels = await drawn({ ...picture, collage: { ...picture.collage, canvas } }, 0.5);
    const clear = pixels.findIndex((value, i) => i % 4 === 3 && value < 255);
    expect(clear < 0, `${canvas.width} x ${canvas.height}: pixel ${(clear - 3) / 4} is see-through`);
  }
};
checks["draws a photo background from the whole original"] = async () => {
  // Lines of one pixel. The copy for the screen is half as large, which would make them grey.
  const canvas = new OffscreenCanvas(4096, 2730);
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#fff";
  context.fillRect(0, 0, 4096, 2730);
  context.fillStyle = "#000";
  for (let x = 0; x < 4096; x += 2) context.fillRect(x, 0, 1, 2730);
  const lines = { file: new File([await canvas.convertToBlob()], "lines.png"), width: 4096, height: 2730 };
  const picture = { ...(await onlyBackground(PHOTO_BACKGROUND)), backgroundPhoto: lines };
  const pixels = await drawn({ ...picture, collage: { ...picture.collage, canvas: { width: 4096, height: 2730 } } }, 1);
  const row = [...pixels.slice(1000 * 4096 * 4, 1000 * 4096 * 4 + 32)].filter((_, i) => i % 4 === 0);
  expect(row.every((value, x) => Math.abs(value - (x % 2) * 255) < 3), `the lines are ${row}`);
};
checks["names a background photo that can't be read, and shows the color without one"] = async () => {
  const picture = await onlyBackground(PHOTO_BACKGROUND);
  const broken = { file: new File(["not a photo"], "behind.jpg"), width: 10, height: 10 };
  const error = await drawn({ ...picture, backgroundPhoto: broken }, 1).catch((reason: unknown) => reason);
  expect(error instanceof UnreadablePhotos && `${error.names}` === "behind.jpg", `it ended with ${error}`);
  const pixels = await drawn({ ...picture, backgroundPhoto: undefined }, 1);
  expect(`${pixels.slice(0, 4)}` === "0,0,255,255", `without a file it is ${pixels.slice(0, 4)}`);
};
for (const [name, changes] of Object.entries({
  "on a plain color": {}, "with round corners": { cornerRadius: 40 }, "without spacing": { gap: 0 }, "on a clear background": { background: { kind: "transparent" } },
  "in hexagons": { outline: "hexagon" }, "in hexagons without spacing": { outline: "hexagon", gap: 0 }, "in circles": { outline: "circle" },
  "with photos that were cropped": { cornerRadius: 40 }, "in hexagons that were cropped": { outline: "hexagon" },
} satisfies Record<string, Partial<Collage>>))
  checks[`looks like the preview: Freeform ${name}`] = async () => {
    const picture = { ...(await freeformPicture(changes)), crops: name.includes("cropped") ? chosenCrops : [] };
    for (const scale of [0.5, 1]) {
      const [saved, shown] = [await drawn(picture, scale), await preview(picture, scale)];
      const { width } = pictureSize(picture.collage, scale);
      // As for the other layouts, but Chromium draws round corners of turned photos up to about a third of a pixel smaller.
      for (const [tolerance, allowed] of [[6, (saved.length / 4) * 0.015], [40, picture.collage.gap === 0 ? 2 * width : 150]] as const) {
        const { count, most, at } = compare(premultiplied(saved), premultiplied(shown), tolerance);
        expect(count <= allowed, `at ${scale}: ${count} pixels are off by over ${tolerance}, most ${most} at ${at % width},${Math.floor(at / width)}`);
      }
    }
  };

const SHADOW = { strength: 0.5, softness: 40, distance: 14 };
const styles: Record<string, PhotoStyle> = {
  "a shadow": { shadow: SHADOW },
  "a sharp shadow and a border": { shadow: { ...SHADOW, softness: 0 }, frame: { kind: "border", width: 9, color: [0.9, 0.1, 0.4, 0.7] } },
  "a print": { frame: { kind: "print", width: 12 } },
  "a shadow and paper": { shadow: SHADOW, frame: { kind: "paper", width: 11.3 } },
};
/** Some photos have their own colors, and one keeps its original ones. */
const ownAdjustments: readonly (PhotoAdjustments | undefined)[] = [undefined, { ...noAdjustments, saturation: -100 }, undefined, { ...noAdjustments, warmth: -80, brightness: 30 }, noAdjustments];
/** How far each saved pixel is outside the colors that the preview has in and around it. */
function compareAround(saved: Uint8ClampedArray, shown: Uint8ClampedArray, width: number, tolerance: number): { count: number; most: number; at: number } {
  const result = { count: 0, most: 0, at: -1 };
  for (let i = 0; i < saved.length; i += 4) {
    let off = 0;
    for (let channel = i; channel < i + 4; channel++) {
      let least = 255, largest = 0;
      for (const row of [-width * 4, 0, width * 4]) for (const column of [-4, 0, 4]) {
        const value = shown[channel + row + column];
        if (value !== undefined) [least, largest] = [Math.min(least, value), Math.max(largest, value)];
      }
      off = Math.max(off, least - saved[channel]!, saved[channel]! - largest);
    }
    if (off > tolerance) result.count++;
    if (off > result.most) [result.most, result.at] = [off, i / 4];
  }
  return result;
}
for (const [name, photoStyle] of Object.entries(styles))
  for (const layout of ["Grid", "Honeycomb", "Circles", "Freeform"])
    checks[`looks like the preview: ${layout} with ${name}`] = async () => {
      for (const [cornerRadius, gap, scale, rows] of [[0, 13.3, 1, 301], [40, 0, 0.5, 400], [40, 13.3, 2, 700]] as const) {
        const changes: Partial<Collage> = { photoStyle, cornerRadius, gap };
        const uncropped = layout === "Freeform" ? await freeformPicture(changes)
          : await pictureOf({ ...changes, layout: layout === "Grid" ? { kind: "grid", columns: 3 } : { kind: layout === "Circles" ? "circles" : "honeycomb" } });
        const picture = { ...uncropped, crops: scale === 1 ? [] : chosenCrops };
        const { width } = pictureSize(picture.collage, scale);
        const [saved, shown] = [premultiplied(await drawn(picture, scale, width * rows)), premultiplied(await preview(picture, scale))];
        const where = ({ count, most, at }: ReturnType<typeof compare>) =>
          `corners ${cornerRadius}, gap ${gap}, at ${scale}: ${count} pixels are off, most ${most} at ${at % width},${Math.floor(at / width)}`;
        const colors = compare(saved, shown, 6);
        expect(colors.count <= (saved.length / 4) * 0.015, where(colors));
        // Chromium smooths edges a little differently, but nothing may be brighter or darker than what is around it. Under
        // the smoothed edge of a see-through photo in a border, that border is a little stronger than on screen.
        const around = compareAround(saved, shown, width, 6);
        expect(around.count <= 0.3 * width && around.most <= 40, where(around));
      }
    };

for (const layout of ["Grid", "Freeform"])
  checks[`looks like the preview: ${layout} with adjusted colors`] = async () => {
    for (const [adjustments, photoStyle, cornerRadius, gap, scale, rows] of [
      [photoLooks[3]!.adjustments, undefined, 0, 13.3, 1, 301],
      [{ brightness: 60, contrast: -70, saturation: 50, warmth: 90, fade: 40 }, styles["a shadow and paper"], 30, 13.3, 0.5, 400],
      [{ brightness: -40, contrast: 90, saturation: 100, warmth: -50, fade: 0 }, styles["a sharp shadow and a border"], 0, 0, 2, 700],
      [undefined, undefined, 20, 13.3, 1, 500],
    ] as const) {
      const changes: Partial<Collage> = { cornerRadius, gap, ...(adjustments ? { adjustments } : {}), ...(photoStyle ? { photoStyle } : {}) };
      const picture = { ...(layout === "Grid" ? await pictureOf({ ...changes, layout: { kind: "grid", columns: 3 } }) : await freeformPicture(changes)), adjustments: ownAdjustments, crops: scale === 1 ? [] : chosenCrops };
      const { width } = pictureSize(picture.collage, scale);
      const [saved, shown] = [premultiplied(await drawn(picture, scale, width * rows)), premultiplied(await preview(picture, scale))];
      const where = ({ count, most, at }: ReturnType<typeof compare>) => `at ${scale}, corners ${cornerRadius}: ${count} pixels are off, most ${most} at ${at % width},${Math.floor(at / width)}`;
      const colors = compare(saved, shown, 8);
      // At half size, a right picture in a grid has 0.78%.
      expect(colors.count <= (saved.length / 4) * (layout === "Grid" && scale === 0.5 ? 0.015 : 0.008), where(colors));
      const around = compareAround(saved, shown, width, 8);
      // Enlarged twice, strong colors make the small differences at edges larger: about three times as many pixels as without them.
      expect(around.count <= (scale === 2 ? 0.8 : 0.3) * width && around.most <= 60, where(around));
    }
  };
checks["adjusted colors are the same whatever the height of the bands"] = async () => {
  const picture = await pictureOf({ gap: 0, adjustments: photoLooks[1]!.adjustments });
  const whole = await drawn(picture, 1);
  for (const rows of [64, 101, 400]) {
    // Rounded by place, so a wrong place shows as many pixels that are one step off.
    const { count, most } = compare(await drawn(picture, 1, 1200 * rows), whole, 0);
    expect(count <= (whole.length / 4) * 0.01 && most <= 2, `bands of ${rows} rows: ${count} of ${whole.length / 4} pixels differ, most ${most}`);
  }
};
checks["adjusted colors are the same from several workers, also when those fail"] = async () => {
  const picture = { ...(await freeformPicture({ cornerRadius: 20, adjustments: photoLooks[3]!.adjustments })), adjustments: ownAdjustments };
  const alone = await drawn(picture, 1, undefined, undefined, 0);
  const { Worker } = window;
  const script = (text: string) => URL.createObjectURL(new Blob([text], { type: "text/javascript" }));
  for (const [name, broken] of [["working", undefined], ["not starting", script("throw 1")], ["failing at the first rows", script("onmessage = () => { throw 1; }")]] as const) {
    let started = 0;
    window.Worker = class extends Worker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(broken ?? url, broken ? undefined : options);
        started++;
      }
    };
    try {
      const { count } = compare(await drawn(picture, 1, undefined, undefined, 3), alone, 0);
      expect(count === 0 && started === 3, `${name}: ${count} pixels differ, ${started} workers`);
    } finally {
      window.Worker = Worker;
    }
  }
};
checks["adjustments that change nothing give the same pixels as none"] = async () => {
  for (const make of [pictureOf, freeformPicture]) {
    const plain = await drawn(await make({ cornerRadius: 20 }), 1);
    const picture = await make({ cornerRadius: 20, adjustments: noAdjustments });
    expect(adjustmentAmounts(noAdjustments) === undefined && compare(plain, await drawn({ ...picture, adjustments: picture.photos.map(() => noAdjustments) }, 1), 0).count === 0, "the pixels differ");
  }
};

for (const [name, background] of Object.entries(backgrounds))
  checks[`has shadows and frames on the background of the preview: ${name}`] = async () => {
    const { shadow, frame } = { shadow: SHADOW, frame: styles["a print"]!.frame! };
    const picture = { ...(await freeformPicture({ background, photoStyle: { shadow, frame }, cornerRadius: 20 })), backgroundPhoto: hasPicture(background) ? (await photos)[5] : undefined };
    const [saved, shown] = [premultiplied(await drawn(picture, 1, 1200 * 333)), premultiplied(await preview(picture, 1))];
    const { count, most, at } = compareAround(saved, shown, 1200, 4);
    expect(count <= 100 && most <= 40, `${count} pixels are off, most ${most} at ${at % 1200},${Math.floor(at / 1200)}`);
  };
checks["shadows and frames are the same whatever the height of the bands"] = async () => {
  const picture = await freeformPicture({ photoStyle: styles["a shadow and paper"]!, cornerRadius: 30 });
  const whole = await drawn(picture, 1);
  for (const rows of [64, 101, 400]) {
    const { count, most, at } = compare(await drawn(picture, 1, 1200 * rows), whole, 1);
    expect(count <= 2000 && most <= 24, `bands of ${rows} rows: ${count} pixels differ, most ${most} at ${at % 1200},${Math.floor(at / 1200)}`);
  }
};
checks["shadows and frames stay with their photos when the sides of the file are rounded"] = async () => {
  // 500.5 x 166.5 becomes 501 x 167, so the sides have different scales. The last row is left out: the file fills it, and the screen fades it.
  for (const [name, photoStyle] of Object.entries(styles)) {
    const picture = { ...(await freeformPicture({ canvas: { width: 1001, height: 333 }, photoStyle, cornerRadius: 10 })), crops: chosenCrops };
    const [saved, shown] = [await drawn(picture, 0.5), await preview(picture, 0.5)].map((pixels) => premultiplied(pixels).subarray(0, 166 * 501 * 4)) as [Uint8ClampedArray, Uint8ClampedArray];
    const { count, most, at } = compare(saved, shown, 30);
    expect(count <= 60, `${name}: ${count} pixels are off by over 30, most ${most} at ${at % 501},${Math.floor(at / 501)}`);
  }
};
checks["a shadow goes on in a band that its photo doesn't reach"] = async () => {
  // Rows 128 to 192 hold the lower photo and only the shadow of the upper one.
  const [opaque] = await photos;
  const collage: Collage = { canvas: { width: 200, height: 256 }, layout: { kind: "grid", columns: 1 }, margin: 0, gap: 1, cornerRadius: 0, background: [1, 1, 1, 1], photoStyle: { shadow: { strength: 0.8, softness: 40, distance: 8 } } };
  const picture = { collage, photos: [opaque!, opaque!], placements: Float32Array.of(10, 10, 180, 230, 40, 20, 120, 106) };
  const [banded, whole] = [await drawn(picture, 1, 200 * 64), await drawn(picture, 1)];
  const { count, most } = compare(banded, whole, 1);
  expect(count === 0, `${count} pixels differ, most ${most}`);
  const greenAt = (y: number) => whole[(y * 200 + 100) * 4 + 1]!;
  expect(greenAt(130) < greenAt(165) * 0.6, `no shadow at row 130: ${greenAt(130)}, below it ${greenAt(165)}`);
};
checks["shadows and frames that don't show change nothing"] = async () => {
  for (const make of [pictureOf, freeformPicture]) {
    const plain = await drawn(await make({ cornerRadius: 20 }), 1);
    const hidden = await drawn(await make({ cornerRadius: 20, photoStyle: { shadow: { ...SHADOW, strength: 0 }, frame: { kind: "print", width: 0 } } }), 1);
    expect(compare(plain, hidden, 0).count === 0, "the pixels differ");
  }
};
checks["photos in a frame that can't be read are named"] = async () => {
  const picture = await freeformPicture({ photoStyle: styles["a shadow and paper"]! });
  const broken = { ...picture, photos: picture.photos.map((photo, i) => (i === 3 ? { ...photo, file: new File(["not a photo"], "broken.png") } : photo)) };
  const error = await drawn(broken, 1).catch((reason: unknown) => reason);
  expect(error instanceof UnreadablePhotos && `${error.names}` === "broken.png", `it ended with ${error}`);
};

for (const [count, scale, cornerRadius] of [[6, 1, 0], [60, 0.5, 0], [60, 1, 6], [400, 1, 0]] as const)
  checks[`shows the borders of ${count} photos as wide as the preview, at ${scale} with corners ${cornerRadius}`] = async () => {
    const bordered = await borderedPhotos;
    const all = Array.from({ length: count }, (_, i) => bordered[i % bordered.length]!);
    const collage: Collage = { canvas: CANVAS, layout: { kind: "justified", rows: "auto" }, margin: 20, gap: 3, cornerRadius, background: [1, 1, 1, 1] };
    const picture = { collage, photos: all, placements: placePhotos(all.map(({ width, height }, i) => ({ id: `${i}`, width, height })), collage) };
    const saved = await drawn(picture, scale);
    const { count: off, most } = compare(saved, await preview(picture, scale), 40);
    expect(off <= (saved.length / 4) * 0.015, `${off} pixels are off, most ${most}`);
  };

checks["shrinks thin lines to an even grey"] = async () => {
  const problems: string[] = [];
  // Black and white lines, about 16 times smaller. A quick way of shrinking skips some and leaves stripes.
  // Lines of 3 pixels never fit the pixels of a copy, so some of them is left in every browser.
  for (const [size, cornerRadius, side, line, most] of [[200, 0, 3200, 4, 24], [203.4, 20, 3200, 4, 24], [203, 0, 3200, 4, 24], [203.4, 20, 3201, 1, 24], [203, 0, 3001, 1, 24], [203.4, 20, 3200, 3, 70]] as const) {
    const canvas = new OffscreenCanvas(side, side);
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#fff";
    context.fillRect(0, 0, side, side);
    context.fillStyle = "#000";
    for (let x = 0; x < side; x += line * 2) context.fillRect(x, 0, line, side);
    const lines = { file: new File([await canvas.convertToBlob()], "lines.png"), width: side, height: side };
    const collage: Collage = { canvas: { width: 240, height: 240 }, layout: { kind: "grid", columns: 1 }, margin: 0, gap: 1, cornerRadius, background: [1, 1, 1, 1] };
    const pixels = await drawn({ collage, photos: [lines], placements: Float32Array.of(20, 20, size, size) }, 1);
    const row = [...pixels.slice((120 * 240 + 24) * 4, (120 * 240 + 200) * 4)].filter((_, i) => i % 4 === 0);
    problems.push(Math.max(...row) - Math.min(...row) < most ? "" : `lines of ${line} in ${side}, at ${size}: the greys go from ${Math.min(...row)} to ${Math.max(...row)}`);
  }
  expect(problems.join("") === "", problems.filter(Boolean).join("; "));
};

checks["shrinks a large photo to the same place"] = async () => {
  // 7 times smaller, with odd sides, cropped and turned: a white square whose edges must end up where the crop puts them.
  const canvas = new OffscreenCanvas(2101, 1403);
  const context = canvas.getContext("2d")!;
  context.fillRect(0, 0, 2101, 1403);
  context.fillStyle = "#fff";
  context.fillRect(1050, 701, 1051, 702);
  const file = { file: new File([await canvas.convertToBlob()], "square.png"), width: 2101, height: 1403 };
  const collage: Collage = { canvas: { width: 320, height: 220 }, layout: { kind: "grid", columns: 1 }, margin: 0, gap: 1, cornerRadius: 0, background: [1, 0, 0, 1] };
  const pixels = await drawn({ collage, photos: [file], placements: Float32Array.of(10, 10, 2101 / 7, 1403 / 7) }, 1);
  const at = (x: number, y: number) => pixels[(y * 320 + x) * 4 + 1]!;
  // Its edges are at 160 and 110.1.
  const seen = [at(157, 200), at(162, 200), at(300, 107), at(300, 112), at(308, 208)];
  expect(seen.every((value, i) => Math.abs(value - [0, 255, 0, 255, 255][i]!) < 12), `it has ${seen}`);
};

checks["shrinks a photo at most twice for the many tiles of a photomosaic"] = async () => {
  const photo = new OffscreenCanvas(1601, 1200);
  photo.getContext("2d")!.fillRect(0, 0, 1601, 1200);
  const bitmap = await createImageBitmap(photo);
  const target = new OffscreenCanvas(60, 60).getContext("2d")!;
  const { drawImage } = OffscreenCanvasRenderingContext2D.prototype;
  let [count, isShrinking] = [0, true];
  OffscreenCanvasRenderingContext2D.prototype.drawImage = function (...parameters: unknown[]) {
    if (isShrinking && parameters[0] === bitmap && parameters.length === 5) count++;
    (drawImage as (...parameters: unknown[]) => void).apply(this, parameters);
  };
  try {
    for (let i = 0; i < 20; i++) {
      isShrinking = true;
      drawShrunk(bitmap, 1601 / (50 + (i % 3)), (source, scale) => {
        isShrinking = false;
        expect(Math.abs(source.width - 1601 * scale) < 1, `${source.width} pixels at ${scale}`);
        target.drawImage(source, 0, 0, 50, 40);
      });
    }
  } finally {
    OffscreenCanvasRenderingContext2D.prototype.drawImage = drawImage;
    bitmap.close();
  }
  // Twice, because their sizes are a pixel apart, and it can be halved once more for some.
  expect(count <= 2, `it was shrunk ${count} times`);
};


/** Diagnosis: what differs, where, and which of the two is nearer to an exact average. */
const lines4 = (p: Uint8ClampedArray, width: number, at: number, reach = 3) => { const y = Math.floor(at / width), x = at % width; const px = (X: number, Y: number) => [...p.slice((Y * width + X) * 4, (Y * width + X) * 4 + 3)].join("/"); return `across ${Array.from({ length: reach * 2 + 1 }, (_, i) => px(x - reach + i, y)).join(" ")} down ${Array.from({ length: reach * 2 + 1 }, (_, i) => px(x, y - reach + i)).join(" ")}`; };
function edgeStats(picture: any, saved: Uint8ClampedArray, shown: Uint8ClampedArray, width: number, scale: number, tolerance: number): string {
  let far = 0, nearEdge = 0, sumSaved = 0, sumShown = 0, outside = 0; const samples: number[] = []; const kinds: Record<string, number> = {};
  const around = (x: number, y: number) => {
    let best = Infinity, which = "";
    for (let i = 0; i < picture.placements.length; i += 4) {
      const [l, t, w, h] = [...picture.placements.slice(i, i + 4)].map((v: number) => v * scale) as [number, number, number, number];
      if (x + 0.5 < l - 2 || x + 0.5 > l + w + 2 || y + 0.5 < t - 2 || y + 0.5 > t + h + 2) continue;
      for (const [name, off] of [["left", Math.abs(x + 0.5 - l)], ["right", Math.abs(x + 0.5 - l - w)], ["top", Math.abs(y + 0.5 - t)], ["bottom", Math.abs(y + 0.5 - t - h)]] as const) if (off < best) [best, which] = [off, `${name} of ${i / 4}`];
    }
    return [best, which] as const;
  };
  for (let i = 0; i < saved.length; i += 4) {
    const off = Math.max(...[0, 1, 2, 3].map((c) => Math.abs(saved[i + c]! - shown[i + c]!)));
    if (off <= tolerance) continue;
    far++; const x = (i / 4) % width, y = Math.floor(i / 4 / width);
    const [best, which] = around(x, y); if (best <= 1) nearEdge++;
    kinds[which] = (kinds[which] ?? 0) + 1;
    let isOut = false;
    for (let c = 0; c < 4; c++) { let lo = 255, hi = 0; for (const dy of [-1, 0, 1]) for (const dx of [-1, 0, 1]) { const v = shown[i + c + (dy * width + dx) * 4]; if (v !== undefined) { lo = Math.min(lo, v); hi = Math.max(hi, v); } } if (saved[i + c]! < lo - 6 || saved[i + c]! > hi + 6) isOut = true; }
    if (isOut) outside++;
    if (samples.length < 400) samples.push(i / 4);
  }
  const top = Object.entries(kinds).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, n]) => `${k}: ${n}`).join(", ");
  const some = [0.1, 0.5, 0.9].map((f) => samples[Math.floor(samples.length * f)]!).filter((v) => v !== undefined);
  return `${far} over ${tolerance}, ${nearEdge} within 1 px of an edge, ${outside} outside what is around on screen; ${top}\n       ${some.map((at) => `${at % width},${Math.floor(at / width)} saved ${lines4(saved, width, at)}\n         shown ${lines4(shown, width, at)}`).join("\n       ")}`;
}
checks["zz grid"] = async () => {
  const out: string[] = [];
  for (const [layout, scale] of [[{ kind: "grid", columns: 3 }, 0.5], [{ kind: "grid", columns: 3 }, 1], [{ kind: "mosaic", seed: 3 }, 1]] as const) {
    const picture = await pictureOf({ layout, gap: 13.3, cornerRadius: 0 });
    const { width } = pictureSize(picture.collage, scale);
    const [saved, shown] = [await drawn(picture, scale), await preview(picture, scale)];
    out.push(`${layout.kind} ${scale}: placements ${[...picture.placements.slice(0, 8)].map((v) => (v * scale).toFixed(2))}; ${edgeStats(picture, saved, shown, width, scale, 40)}`);
  }
  throw new Error(out.join("\n     "));
};
checks["zz at 2"] = async () => {
  const out: string[] = [];
  for (const style of ["a print", "a shadow", undefined]) for (const adjusted of [false, true]) {
    if (!style && !adjusted) continue;
    const base = await pictureOf({ cornerRadius: 40, gap: 13.3, ...(style ? { photoStyle: styles[style]! } : {}) });
    const picture = adjusted ? { ...base, collage: { ...base.collage, adjustments: photoLooks[0]!.adjustments } } : base;
    const [saved, shown] = [premultiplied(await drawn(picture, 2)), premultiplied(await preview(picture, 2))];
    let [l, t, r, b, n] = [1e9, 1e9, -1, -1, 0]; const columns = new Map<number, number>();
    for (let i = 0; i < saved.length; i += 4) { if (Math.max(...[0, 1, 2].map((c) => Math.abs(saved[i + c]! - shown[i + c]!))) <= 8) continue; const x = (i / 4) % 2400, y = Math.floor(i / 9600); n++; l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y); columns.set(x >> 6, (columns.get(x >> 6) ?? 0) + 1); }
    out.push(`${style} adjusted ${adjusted}: ${n} over 8 in ${l},${t} to ${r},${b}; by 64 columns ${[...columns].sort((a, c) => a[0] - c[0]).map(([x, k]) => `${x * 64}:${k}`).join(" ")}; ${edgeStats(picture, saved, shown, 2400, 2, 30)}`);
  }
  throw new Error(out.join("\n     "));
};
checks["yy ways"] = async () => {
  const out: string[] = [];
  for (const [name, free] of [["a print", false], ["a shadow", true]] as const) {
    const { collage, placements, angles } = await (free ? freeformPicture : pictureOf)({ cornerRadius: 40, gap: 13.3, photoStyle: styles[name]!, ...(free ? {} : { layout: { kind: "grid", columns: 3 } }) } as Partial<Collage>) as SimplePicture;
    const H = 1600, scale = 2;
    const run = async (way: string): Promise<Uint8ClampedArray> => {
      const W = way === "whole" || way === "wide" ? 2400 : way === "small" ? 1024 : 2048;
      const canvas = new OffscreenCanvas(W, H);
      const renderer = createRenderer(canvas, { onRestored() {} }); const gl = (canvas as OffscreenCanvas).getContext("webgl2")!;
      if (way === "clamp") { const scissor = gl.scissor.bind(gl); gl.scissor = (x, y, w, h) => { const [l, b] = [Math.max(0, x), Math.max(0, y)]; scissor(l, b, Math.max(0, Math.min(W, x + w) - l), Math.max(0, Math.min(H, y + h) - b)); }; }
      if (way === "no scissor") { const enable = gl.enable.bind(gl); gl.enable = (what) => { if (what !== gl.SCISSOR_TEST) enable(what); }; }
      if (way === "whole twice") { const draw = gl.drawArraysInstanced.bind(gl); gl.drawArraysInstanced = (...all) => { gl.colorMask(false, false, false, false); draw(...all); gl.colorMask(true, true, true, true); draw(...all); }; }
      renderer.resize(W, H, 1); renderer.setCollage(collage, Array.from({ length: placements.length / 4 }, (_, i) => `${i}`), placements, angles);
      const c = new OffscreenCanvas(2400, H).getContext("2d", { willReadFrequently: true })!;
      for (const ox of way === "whole" ? [0] : way === "small" ? [0, 1024, 2048] : [0, 2048]) {
        for (let k = 0; k < (way === "twice" ? 2 : 1); k++) {
          if (way === "again") renderer.setCollage(collage, Array.from({ length: placements.length / 4 }, (_, i) => `${i}`), placements, angles);
          renderer.setView({ scale, offsetX: -ox, offsetY: 0 }); renderer.drawUnderPhotos(0);
          if (way === "error") out.push(`error ${gl.getError()}`);
          if (way === "task") await new Promise((resolve) => setTimeout(resolve, 30));
          if (way === "frame") await new Promise((resolve) => requestAnimationFrame(resolve));
        }
        c.drawImage(canvas, ox, 0);
      }
      renderer.dispose(); gl.getExtension("WEBGL_lose_context")?.loseContext();
      return c.getImageData(0, 0, 2400, H).data;
    };
    const all: Record<string, Uint8ClampedArray[]> = {};
    for (let n = 0; n < 2; n++) for (const way of ["whole", "once", "twice", "clamp", "no scissor", "whole twice", "wide", "small"]) (all[way] ??= []).push(await run(way));
    // What most of them show is right: a part that is missing is missing in some only.
    const right = all.whole![0]!;
    for (const [way, tries] of Object.entries(all)) out.push(`${name}, ${way}: ${tries.map((one) => { let [n, l, r] = [0, 1e9, -1]; for (let i = 0; i < one.length; i += 4) if (Math.abs(one[i]! - right[i]!) > 8 || Math.abs(one[i + 1]! - right[i + 1]!) > 8) { n++; const x = (i / 4) % 2400; l = Math.min(l, x); r = Math.max(r, x); } return n ? `${n} (${l}-${r})` : "0"; }).join(", ")}`);
  }
  throw new Error(out.join("\n     "));
};
checks["zz borders"] = async () => {
  const out: string[] = [];
  const bordered = await borderedPhotos;
  for (const [count, scale] of [[60, 0.5], [400, 1]] as const) {
    const all = Array.from({ length: count }, (_, i) => bordered[i % bordered.length]!);
    const collage: Collage = { canvas: CANVAS, layout: { kind: "justified", rows: "auto" }, margin: 20, gap: 3, cornerRadius: 0, background: [1, 1, 1, 1] };
    const picture = { collage, photos: all, placements: placePhotos(all.map(({ width, height }, i) => ({ id: `${i}`, width, height })), collage) };
    const { width } = pictureSize(collage, scale);
    const [saved, shown] = [await drawn(picture, scale), await preview(picture, scale)];
    // An exact average of the original under each pixel that is wholly inside of a photo.
    const sources = await Promise.all(bordered.map(async ({ file }) => { const b = await create(file); const c = new OffscreenCanvas(b.width, b.height).getContext("2d")!; c.drawImage(b, 0, 0); return c.getImageData(0, 0, b.width, b.height); }));
    let [n, offSaved, offShown, farSaved, farShown] = [0, 0, 0, 0, 0];
    for (let i = 0; i < 40; i++) {
      const source = sources[i % 3]!; const [l, t, w, h] = [...picture.placements.slice(i * 4, i * 4 + 4)].map((v) => v * scale) as [number, number, number, number];
      const k = Math.min(source.width / w, source.height / h); const [cx, cy] = [(source.width - w * k) / 2, (source.height - h * k) / 2];
      for (let y = Math.ceil(t) + 1; y < Math.floor(t + h) - 1; y++) for (let x = Math.ceil(l) + 1; x < Math.floor(l + w) - 1; x++) {
        const [x0, x1, y0, y1] = [cx + (x - l) * k, cx + (x + 1 - l) * k, cy + (y - t) * k, cy + (y + 1 - t) * k];
        let [sum, area] = [0, 0];
        for (let Y = Math.floor(y0); Y < y1; Y++) for (let X = Math.floor(x0); X < x1; X++) { const a = (Math.min(X + 1, x1) - Math.max(X, x0)) * (Math.min(Y + 1, y1) - Math.max(Y, y0)); sum += a * (source.data[(Math.min(Y, source.height - 1) * source.width + Math.min(X, source.width - 1)) * 4] ?? 0); area += a; }
        const exact = sum / area; const at = (y * width + x) * 4; const [a, b] = [Math.abs(saved[at]! - exact), Math.abs(shown[at]! - exact)];
        n++; offSaved += a; offShown += b; if (a > 40) farSaved++; if (b > 40) farShown++;
      }
    }
    out.push(`${count} at ${scale}: ${n} pixels, saved off by ${(offSaved / n).toFixed(1)} (${farSaved} over 40), screen off by ${(offShown / n).toFixed(1)} (${farShown} over 40); first ${[...picture.placements.slice(0, 4)].map((v) => (v * scale).toFixed(2))}; ${edgeStats(picture, saved, shown, width, scale, 40)}`);
  }
  throw new Error(out.join("\n     "));
};
checks["zz shrinks"] = async () => {
  // How far each way of shrinking is from an exact average, in red.
  const { file } = (await borderedPhotos)[0]!; const bitmap = await create(file); const out: string[] = [];
  for (const [w, h] of [[90, 60], [45, 30], [30, 20], [200, 133]] as const) {
    const ways: Record<string, (() => Promise<CanvasImageSource>) | undefined> = {};
    const on = (quality: ImageSmoothingQuality, isRead: boolean, halves = false) => async () => {
      let from: ImageBitmap | OffscreenCanvas = bitmap;
      while (halves && from.width / w > 2) { const c: OffscreenCanvas = new OffscreenCanvas(Math.ceil(from.width / 2), Math.ceil(from.height / 2)); const x = c.getContext("2d", { willReadFrequently: isRead })!; x.imageSmoothingQuality = quality; x.drawImage(from, 0, 0, from.width / 2, from.height / 2); from = c; }
      const c = new OffscreenCanvas(w, h); const x = c.getContext("2d", { willReadFrequently: isRead })!; x.imageSmoothingQuality = quality; x.drawImage(from, 0, 0, w, h); return c; };
    for (const q of ["low", "medium", "high"] as const) for (const r of [true, false]) ways[`${q}${r ? " in memory" : ""}`] = on(q, r);
    ways["high halved"] = on("high", true, true);
    ways["bitmap high"] = () => createImageBitmap(bitmap, { resizeWidth: w, resizeHeight: h, resizeQuality: "high" });
    const c0 = new OffscreenCanvas(900, 600).getContext("2d")!; c0.drawImage(bitmap, 0, 0); const src = c0.getImageData(0, 0, 900, 600).data; const k = 900 / w, kv = 600 / h;
    for (const [name, make] of Object.entries(ways)) {
      const c = new OffscreenCanvas(w, h).getContext("2d")!; c.drawImage(await make!(), 0, 0); const got = c.getImageData(0, 0, w, h).data; let [sum, far] = [0, 0];
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let [s, a] = [0, 0]; for (let Y = Math.floor(y * kv); Y < (y + 1) * kv && Y < 600; Y++) for (let X = Math.floor(x * k); X < (x + 1) * k && X < 900; X++) { const q = (Math.min(X + 1, (x + 1) * k) - Math.max(X, x * k)) * (Math.min(Y + 1, (y + 1) * kv) - Math.max(Y, y * kv)); s += q * src[(Y * 900 + X) * 4]!; a += q; } const off = Math.abs(got[(y * w + x) * 4]! - s / a); sum += off; if (off > 40) far++; }
      out.push(`${w}x${h} ${name}: off ${(sum / w / h).toFixed(1)}, ${far} over 40`);
    }
  }
  throw new Error(out.join("\n     "));
};
checks["zz bright"] = async () => {
  const out: string[] = [];
  const { collage, ...turned } = await freeformPicture({ background: backgrounds.mesh!, photoStyle: styles["a sharp shadow and a border"]! });
  for (const { name, adjustments } of photoLooks) for (const again of [false, true]) {
    const picture = { ...turned, collage: { ...collage, adjustments }, adjustments: ownAdjustments };
    const [a, b] = [again ? await drawn(picture, 1) : await drawnWithPageTiles(picture, 1), await drawn(picture, 1)];
    const { count, most, at } = compare(a, b, 1);
    out.push(`${name}${again ? ", the same way twice" : ""}: ${count} over 1, most ${most} at ${at % 1200},${Math.floor(at / 1200)}${most > 1 ? ` page ${lines4(a, 1200, at, 2)} worker ${lines4(b, 1200, at, 2)}` : ""}`);
  }
  throw new Error(out.join("\n     "));
};

window.drawWithoutGraphics = async (isStyled) => {
  const picture = await (isStyled ? styledPicture() : onlyBackground(backgrounds.mesh!));
  await drawn(picture, 0.5);
  // The process stops after the background is drawn and before it is copied. The page is busy meanwhile, so it hears of it later.
  const { drawImage } = OffscreenCanvasRenderingContext2D.prototype;
  OffscreenCanvasRenderingContext2D.prototype.drawImage = function (...parameters: unknown[]) {
    OffscreenCanvasRenderingContext2D.prototype.drawImage = drawImage;
    void window.stopGraphics();
    for (const until = performance.now() + 2000; performance.now() < until; );
    (drawImage as (...parameters: unknown[]) => void).apply(this, parameters);
  };
  try {
    const pixels = await drawn(picture, 0.5);
    return `drawn, first pixel ${pixels.slice(0, 4)}`;
  } catch (error) {
    return String(error);
  }
};

window.runChecks = async (only) => {
  const results: CheckResult[] = [];
  for (const [name, check] of Object.entries(checks).filter(([name]) => name.includes(only)))
    results.push({ name, problem: await check().then(() => "", (error: unknown) => String(error)) });
  return results;
};
/** On a plain color, which needs no graphics card by itself. */
const styledPicture = async () => ({ ...(await freeformPicture({ cornerRadius: 20, photoStyle: styles["a shadow and paper"]!, adjustments: photoLooks[4]!.adjustments })), crops: chosenCrops });
const savedPicture = async () => ({ ...(await pictureOf({ cornerRadius: 20 })), crops: chosenCrops });
async function saveAndDownload(picture: Picture, choices: PictureChoices): Promise<"saved" | PictureProblem> {
  const outcome = await savePicture(picture, choices, 300, "test", () => {}).result;
  if (outcome.kind !== "finished") return outcome;
  const place = await saveToFolder(outcome.file, new AbortController().signal);
  outcome.release();
  return place !== "canceled" && place.kind !== "saved" ? place : "saved";
}

window.save = async (choices, isStyled) => saveAndDownload(await (isStyled ? styledPicture() : savedPicture()), choices);
window.saveOnClear = async (format) => saveAndDownload(await pictureOf({ background: { kind: "transparent" } }), { format, scale: 0.5 });
window.cornerOf = async (base64) => `${(await openSaved(base64)).data.slice(0, 4)}`;
window.compareSaved = async (base64, choices, isStyled, mostOff) => {
  const { data: saved } = await openSaved(base64);
  const { most } = compare(saved, await drawn(await (isStyled ? styledPicture() : savedPicture()), choices.scale), 0);
  return most <= (mostOff ?? (choices.format === "png" ? 0 : 60)) ? "" : `off by ${most}`;
};

async function openSaved(base64: string): Promise<ImageData> {
  const bitmap = await createImageBitmap(await (await fetch(`data:application/octet-stream;base64,${base64}`)).blob());
  const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d")!;
  context.drawImage(bitmap, 0, 0);
  return context.getImageData(0, 0, bitmap.width, bitmap.height);
}
