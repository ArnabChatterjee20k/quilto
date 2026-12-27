import adjustingWorkerUrl from "../../src/adjusting-worker.ts?worker&url";
import { adjustmentAmounts, cellTint, effectColorCounts, effectOf, FLOATS_PER_TINT, frameKinds, frameMaterial, gradientPresets, meshPresets, noAdjustments, photoEffects, photoFilters, placePhotos, placeTiles } from "@quilto/engine";
import { copyForGraphicsCard } from "../../src/picture-copy.ts";
import type { Arrangement, Background, Collage, PhotoAdjustments, PhotoCrop, PhotoFrame, PhotoStyle } from "@quilto/engine";
import { BACKGROUND_PICTURE_SIZE, createRenderer, givePatternDrawings } from "@quilto/renderer";
import { patternDrawings } from "../../../../packages/engine/drawings/patterns.ts";
import { drawPicture } from "../../src/picture-drawing.ts";
import { drawnScale } from "../../src/picture-background.ts";
import { UnreadablePhotos } from "../../src/picture-problem.ts";
import { drawTilesFor, openTilesOnPage } from "../../src/page-tiles.ts";
import { createPictureTiles } from "../../src/picture-tiles.ts";
import type { OpenTiles } from "../../src/picture-tiles.ts";
import { sampleOf } from "../../src/photo-sample.ts";
import { drawShrunk, SHRINKING } from "../../src/picture-shrinking.ts";
import { pictureSize } from "../../src/picture.ts";
import type { PhotoToDraw, Picture, PictureChoices } from "../../src/picture.ts";
import { removeOldPictures } from "../../src/picture-file.ts";
import type { PictureProblem } from "../../src/picture-problem.ts";
import { savingMemory } from "../../src/saving-memory.ts";
import { tryReadingSmaller } from "../../src/smaller-decoding.ts";
import type { SavingMemory } from "../../src/saving-memory.ts";
import { savePicture, saveToFolder } from "../../src/save-picture.ts";
import { loadTextFonts } from "../../src/text-fonts.ts";
import { drawFrameAround, drawnFrame, frameAsText, loadFrame, placeOf, placeWithin, startingFrame, viewIn } from "../../src/collage-frame.ts";
import type { CollageFrame } from "../../src/collage-frame.ts";
import { collageFrameKinds } from "../../src/frame-kinds.ts";
import type { FrameKind } from "../../src/frame-kinds.ts";
import { captionStrips, placeCaptions } from "../../src/captions.ts";
import { startingWidths } from "../../src/photo-style-choices.ts";
import { captionChecks } from "./captions.ts";
import { stickerChecks } from "./stickers.ts";
import { mixedTexts, textChecks } from "./text.ts";

const CANVAS = { width: 1200, height: 800 };
/** The other browsers smooth slanted edges, letters and thin lines in other steps than Chromium, for which the numbers here were measured. */
const isChromium = navigator.userAgent.includes("Chrome/");
/** About as much as a black edge changes on white when it moves by a quarter of a pixel. Nobody sees that. */
const EDGE = isChromium ? 40 : 70;

export interface CheckResult {
  readonly name: string;
  /** Empty when the check passed. */
  readonly problem: string;
}
declare global {
  interface Window {
    /** Those with `only` in their name. */
    checkNames(): string[];
    runCheck(name: string): Promise<CheckResult>;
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

/** A JPEG with soft shapes, as a camera makes it. `isTurned`: stored on its side, with a note to show it upright. */
async function cameraPhoto(name: string, width: number, height: number, isTurned: boolean): Promise<PhotoToDraw> {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d")!;
  const gradient = context.createLinearGradient(0, 0, width, height);
  ["#20406a", "#e0b070", "#407040", "#f0e8e0"].forEach((color, i) => gradient.addColorStop(i / 3, color));
  context.fillStyle = gradient;
  context.fillRect(0, 0, width, height);
  for (let i = 0; i < 40; i++) {
    context.fillStyle = `hsl(${i * 47} 60% 50% / 0.6)`;
    context.beginPath();
    context.arc(((i * 0.377) % 1) * width, ((i * 0.619) % 1) * height, (0.02 + (i % 5) * 0.02) * width, 0, 7);
    context.fill();
  }
  const jpeg = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.92 });
  // Exif with one entry: orientation 6.
  const exif = Uint8Array.of(0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0);
  const file = new File(isTurned ? [jpeg.slice(0, 2), exif, jpeg.slice(2)] : [jpeg], name, { type: "image/jpeg" });
  return isTurned ? { file, width: height, height: width } : { file, width, height };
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
  return { collage, photos: all, photoIds: all.map((_, i) => idOf(i)), placements: placePhotos(all.map(({ width, height }, i) => ({ id: `${i}`, width, height })), collage), angles: undefined, crops: [], adjustments: [], texts: [], stickers: [], captions: [], captionFont: "montserrat", hasOneSize: false, captionSides: [], faces: [], backgroundPhoto: undefined };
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
  "a surface": { kind: "surface", surface: "oak", centimeter: 60, angle: 25, color: [0.4, 0.5, 0.7, 1], grain: 0.2 },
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
  return { collage, photos: [], photoIds: [], placements: new Float32Array(), angles: undefined, crops: [], adjustments: [], texts: [], stickers: [], captions: [], captionFont: "montserrat", hasOneSize: false, captionSides: [], faces: [], backgroundPhoto: hasPicture(background) ? (await photos)[5] : undefined };
}

/** Not only a number, so that a picture drawn with its places in place of ids has magnets of other colors. */
const idOf = (i: number) => `${i} in the test`;

/** Most checks have photos that are not turned, on a color. */
type SimplePicture = Omit<Picture, "photoIds" | "stickers" | "angles" | "adjustments" | "backgroundPhoto" | "crops" | "texts" | "captions" | "captionFont" | "hasOneSize" | "captionSides" | "faces"> & Partial<Pick<Picture, "photoIds" | "stickers" | "angles" | "adjustments" | "backgroundPhoto" | "crops" | "texts" | "captions" | "captionFont" | "hasOneSize" | "captionSides" | "faces">>;

async function drawn(picture: SimplePicture, scale: number, memory?: Partial<SavingMemory>, openTiles?: OpenTiles, adjustingWorkers?: number): Promise<Uint8ClampedArray> {
  const size = pictureSize(picture.collage, scale);
  const pixels = new Uint8ClampedArray(size.width * size.height * 4);
  let at = 0;
  let progress = 0;
  await drawPicture({ photoIds: picture.photos.map((_, i) => idOf(i)), angles: undefined, crops: [], adjustments: [], texts: [], stickers: [], captions: [], captionFont: "montserrat", hasOneSize: false, captionSides: [], faces: [], backgroundPhoto: undefined, ...picture }, size, (rgba) => {
    pixels.set(rgba, at);
    at += rgba.length;
  }, (part) => {
    if (part < progress || part > 1) throw new Error(`progress went from ${progress} to ${part}`);
    progress = part;
  }, { ...savingMemory.usual, ...memory }, openTiles, adjustingWorkerUrl, adjustingWorkers);
  if (at !== pixels.length || progress !== 1) throw new Error(`${at} of ${pixels.length} bytes drawn, progress ${progress}`);
  return pixels;
}

/** What the app shows, with one screen pixel for each pixel of the file. */
async function preview({ collage, frame, photos: all, placements, angles, crops, adjustments, backgroundPhoto, tints, effects }: SimplePicture, scale: number): Promise<Uint8ClampedArray> {
  const { width, height } = pictureSize(collage, scale);
  const element = document.createElement("canvas");
  const renderer = createRenderer(element, { onRestored() {} });
  renderer.resize(width, height, 1);
  const originals = await Promise.all(all.map(({ file }) => create(file)));
  for (const [i, original] of originals.entries()) {
    const shrink = 128 / Math.max(original.width, original.height);
    const small = await createImageBitmap(original, { resizeWidth: Math.round(original.width * shrink), resizeHeight: Math.round(original.height * shrink), resizeQuality: SHRINKING });
    renderer.setThumbnail(idOf(i), small, original, effects?.[i]?.sample);
  }
  renderer.setCollage(collage, all.map((_, i) => idOf(i)), placements, angles, crops, undefined, adjustments, tints);
  const { background } = collage;
  if (backgroundPhoto && "kind" in background && (background.kind === "photo" || background.kind === "image")) {
    const bitmap = await create(backgroundPhoto.file);
    expect(Math.max(bitmap.width, bitmap.height) <= BACKGROUND_PICTURE_SIZE, "the app would shrink this first");
    const isTaken = renderer.setBackgroundPicture({ request: renderer.requestBackgroundPicture(), kind: background.kind, id: "behind", bitmap, width: bitmap.width, height: bitmap.height });
    expect(isTaken, "the preview has no background picture");
  }
  if ("kind" in background && background.kind === "surface") await renderer.prepareSurface(background.surface);
  await renderer.preparePattern();
  const viewScale = drawnScale(collage, { width, height });
  renderer.setView({ scale: viewScale, offsetX: (collage.within?.x ?? 0) * viewScale, offsetY: (collage.within?.y ?? 0) * viewScale });
  for (const copy of renderer.updateSharperCopies()) {
    const bitmap = copyForGraphicsCard(originals[parseInt(copy.photoId)]!, copy, copy.copyWidth, copy.copyHeight);
    while (renderer.setSharperCopy(copy, bitmap)) await new Promise((resolve) => setTimeout(resolve));
    bitmap.close();
  }
  renderer.draw();
  for (const original of originals) original.close();
  const context = new OffscreenCanvas(width, height).getContext("2d")!;
  context.drawImage(element, 0, 0);
  renderer.dispose();
  if (frame) drawFrameAround(context, frame, collage, viewIn(collage, { width, height })); // As the layer over the photos.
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
  ...textChecks, ...stickerChecks,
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
  "opens a photo once when it reaches into the next band": async () => {
    const adjusted = { warmth: 60, contrast: 30 };
    const pictures: Record<string, Picture> = {
      rows: await pictureOf(), "whole pixels": await pictureOf({ layout: { kind: "grid", columns: 3 }, gap: 0, margin: 0 }), "round corners": await pictureOf({ cornerRadius: 30 }),
      hexagons: await pictureOf({ layout: { kind: "honeycomb" } }), "by hand": await freeformPicture(), "with other colors": await freeformPicture({ adjustments: { ...noAdjustments, ...adjusted } }),
      "shadows and frames": await styledPicture(),
    };
    for (const [name, picture] of Object.entries(pictures)) {
      const whole = await drawn(picture, 1);
      const before = open.size;
      opened = 0;
      const inBands = await drawn(picture, 1, { bandPixels: 64 * CANVAS.width });
      const files = new Set(picture.photos.map(({ file }) => file)).size;
      const mayOpenAgain = name === "whole pixels" ? 5 : 0; // The see-through one, in each of its bands.
      expect(opened >= files && opened <= files + mayOpenAgain, `${name}: ${opened} originals were opened for ${files} photos`);
      expect(open.size === before, `${name}: ${open.size - before} photos were not closed`);
      const { count, most } = compare(whole, inBands, 0);
      // Shadows, and photos on whole pixels, are rounded a little differently on another canvas.
      expect(most <= (isChromium ? 1 : 3) && count < (isChromium ? 10_000 : 20_000), `${name}: ${count} pixels are off, most ${most}`);
    }
  },
  "frees the rest of a photo after its last band": async () => {
    const picture = await pictureOf({ cornerRadius: 30 });
    const size = pictureSize(picture.collage, 1);
    const boxes = Array.from({ length: picture.placements.length / 4 }, (_, i) => picture.placements.subarray(i * 4, i * 4 + 4));
    const canvases: OffscreenCanvas[] = [];
    const { OffscreenCanvas: Canvas } = window;
    // Firefox also keeps smaller copies of one photo, until the next one.
    const copies = "imageSmoothingQuality" in OffscreenCanvasRenderingContext2D.prototype ? 0 : 1_000_000;
    window.OffscreenCanvas = class extends Canvas {
      constructor(width: number, height: number) {
        super(width, height);
        canvases.push(this);
      }
    };
    const problems: string[] = [];
    let bottom = 0, mostHeld = 0;
    try {
      await drawPicture(picture, size, () => { // Each band is one strip.
        bottom += 64;
        // Without the canvas of the band itself.
        const held = canvases.reduce((sum, { width, height }) => sum + width * height, 0) - size.width * 64;
        const needed = boxes.filter(([, y, , height]) => y! < bottom && y! + height! > bottom)
          .reduce((sum, [, y, width, height]) => sum + (width! + 4) * (height! + 4), copies);
        mostHeld = Math.max(mostHeld, held);
        if (held > needed) problems.push(`${held} pixels are held at row ${bottom}, and at most ${Math.round(needed)} are needed`);
      }, () => {}, { ...savingMemory.usual, bandPixels: 64 * size.width });
    } finally {
      window.OffscreenCanvas = Canvas;
    }
    expect(problems.length === 0, problems.join("; "));
    expect(bottom >= size.height && mostHeld > 0, `${mostHeld} pixels were held in ${bottom} rows`);
  },
  "opens a photo again when there is no memory to keep it": async () => {
    const [width, height] = [7100, 7100]; // More than all that may be open at once.
    const canvas = new OffscreenCanvas(width, height);
    canvas.getContext("2d")!.fillRect(0, 0, width, height);
    const huge = { file: new File([await canvas.convertToBlob({ type: "image/jpeg" })], "huge.jpg"), width, height };
    canvas.width = canvas.height = 0;
    const collage: Collage = { canvas: { width: 320, height: 192 }, layout: { kind: "grid", columns: 1 }, margin: 0, gap: 0, cornerRadius: 0, background: [1, 1, 1, 1] };
    opened = 0;
    await drawn({ collage, photos: [huge], placements: Float32Array.of(60, 0, 192, 192) }, 1, { bandPixels: 64 * 320 });
    expect(opened === 3, `it was opened ${opened} times for three bands`);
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
  "with little memory it reads photos no larger than their places need, and draws the same": async () => {
    expect(!isChromium || await tryReadingSmaller(), "this browser can read a photo smaller than it is");
    for (const memory of [savingMemory.little, savingMemory.least]) {
      for (const [name, width, height, isTurned] of [["even", 4000, 3000, false], ["turned", 4000, 3000, true], ["odd", 4001, 2999, false]] as const) {
        const large = await cameraPhoto(`${name}.jpg`, width, height, isTurned);
        const collage: Collage = { canvas: CANVAS, layout: { kind: "grid", columns: 3 }, margin: 20, gap: 10, cornerRadius: 12, background: [1, 1, 1, 1] };
        const all = Array.from({ length: 6 }, (_, i) => ({ ...large, file: new File([large.file], `${i}.jpg`, { type: "image/jpeg" }) }));
        const picture = { collage, photos: all, placements: placePhotos(all.map((photo, i) => ({ id: `${i}`, ...photo })), collage), crops: chosenCrops.slice(0, 2) };
        const usual = await drawn(picture, 1);
        mostOpen.photos = mostOpen.pixels = 0;
        const before = open.size;
        const lean = await drawn(picture, 1, memory);
        expect(open.size === before, `${name}: ${open.size - before} photos were not closed`);
        // 6 photos in 3 columns are drawn over 3 times smaller, and the one with zoom only a little.
        const inFull = open.size === 0 ? mostOpen.pixels : 0;
        const canReadSmaller = await tryReadingSmaller() && name !== "odd";
        expect(inFull <= (canReadSmaller ? width * height / 2 : Math.max(memory.mostDecodedPixels, width * height)), `${name}: ${inFull} pixels were open at once`);
        const { count, most, at } = compare(usual, lean, 12);
        expect(count <= (usual.length / 4) * 0.005, `${name}: ${count} pixels are off, most ${most} at ${at % CANVAS.width},${Math.floor(at / CANVAS.width)}`);
      }
    }
  },
  "tells a photo that the browser can't decode now from one that was changed": async () => {
    const picture = await pictureOf();
    const { createImageBitmap: create } = window;
    window.createImageBitmap = (() => Promise.reject(new DOMException("The source image could not be decoded.", "InvalidStateError"))) as typeof create;
    const error = await drawn(picture, 1).catch((reason: unknown) => reason);
    window.createImageBitmap = create;
    expect(error instanceof Error && !(error instanceof UnreadablePhotos), `it ended with ${error}`);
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
      Date.now = () => now() + 1000; // Firefox tells the time less exactly than the date of a file, which then seems to be from the future.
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
        const { count, most, at } = compare(await drawn(picture, 1, { bandPixels: 1200 * rows }), whole, 1);
        const problem = `bands of ${rows} rows, ${angles.length} turned: ${count} pixels differ, most ${most} at ${at % 1200},${Math.floor(at / 1200)}`;
        const isSame = isChromium ? ("gap" in changes ? count === 0 : count <= (angles.length > 0 ? 1000 : 60) && most <= 24) : "gap" in changes ? most <= 5 : count <= 1000 && most <= EDGE;
        expect(isSame, problem);
      }
    }
  },
  "see-through photos are no stronger at their edges than on screen": async () => {
    const seeThrough = await Promise.all(shapes.map(async ([width, height], i) => {
      const context = new OffscreenCanvas(width, height).getContext("2d")!;
      context.fillStyle = "rgb(40 90 200 / 0.5)";
      context.fillRect(0, 0, width, height);
      return { file: new File([await context.canvas.convertToBlob()], `see-through-${i}.png`), width, height };
    }));
    for (const [angles, scale] of [[[], 0.5], [[], 1], [shapes.map((_, i) => (i % 4) * 90), 1]] as const) {
      const picture = { ...(await pictureOf({ gap: 13.3, layout: { kind: "grid", columns: 3 }, background: { kind: "transparent" } })), photos: seeThrough, angles: Float32Array.from(angles) };
      const { count, most, at } = compare(premultiplied(await drawn(picture, scale)), premultiplied(await preview(picture, scale)), 40);
      const { width } = pictureSize(picture.collage, scale);
      expect(count <= 10, `at ${scale}, ${angles.length} turned: ${count} pixels are off by over 40, most ${most} at ${at % width},${Math.floor(at / width)}`);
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

const inShape: Readonly<Record<string, Pick<Collage, "layout" | "photoStyle"> & Partial<Pick<Collage, "canvas">>>> = {
  "letters": { layout: { kind: "shape", form: "letters", words: "5A" } },
  "letters in two rows": { canvas: { width: 700, height: 1000 }, layout: { kind: "shape", form: "letters", words: "7ÉA2", isTall: true } },
  "letters with a wider edge": { layout: { kind: "shape", form: "letters", words: "5A" }, photoStyle: { frame: { kind: "border", width: 3, edge: 12, color: [1, 0.3, 0.8, 1] } } },
  "an arrow with two lines": { layout: { kind: "shape", form: "arrow" }, photoStyle: { frame: { kind: "double", width: 10, color: [0.1, 0.3, 0.4, 1] } } },
};
for (const [name, changes] of Object.entries(inShape))
  checks[`cuts a shape as the preview does: ${name}`] = async () => {
    const picture = await pictureOf({ ...changes, gap: 8 });
    for (const scale of [0.5, 1]) {
      const { width } = pictureSize(picture.collage, scale);
      // Edges are smoothed a little differently, but nothing may be much brighter or darker than what is around it.
      const { count, most, at } = compareAround(premultiplied(await drawn(picture, scale)), premultiplied(await preview(picture, scale)), width, 20);
      expect(count <= 0.15 * width && most <= 40, `at ${scale}: ${count} pixels are off, most ${most} at ${at % width},${Math.floor(at / width)}`);
    }
  };

for (const [name, background] of Object.entries(backgrounds))
  checks[`has the background of the preview: ${name}`] = async () => {
    const picture = await onlyBackground(background);
    // At 2 the picture is wider than what the graphics card draws at once.
    for (const [scale, rows] of [[0.5, 400], [1, 101], [2, 700]] as const) {
      const saved = await drawn(picture, scale, { bandPixels: CANVAS.width * scale * rows });
      const { most, at } = compare(premultiplied(saved), premultiplied(await preview(picture, scale)), 0);
      const width = CANVAS.width * scale;
      const colorAt = (pixels: Uint8ClampedArray) => [...pixels.slice(at * 4, at * 4 + 4)];
      expect(most <= 3, `at ${scale} in bands of ${rows} rows: off by ${most} at ${at % width},${Math.floor(at / width)}, saved ${colorAt(saved)}`);
      if (background.kind === "transparent") expect(saved.every((value) => value === 0), "something was drawn");
    }
  };

checks["has the pattern of the preview on a surface, and works out no pixel of it twice"] = async () => {
  givePatternDrawings(patternDrawings);
  const plain = await onlyBackground(backgrounds["a surface"]!);
  const picture: Picture = { ...plain, collage: { ...plain.collage, patternOnTop: { pattern: "hearts", strength: 1, spacing: 90, angle: 20, colors: [[1, 1, 1, 1]] } } };
  let asked = 0;
  const openTiles: OpenTiles = async (request) => {
    const tiles = createPictureTiles(new OffscreenCanvas(1, 1), request);
    return { ...tiles, draw(context, from, toX, toY) {
      asked += from.needed.width * from.needed.height;
      return tiles.draw(context, from, toX, toY);
    } };
  };
  const saved = await drawn(picture, 1, { bandPixels: CANVAS.width * 101 }, openTiles);
  const { most, at } = compare(saved, await preview(picture, 1), 0);
  expect(most <= 3, `off by ${most} at ${at % CANVAS.width},${Math.floor(at / CANVAS.width)}`);
  expect(compare(saved, await drawn(plain, 1), 60).count > saved.length / 400, "there is no pattern on it");
  expect(asked === CANVAS.width * CANVAS.height, `${asked} pixels of ${CANVAS.width * CANVAS.height} were asked for`);
};

checks["has the prints on a surface of the preview, with the shadow where they touch it, however it is cut into bands"] = async () => {
  for (const scale of [1, 2]) {
    const picture = await pictureOf({
      layout: { kind: "scatter", prints: true }, background: backgrounds["a surface"]!,
      photoStyle: { frame: { kind: "print", width: 13 }, shadow: { strength: 0.5, softness: 48, distance: 12, lying: true } },
    });
    const width = CANVAS.width * scale;
    const saved = await drawn(picture, scale, { bandPixels: width * 97 });
    const { count, most, at } = compare(saved, await preview(picture, scale), EDGE);
    expect(count <= width / 20, `at ${scale}: ${count} pixels are off, most ${most} at ${at % width},${Math.floor(at / width)}`);
    const bands = compare(saved, await drawn(picture, scale, { bandPixels: width * 1000 }), 2);
    expect(bands.count === 0, `at ${scale}: other bands change ${bands.count} pixels, most ${bands.most} at ${bands.at % width},${Math.floor(bands.at / width)}`);
  }
};

const white: Background = { kind: "solid", color: [1, 1, 1, 1], grain: 0 };
/** Photos up to the edge of the frame's inside, without corners of their own there, and over it, and all that can lie behind it. */
for (const kind of Object.keys(collageFrameKinds) as CollageFrame["kind"][])
  checks[`has the frame around the collage of the preview: ${kind}`] = async () => {
    const written = Object.fromEntries(((collageFrameKinds[kind] as FrameKind).words ?? []).map(({ id, example }) => [id, example]));
    await Promise.all([loadFrame(startingFrame(kind, white)), loadTextFonts(frameAsText(drawnFrame(startingFrame(kind, white), written, white)))]);
    const shadow = { strength: 0.6, softness: 30, distance: 12 };
    for (const [background, scale, rows, changes, isFreeform] of [
      [backgrounds["linear gradient"]!, 1, 101, { gap: 0, margin: 0 }, false], [{ kind: "transparent" }, 0.5, 400, { margin: 0, cornerRadius: 0 }, false], [{ kind: "transparent" }, 1, 400, { gap: 0, margin: 0, cornerRadius: 0 }, false],
      [backgrounds.dots!, 1, 333, { photoStyle: { shadow } }, true], [backgrounds.photo!, 2, 700, {}, true],
    ] as const satisfies readonly (readonly [Background, number, number, Partial<Collage>, boolean])[]) {
      const chosen: CollageFrame = { ...startingFrame(kind, background), isDark: isFreeform };
      const frame = drawnFrame(isFreeform ? chosen : { ...chosen, corners: 60 }, written, background);
      const within = placeWithin(frame, CANVAS);
      const { inside } = placeOf(frame, CANVAS);
      const framed = { ...changes, background, within, canvas: { width: inside.width, height: inside.height } };
      const picture = { ...(await (isFreeform ? freeformPicture(framed) : pictureOf(framed))), frame, backgroundPhoto: hasPicture(background) ? (await photos)[5] : undefined };
      const saved = await drawn(picture, scale, { bandPixels: CANVAS.width * scale * rows });
      const width = CANVAS.width * scale;
      const [ours, theirs] = [premultiplied(saved), premultiplied(await preview(picture, scale))];
      const problem = (where: string, { count, most, at }: ReturnType<typeof compare>) => `at ${scale}, ${background.kind}: ${count} pixels ${where} are off, most ${most} at ${at % width},${Math.floor(at / width)}`;
      // Edges of photos can end halfway in a pixel, as in the checks of the layouts.
      const all = compare(ours, theirs, 40);
      if (isChromium) expect(all.count <= ("gap" in changes ? 2 * width : 60 * Math.max(1, scale)), problem("anywhere", all));
      else {
        // Safari smooths edges and thin lines differently in a worker, by a part of a pixel. So nothing may be much brighter or darker than what is around it.
        const besides = compareAround(ours, theirs, width, 20);
        expect(besides.count <= 0.1 * width && besides.most <= 80, problem("much unlike what is around them", besides));
      }
      // The frame itself, and the seam to what it goes around.
      const round = 60 * scale;
      const isInside = (x: number, y: number, by: number) => x > inside.x * scale + by && x < (inside.x + inside.width) * scale - by && y > inside.y * scale + by && y < (inside.y + inside.height) * scale - by;
      for (let y = 0; y < CANVAS.height * scale; y++) for (let x = 0; x < width; x++) {
        const isCorner = Math.min(x - inside.x * scale, (inside.x + inside.width) * scale - x) < round && Math.min(y - inside.y * scale, (inside.y + inside.height) * scale - y) < round;
        if (isInside(x, y, 2) && !isCorner) ours.set(theirs.subarray((y * width + x) * 4, (y * width + x + 1) * 4), (y * width + x) * 4);
      }
      const around = compare(ours, theirs, 40);
      expect(!isChromium || around.count <= 30 * scale, problem("of the frame", around));
      const { count: plain } = compare(saved, await drawn({ ...picture, frame: undefined }, scale), 8);
      expect(plain > CANVAS.width * scale, "the frame hardly shows");
    }
    // The height is rounded for itself, and can be a pixel more than the width makes of it. The frame ends with the picture all the same.
    if (["border", "print", "wood", "old-computer"].includes(kind)) {
      const clear = { kind: "transparent" } as const, tall = { width: 1000, height: 2590 };
      const atEdge = { ...startingFrame(kind, clear), corners: 0, shadow: 0, space: 0 };
      const { inside } = placeOf(atEdge, tall);
      const pixels = await drawn({ ...(await pictureOf({ background: clear, within: placeWithin(atEdge, tall), canvas: { width: inside.width, height: inside.height } })), frame: drawnFrame(atEdge, {}, clear) }, 0.9884);
      const lastRow = pixels.subarray(-988 * 4);
      expect(pixels.length === 988 * 2560 * 4 && lastRow.every((value, i) => i % 4 !== 3 || value > 250), "the last row has no frame");
    }
    // At half the size, what is inside can start within a pixel. Photos that touch still leave no line.
    const within = placeWithin(startingFrame(kind, white), CANVAS), { inside } = placeOf(startingFrame(kind, white), CANVAS);
    const pixels = await drawn(await pictureOf({ gap: 0, margin: 0, background: { kind: "transparent" }, within: { ...within, corners: [0, 0] }, canvas: { width: inside.width, height: inside.height } }), 0.5);
    for (let y = Math.ceil(inside.y / 2) + 1; y < (inside.y + inside.height) / 2 - 2; y++) for (let x = Math.ceil(inside.x / 2) + 1; x < (inside.x + inside.width) / 2 - 2; x++)
      expect(pixels[(y * CANVAS.width / 2 + x) * 4 + 3]! > 90, `something shows between photos at ${x},${y}`);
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

/** Drawn as on the screen, in a view that jumps from the start of the collage to `from`. Returns whether anything is next to the collage. */
function screenAfterJump({ collage, photos: all, placements, angles }: SimplePicture, width: number, from: number): { pixels: Uint8ClampedArray; isClearOutside: boolean } {
  const scale = 2, height = CANVAS.height * scale, shown = Math.min(width, CANVAS.width * scale - from);
  const element = document.createElement("canvas");
  const renderer = createRenderer(element, { onRestored() {} });
  renderer.resize(width, height, 1);
  renderer.setCollage(collage, all.map((_, i) => `${i}`), placements, angles);
  for (const x of [0, from]) {
    renderer.setView({ scale, offsetX: -x, offsetY: 0 });
    renderer.draw();
  }
  const context = new OffscreenCanvas(width, height).getContext("2d")!;
  context.drawImage(element, 0, 0);
  renderer.dispose();
  const isClearOutside = shown === width || context.getImageData(shown, 0, width - shown, height).data.every((value) => value === 0);
  return { pixels: context.getImageData(0, 0, shown, height).data, isClearOutside };
}

// Firefox on a Mac left out shadows here when they were drawn with a scissor.
checks["shadows are all there on the screen after a jump to the side of the collage, and nothing next to it"] = async () => {
  const changes = { cornerRadius: 40, photoStyle: styles["a shadow"]! };
  for (const [name, picture] of Object.entries({ grid: await pictureOf({ ...changes, layout: { kind: "grid", columns: 3 } }), "by hand": await freeformPicture(changes) })) {
    const from = 2000, all = CANVAS.width * 2, width = all - from;
    const whole = screenAfterJump(picture, all, 0);
    const jumped = screenAfterJump(picture, 2048, from);
    expect(jumped.isClearOutside, `${name}: something is next to the collage`);
    const expected = new OffscreenCanvas(all, CANVAS.height * 2).getContext("2d")!;
    expected.putImageData(new ImageData(new Uint8ClampedArray(whole.pixels), all), 0, 0);
    const { count, most } = compare(jumped.pixels, expected.getImageData(from, 0, width, CANVAS.height * 2).data, 8);
    // In Firefox an edge can start one column later.
    expect(count <= (isChromium ? 0 : 2000), `${name}: ${count} pixels are off, most ${most}`);
  }
};
checks["is the same when the page draws for a worker without WebGL2"] = async () => {
  await loadTextFonts(mixedTexts);
  const pictures = [["shadows, frames and texts", { ...(await styledPicture()), texts: mixedTexts }] as const, ...await Promise.all(Object.entries(backgrounds).map(async ([name, background]) => [name, await onlyBackground(background)] as const))];
  const { collage, ...turned } = await freeformPicture({ background: backgrounds.mesh!, photoStyle: styles["a sharp shadow and a border"]! });
  for (const { name, adjustments } of photoFilters) pictures.push([name, { ...turned, collage: { ...collage, adjustments }, adjustments: ownAdjustments }]);
  for (const [name, picture] of pictures) {
    // See-through shadows can be rounded differently. In the other browsers a border can start one column later.
    const { count, most } = compare(await drawnWithPageTiles(picture, 1), await drawn(picture, 1), isChromium ? 0 : 2);
    expect(isChromium ? most <= 1 : count <= 500 && most <= 40, `${name} is off by ${most}, ${count} pixels`);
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
      for (const [tolerance, allowed] of [[6, (saved.length / 4) * 0.015], [EDGE, picture.collage.gap === 0 ? 2 * width : 150]] as const) {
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
  // In the color of the border above: the limits allow for how the edge of a line in it is smoothed.
  "two lines": { frame: { kind: "double", width: 12, color: [0.9, 0.1, 0.4, 0.7] } },
  "a shadow, a bar and a mat": { shadow: SHADOW, frame: { kind: "framed", width: 24, color: [0.7, 0.5, 0.2, 1] } },
  "film": { frame: { kind: "film", width: 26 } },
  "a shadow and the edge of a stamp": { shadow: SHADOW, frame: { kind: "stamp", width: 15 } },
  "a shadow and tape": { shadow: SHADOW, frame: { kind: "tape", width: 14, color: [0.9, 0.8, 0.4, 1] } },
  "a shadow and magnets in several colors": { shadow: SHADOW, frame: { kind: "magnet", width: 14 } },
  "a shadow and torn paper": { shadow: SHADOW, frame: { kind: "torn", width: 14 } },
};
/** Some photos have their own colors, and one keeps its original ones. */
/** With a vignette and grain. */
const film = photoFilters.find(({ id }) => id === "matinee")!.adjustments;
const ownAdjustments: readonly (PhotoAdjustments | undefined)[] = [undefined, { ...noAdjustments, saturation: -100 }, undefined, { ...noAdjustments, warmth: -80, brightness: 30 }, noAdjustments];
/**
 * How far each saved pixel is outside the colors that the preview has in and around it. Without the first and the last row: the edge that a pixel
 * there belongs to can be right outside the picture, and Safari smooths the edges of turned photos one pixel further in.
 */
function compareAround(saved: Uint8ClampedArray, shown: Uint8ClampedArray, width: number, tolerance: number): { count: number; most: number; at: number } {
  const result = { count: 0, most: 0, at: -1 };
  for (let i = width * 4; i < saved.length - width * 4; i += 4) {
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
        const [saved, shown] = [premultiplied(await drawn(picture, scale, { bandPixels: width * rows })), premultiplied(await preview(picture, scale))];
        const where = ({ count, most, at }: ReturnType<typeof compare>) =>
          `corners ${cornerRadius}, gap ${gap}, at ${scale}: ${count} pixels are off, most ${most} at ${at % width},${Math.floor(at / width)}`;
        const colors = compare(saved, shown, 6);
        expect(colors.count <= (saved.length / 4) * 0.015, where(colors));
        // Chromium smooths edges a little differently, but nothing may be brighter or darker than what is around it. Under
        // the smoothed edge of a see-through photo in a border, that border is a little stronger than on screen.
        const around = compareAround(saved, shown, width, 6);
        expect(around.count <= (isChromium ? 0.3 : 0.4) * width && around.most <= 40, where(around));
      }
    };

for (const layout of ["Grid", "Freeform"])
  checks[`looks like the preview: ${layout} with adjusted colors`] = async () => {
    for (const [adjustments, photoStyle, cornerRadius, gap, scale, rows] of [
      [film, undefined, 0, 13.3, 1, 301],
      [{ ...noAdjustments, brightness: 60, contrast: -70, saturation: 50, warmth: 90, fade: 40 }, styles["a shadow and paper"], 30, 13.3, 0.5, 400],
      [{ ...photoFilters.find(({ id }) => id === "nightfall")!.adjustments, brightness: -40, contrast: 90, saturation: 100, warmth: -50 }, styles["a sharp shadow and a border"], 0, 0, 2, 700],
      [undefined, undefined, 20, 13.3, 1, 500],
    ] as const) {
      const changes: Partial<Collage> = { cornerRadius, gap, ...(adjustments ? { adjustments } : {}), ...(photoStyle ? { photoStyle } : {}) };
      const picture = { ...(layout === "Grid" ? await pictureOf({ ...changes, layout: { kind: "grid", columns: 3 } }) : await freeformPicture(changes)), adjustments: ownAdjustments, crops: scale === 1 ? [] : chosenCrops };
      const { width } = pictureSize(picture.collage, scale);
      const [saved, shown] = [premultiplied(await drawn(picture, scale, { bandPixels: width * rows })), premultiplied(await preview(picture, scale))];
      const where = ({ count, most, at }: ReturnType<typeof compare>) => `at ${scale}, corners ${cornerRadius}: ${count} pixels are off, most ${most} at ${at % width},${Math.floor(at / width)}`;
      const colors = compare(saved, shown, 8);
      // At half size, a right picture in a grid has 0.78%.
      expect(colors.count <= (saved.length / 4) * (layout === "Grid" && scale === 0.5 ? 0.015 : 0.008), where(colors));
      const around = compareAround(saved, shown, width, 8);
      // Enlarged twice, strong colors make the small differences at edges larger: about three times as many pixels as without them.
      expect(around.count <= (scale === 2 ? 0.8 : 0.3) * width && around.most <= 60, where(around));
    }
  };
const blueAndGold = [[0.18, 0.48, 1, 1], [1, 0.71, 0.18, 1]] as const;
checks["looks like the preview: effects on turned, cropped and framed photos"] = async () => {
  for (const { id: effect } of photoEffects) for (const effectColors of effectColorCounts[effect] ? [undefined, blueAndGold.slice(0, effectColorCounts[effect])] : [undefined]) for (const [scale, photoStyle] of [[1, undefined], [2, styles["a print"]]] as const) {
    const adjustments = { ...noAdjustments, warmth: 20, effect };
    const picture = { ...(await freeformPicture({ cornerRadius: 0, adjustments, ...(photoStyle ? { photoStyle } : {}) })), crops: chosenCrops };
    const effects = await Promise.all(picture.photos.map(async ({ file }, i) => ({ ...effectOf(adjustments, undefined, idOf(i))!, sample: sampleOf(await create(file)) })));
    const { width } = pictureSize(picture.collage, scale);
    const [saved, shown] = [premultiplied(await drawn({ ...picture, effects }, scale, { bandPixels: width * 301 })), premultiplied(await preview({ ...picture, effects }, scale))];
    const colors = compare(saved, shown, 8);
    expect(colors.count <= (saved.length / 4) * 0.015, `${effect} at ${scale}: ${colors.count} pixels are off, most ${colors.most} at ${colors.at % width},${Math.floor(colors.at / width)}`);
    const { count } = compare(saved, premultiplied(await drawn(picture, scale)), 8);
    expect(count > saved.length / 4 * 0.02, `${effect}: only ${count} pixels changed`);
  }
};
checks["adjusted colors are the same whatever the height of the bands"] = async () => {
  const picture = await pictureOf({ gap: 0, adjustments: film });
  const whole = await drawn(picture, 1);
  for (const rows of [64, 101, 400]) {
    // Rounded by place, so a wrong place shows as many pixels that are one step off.
    const { count, most } = compare(await drawn(picture, 1, { bandPixels: 1200 * rows }), whole, 0);
    expect(count <= (whole.length / 4) * 0.01 && most <= 2, `bands of ${rows} rows: ${count} of ${whole.length / 4} pixels differ, most ${most}`);
  }
};
checks["adjusted colors and effects are the same from several workers, also when those fail"] = async () => {
  const plain = await freeformPicture({ cornerRadius: 20, adjustments: film });
  // Another effect for each photo.
  const effects = await Promise.all(plain.photos.map(async ({ file }, i) => ({ ...effectOf({ ...noAdjustments, effect: photoEffects[i % photoEffects.length]!.id }, undefined, idOf(i))!, sample: sampleOf(await create(file)) })));
  const picture = { ...plain, adjustments: ownAdjustments, effects };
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
    const [saved, shown] = [premultiplied(await drawn(picture, 1, { bandPixels: 1200 * 333 })), premultiplied(await preview(picture, 1))];
    const { count, most, at } = compareAround(saved, shown, 1200, 4);
    expect(count <= 100 && most <= 40, `${count} pixels are off, most ${most} at ${at % 1200},${Math.floor(at / 1200)}`);
  };
checks["shadows and frames are the same whatever the height of the bands"] = async () => {
  const picture = await freeformPicture({ photoStyle: styles["a shadow and paper"]!, cornerRadius: 30 });
  const whole = await drawn(picture, 1);
  for (const rows of [64, 101, 400]) {
    const { count, most, at } = compare(await drawn(picture, 1, { bandPixels: 1200 * rows }), whole, 1);
    expect(count <= 2000 && most <= (isChromium ? 24 : EDGE), `bands of ${rows} rows: ${count} pixels differ, most ${most} at ${at % 1200},${Math.floor(at / 1200)}`);
  }
};
checks["shadows and frames stay with their photos when the sides of the file are rounded"] = async () => {
  // 500.5 x 166.5 becomes 501 x 167, so the sides have different scales. The last row is left out: the file fills it, and the screen fades it.
  for (const [name, photoStyle] of Object.entries(styles)) {
    const picture = { ...(await freeformPicture({ canvas: { width: 1001, height: 333 }, photoStyle, cornerRadius: 10 })), crops: chosenCrops };
    const [saved, shown] = [await drawn(picture, 0.5), await preview(picture, 0.5)].map((pixels) => premultiplied(pixels).subarray(0, 166 * 501 * 4)) as [Uint8ClampedArray, Uint8ClampedArray];
    const { count, most, at } = compare(saved, shown, isChromium ? 30 : EDGE);
    expect(count <= 60, `${name}: ${count} pixels are far off, most ${most} at ${at % 501},${Math.floor(at / 501)}`);
  }
};
checks["a shadow goes on in a band that its photo doesn't reach"] = async () => {
  // Rows 128 to 192 hold the lower photo and only the shadow of the upper one.
  const [opaque] = await photos;
  const collage: Collage = { canvas: { width: 200, height: 256 }, layout: { kind: "grid", columns: 1 }, margin: 0, gap: 1, cornerRadius: 0, background: [1, 1, 1, 1], photoStyle: { shadow: { strength: 0.8, softness: 40, distance: 8 } } };
  const picture = { collage, photos: [opaque!, opaque!], placements: Float32Array.of(10, 10, 180, 230, 40, 20, 120, 106) };
  const [banded, whole] = [await drawn(picture, 1, { bandPixels: 200 * 64 }), await drawn(picture, 1)];
  const { count, most } = compare(banded, whole, 1);
  expect(count === 0, `${count} pixels differ, most ${most}`);
  const greenAt = (y: number) => whole[(y * 200 + 100) * 4 + 1]!;
  expect(greenAt(130) < greenAt(165) * 0.6, `no shadow at row 130: ${greenAt(130)}, below it ${greenAt(165)}`);
};
for (const [name, photoStyle] of [["no frame", {}], ["a shadow", { shadow: SHADOW }], ["a border", styles["a sharp shadow and a border"]!], ["paper", styles["a shadow and paper"]!]] as const)
  checks[`saves strips under photos as the screen shows them, and nothing of their color anywhere else: ${name}`] = async () => {
    for (const [cornerRadius, gap, isTurned] of [[0, 0, false], [30, 13.3, true]] as const) {
      const changes = { photoStyle, cornerRadius, gap };
      const plain = isTurned ? await freeformPicture(changes) : await pictureOf(changes);
      const withStrips = (heights: Float32Array) => ({ ...plain, collage: { ...plain.collage, captionStrips: { heights, sizes: heights, color: [0, 1, 0, 1] as const } } });
      const where = `corners ${cornerRadius}, gap ${gap}`;
      const some = withStrips(Float32Array.from(plain.photos, (_, i) => (i % 3 === 0 ? 0 : plain.placements[i * 4 + 3]! * 0.2)));
      const [saved, shown] = [await drawn(some, 1), await preview(some, 1)];
      const { count, most, at } = compare(premultiplied(saved), premultiplied(shown), 24);
      expect(count <= (saved.length / 4) * 0.004, `${where}: ${count} pixels are off, most ${most} at ${at % CANVAS.width},${Math.floor(at / CANVAS.width)}`);
      // Where no photo has one, a line in its color would be seen around all photos.
      const none = withStrips(new Float32Array(plain.photos.length));
      for (const [what, draw] of [["saved", drawn], ["shown", preview]] as const) {
        const { count, most } = compare(premultiplied(await draw(none, 1)), premultiplied(await draw(plain, 1)), 6);
        expect(count <= (saved.length / 4) * 0.0005, `${where}: without strips ${count} pixels are ${what} otherwise, most ${most}`);
      }
    }
  };

for (const kind of frameKinds)
  checks[`saves captions under photos with every letter on the paper of the frame: ${kind}`] = async () => {
    const [short, long, tooLong] = ["Joy by the quay", "Two weeks by the sea with everyone we love", "Two weeks by the sea with everyone we love, and the dog, and the cat, and maybe you"];
    await loadTextFonts([{ words: `${short}${tooLong}…`, font: "montserrat" }]);
    const placements = Float32Array.of(20, 20, 360, 400, 400, 20, 360, 260, 400, 300, 140, 180, 560, 300, 180, 120, 780, 20, 400, 400, 20, 440, 240, 340, 280, 500, 300, 280, 780, 440, 90, 120);
    const count = placements.length / 4;
    const [one] = await photos;
    const GREEN = [0, 1, 0, 1] as const;
    for (const width of [startingWidths[kind] * 1.2, 1000]) {
      for (const captions of [[short, long], [long, tooLong], [tooLong, short]]) {
        const frame = { kind, width, color: [0.6, 0.1, 0.1, 1] } as PhotoFrame;
        const collage: Collage = { canvas: { width: 1200, height: 800 }, layout: { kind: "grid", columns: 2 }, margin: 0, gap: 0, cornerRadius: 0, background: GREEN, photoStyle: { frame } };
        const written = { collage, placements, photos: Array.from({ length: count }, () => one!), captions: Array.from({ length: count }, (_, i) => captions[i % 2]), hasOneSize: true, captionFont: "montserrat" as const };
        const strips = captionStrips({ ...written, angles: undefined, captionSides: [], faces: [] });
        const placed = placeCaptions({ ...written, collage: { ...collage, captionStrips: strips }, angles: undefined, captionSides: [], faces: [] });
        const isWritten = Float32Array.from(strips.heights, (height) => (height > 0 ? 1 : 0));
        expect(isWritten[0] === 1 && isWritten[4] === 1 && placed.some(({ lines }) => lines.length === 2), `at ${width}: no two lines, or no strip`);
        const picture = { ...written, collage: { ...collage, captionStrips: strips }, captions: written.captions.map((words, i) => (isWritten[i] ? words : undefined)) };
        const [all, bare] = [await drawn(picture, 1), await drawn({ ...picture, captions: [] }, 1)];
        const paper = frameMaterial(frame, GREEN).color;
        let [letters, off, at] = [0, 0, -1];
        for (let i = 0; i < all.length; i += 4) {
          if ([0, 1, 2].every((c) => Math.abs(all[i + c]! - bare[i + c]!) < 24)) continue;
          letters++;
          // The letter, and a pixel around it.
          for (const near of [i, i - 4, i + 4, i - 4800, i + 4800]) if ([0, 1, 2].some((c) => Math.abs(bare[near + c]! - paper[c]! * 255) > 45)) [off, at] = [off + 1, i / 4];
        }
        expect(letters > 500 && off === 0, `at ${width}: ${off} of ${letters} pixels of letters aren't on paper, one at ${at % 1200},${Math.floor(at / 1200)}`);
      }
    }
  };

checks["saves a photo with its strip, then the caption, the stickers and the texts over each other, in any bands"] = async () => {
  const collage: Collage = { canvas: { width: 600, height: 400 }, layout: { kind: "grid", columns: 2 }, margin: 0, gap: 20, cornerRadius: 0, background: [0, 1, 0, 1], captionStrips: { heights: Float32Array.of(80, 80), sizes: Float32Array.of(20, 20), color: [0, 1, 0, 1] } };
  const captioned = { collage, photos: (await photos).slice(0, 2), placements: Float32Array.of(0, 0, 290, 400, 310, 0, 290, 400), captions: ["WWWWWWWW", "WWWWWWWW"], hasOneSize: true };
  const heart = { id: "s", drawing: "heart", x: 145 / 600, y: 350 / 400, size: 0.2, angle: 0, color: [1, 0, 0, 1] } as const;
  const text = { ...mixedTexts[0]!, words: "I", x: heart.x, y: heart.y, width: 0.05, size: 0.05, angle: 0, color: [0, 0, 1, 1], backing: { kind: "box", color: [0, 0, 1, 1] } } as const;
  await loadTextFonts([text, { words: "W", font: "montserrat" }]);
  const [plain, all, inBands] = [await drawn(captioned, 1), await drawn({ ...captioned, stickers: [heart], texts: [text] }, 1), await drawn({ ...captioned, stickers: [heart], texts: [text] }, 1, { bandPixels: 600 * 90 })];
  const colorAt = (data: Uint8ClampedArray, x: number, y: number) => data.slice((y * 600 + x) * 4, (y * 600 + x) * 4 + 3).join();
  const lettersIn = (data: Uint8ClampedArray, from: number, to: number) => {
    let count = 0;
    for (let y = 325; y < 375; y++) for (let x = from; x < to; x++) if (data[(y * 600 + x) * 4 + 1]! < 80 && data[(y * 600 + x) * 4]! < 80 && data[(y * 600 + x) * 4 + 2]! < 80) count++;
    return count;
  };
  expect(lettersIn(plain, 115, 175) > 50 && lettersIn(all, 115, 175) < 5, `under the heart are ${lettersIn(all, 115, 175)} pixels of ${lettersIn(plain, 115, 175)}`);
  expect(colorAt(all, 145, 350) === "0,0,255" && colorAt(all, 118, 335) === "255,0,0" && colorAt(all, 5, 395) === "0,255,0", `text ${colorAt(all, 145, 350)}, sticker ${colorAt(all, 118, 335)}, strip ${colorAt(all, 5, 395)}`);
  expect(lettersIn(plain, 310, 600) > 100 && lettersIn(all, 310, 600) === lettersIn(plain, 310, 600), "the other caption changes");
  const { count } = compare(premultiplied(all), premultiplied(inBands), 24);
  expect(count < 60, `${count} pixels are otherwise in bands`);
};

checks["shadows and frames that don't show change nothing"] = async () => {
  for (const make of [pictureOf, freeformPicture]) {
    const plain = await drawn(await make({ cornerRadius: 20 }), 1);
    const hidden = await drawn(await make({ cornerRadius: 20, photoStyle: { shadow: { ...SHADOW, strength: 0 }, frame: { kind: "print", width: 0 } } }), 1);
    expect(compare(plain, hidden, 0).count === 0, "the pixels differ");
  }
};
checks["photos that can't be read are drawn from the kept files, and only those without one are named"] = async () => {
  const picture = await pictureOf({});
  const broken = (count: number) => ({ ...picture, photos: picture.photos.map((photo, i) => (i < 2 ? { ...photo, file: new File(["not a photo"], `${i}.jpg`), kept: i < count ? photo.file : undefined } : photo)) });
  expect(compare(await drawn(picture, 1), await drawn(broken(2), 1), 0).count === 0, "the pixels differ");
  const error = await drawn(broken(1), 1).catch((reason: unknown) => reason);
  expect(error instanceof UnreadablePhotos && `${error.names}` === "1.jpg", `it ended with ${error}`);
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
    expect(off <= (saved.length / 4) * (isChromium ? 0.015 : 0.03), `${off} pixels are off, most ${most}`);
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

window.checkNames = () => Object.keys(checks);
/** In minutes. Without a graphics card, Firefox takes long, and one check that never ends would hold up all others. */
const LONGEST_CHECK = 5;
window.runCheck = async (name) => {
  let timer = 0;
  const tooLong = new Promise<string>((resolve) => (timer = window.setTimeout(() => resolve(`no end after ${LONGEST_CHECK} minutes`), LONGEST_CHECK * 60_000)));
  const problem = await Promise.race([checks[name]!().then(() => "", (error: unknown) => String(error)), tooLong]);
  clearTimeout(timer);
  return { name, problem };
};
/** On a plain color, which needs no graphics card by itself. */
const styledPicture = async () => ({ ...(await freeformPicture({ cornerRadius: 20, photoStyle: styles["a shadow and paper"]!, adjustments: photoFilters[4]!.adjustments })), crops: chosenCrops });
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
