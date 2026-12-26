import { createRenderer, THUMBNAIL_SIZE } from "@quilto/renderer";
import type { Renderer } from "@quilto/renderer";
import { wholeCanvas } from "@quilto/engine";
import { drawCaptions, placeCaptions } from "./captions.ts";
import { drawFrameAround, openCollage, viewIn } from "./collage-frame.ts";
import { shadeCanvas } from "./light-and-shadow.ts";
import { openPictureParts } from "./opened-parts.ts";
import type { PictureParts } from "./opened-parts.ts";
import { sampleOf } from "./photo-sample.ts";
import { drawnScale } from "./picture-background.ts";
import { copyForGraphicsCard } from "./picture-copy.ts";
import { decode, whenSilent } from "./picture-drawing.ts";
import { GraphicsStopped, problemOf, UnreadablePhotos } from "./picture-problem.ts";
import type { PictureProblem } from "./picture-problem.ts";
import { chosenIn } from "./picture.ts";
import type { PhotoToDraw, Picture, PictureSize } from "./picture.ts";
import { savingMemory } from "./saving-memory.ts";
import { smallerBy } from "./smaller-decoding.ts";
import { drawStickers } from "./sticker-drawing.ts";
import { drawTexts } from "./text-drawing.ts";
import { createVideoEncoding, videoConfig } from "./video-encoding.ts";
import type { VideoKind } from "./video-encoding.ts";
import { movement } from "./video-looks.ts";
import type { VideoStill } from "./video-looks.ts";

export interface VideoRequest {
  readonly picture: Picture;
  readonly seconds: number;
  /** The best first. The next one is for when that would take too long. */
  readonly kinds: readonly VideoKind[];
  readonly memory: keyof typeof savingMemory;
  readonly parts: PictureParts;
}

export type VideoNews =
  /** 0 to 1, and how long the rest takes, once that can be told. */
  | { readonly progress: number; readonly secondsLeft?: number; readonly kind?: VideoKind }
  | { readonly file: Blob }
  | { readonly problem: PictureProblem }
  /** As in `PictureNews`. */
  | { readonly silentAt: number };

/** Above this, the next smaller kind is made instead. */
const LONGEST_SECONDS = 90;
/** Before that, nobody can tell how long it takes: the first ones take longer, because the graphics get ready. */
const PICTURES_TO_MEASURE = 12;
/** Of the progress, for reading the photos. */
const READING_SHARE = 0.2;
const NEWS_EVERY_MS = 250;
/** Without one, browsers need up to two seconds to stop the worker after Cancel. */
const BREAK_MS = 50;

const tell = (news: VideoNews) => postMessage(news);

/** Each worker makes one video, so all its memory goes away with it. */
addEventListener("message", async ({ data }: MessageEvent<VideoRequest>) => {
  whenSilent((file) => {
    const silentAt = chosenIn(data.picture).indexOf(file);
    if (silentAt >= 0) tell({ silentAt });
  });
  try {
    tell({ file: await makeVideo(data) });
  } catch (error) {
    console.warn("The video was not made:", error);
    tell({ problem: problemOf(error) });
  }
}, { once: true });

async function makeVideo({ picture, seconds, kinds, memory, parts }: VideoRequest): Promise<Blob> {
  await openPictureParts(picture, parts);
  tell({ progress: 0 });
  const drawing = await openDrawing(picture, kinds[0]!, memory, parts);
  try {
    for (const [i, kind] of kinds.entries()) {
      const config = await videoConfig(kind);
      if (!config) continue;
      const video = await encode(picture, drawing, kind, config, seconds, i + 1 === kinds.length ? Infinity : LONGEST_SECONDS);
      if (video) return video;
    }
    throw new Error("The browser can't make this video");
  } finally {
    drawing.dispose();
  }
}

/** Nothing when it would take more than `mostSeconds`. */
async function encode(picture: Picture, drawing: Drawing, kind: VideoKind, config: VideoEncoderConfig, seconds: number, mostSeconds: number): Promise<Blob | undefined> {
  drawing.resize(kind);
  const encoding = createVideoEncoding(config, kind);
  try {
    const at = movement({ canvas: picture.collage.canvas, placements: picture.placements, angles: picture.angles, seconds, hasTexts: drawing.hasTexts });
    const count = seconds * kind.picturesPerSecond;
    let [toldAt, brokeAt] = [0, performance.now()];
    const doneAt: number[] = [];
    let wholeBefore = 1;
    for (let i = 0; i < count; i++) {
      // The last picture is the finished collage, and also what is seen when a player stops there.
      const still = at(i / kind.picturesPerSecond);
      await encoding.add(drawing.draw(still), still.whole === 0 && wholeBefore > 0); // Else the finished collage would show faintly for a while.
      wholeBefore = still.whole;
      const now = performance.now();
      if (still.whole < 1) doneAt.push(now); // The finished collage at the beginning takes hardly any time.
      const last = doneAt.length - 1, half = last >> 1; // Only the later half counts.
      const secondsLeft = doneAt.length >= PICTURES_TO_MEASURE ? ((now - doneAt[half]!) / (last - half) / 1000) * (count - i - 1) : undefined;
      if (doneAt.length === PICTURES_TO_MEASURE && secondsLeft! > mostSeconds) return undefined;
      if (now - toldAt > NEWS_EVERY_MS) {
        toldAt = now;
        tell({ progress: READING_SHARE + (1 - READING_SHARE) * (i / count), kind, ...(secondsLeft !== undefined && { secondsLeft }) });
      }
      if (now - brokeAt > BREAK_MS) {
        await new Promise((resolve) => setTimeout(resolve)); // The browser also says only now that the graphics stopped.
        brokeAt = performance.now();
        drawing.check();
      }
    }
    const file = await encoding.finish();
    drawing.check();
    return file;
  } finally {
    encoding.stop();
  }
}

interface Drawing {
  readonly hasTexts: boolean;
  resize(size: PictureSize): void;
  /** Opaque RGBA pixels. */
  draw(still: VideoStill): Uint8ClampedArray;
  /** Throws if the graphics stopped at any time, because parts can be empty then. */
  check(): void;
  dispose(): void;
}

/** Draws with the screen's renderer, which has all photos on the graphics card. `size` is the largest that will be asked for. */
async function openDrawing(picture: Picture, size: PictureSize, memory: keyof typeof savingMemory, { shade, fontFiles: _fonts, stickersUrl: _stickers, patternsUrl: _patterns, ...otherParts }: PictureParts): Promise<Drawing> {
  const { collage, photos, placements, angles, crops, adjustments, matches, effects, tints, backgroundPhoto } = picture;
  mustBeEmpty(otherParts);
  mustBeEmpty(notDrawnYet(picture));
  const { background, canvas } = collage;
  const element = new OffscreenCanvas(size.width, size.height);
  let hasStopped = false;
  element.addEventListener("webglcontextlost", () => {
    hasStopped = true;
  });
  const renderer = createRenderer(element, { onRestored() {} });
  const ids = picture.photoIds;
  const check = () => {
    if (hasStopped) throw new GraphicsStopped("The graphics card stopped while the video was made");
  };
  const { mostDecodedPixels, readsSmaller } = savingMemory[memory];
  const read = async (photo: PhotoToDraw, timesSmaller: number) => {
    const bitmap = await decode({ photo, by: readsSmaller || timesSmaller > 2 ? smallerBy(photo, timesSmaller, mostDecodedPixels) : 1 });
    if (!bitmap) throw new UnreadablePhotos([photo.file.name]);
    return bitmap;
  };
  await giveThumbnails();
  renderer.setCollage(collage, ids, placements, angles, crops, undefined, adjustments, tints, matches);
  if (backgroundPhoto && typeof background === "object" && "kind" in background && (background.kind === "photo" || background.kind === "image")) {
    const { width, height } = backgroundPhoto;
    const timesSmaller = Math.max(1, Math.min(width / size.width, height / size.height) / 1.5);
    const bitmap = await read(backgroundPhoto, timesSmaller);
    const copy = shrunk(bitmap, 1 / timesSmaller);
    renderer.setBackgroundPicture({ request: renderer.requestBackgroundPicture(), kind: background.kind, id: background.kind === "photo" ? background.photoId : background.imageId, bitmap: copy, width, height });
    copy.close();
  }
  renderer.resize(size.width, size.height, 1);
  renderer.setView(viewFor(picture, size, 1.05));
  await giveSharperCopies();
  if ("kind" in background && background.kind === "glow") await renderer.prepareGlow();
  await renderer.preparePattern();
  check();

  const flat = new OffscreenCanvas(size.width, size.height);
  const context = flat.getContext("2d", { alpha: false, willReadFrequently: true });
  if (!context) throw new RangeError("No memory for the canvas");
  const captions = placeCaptions(picture);
  const hasTexts = captions.length > 0 || picture.stickers.length > 0 || picture.texts.length > 0;
  let above: OffscreenCanvas | undefined;
  /** With a frame around the collage: what is outside of it, and the frame. Both stand still. */
  let around: OffscreenCanvas | undefined, frame: OffscreenCanvas | undefined;
  /** Light and shadow, to be laid over everything: half gray changes nothing, darker multiplies and lighter adds light. */
  let light: OffscreenCanvas | undefined;
  /** The finished collage, from the first picture on. */
  let whole: OffscreenCanvas | undefined;
  let now = size;
  const drawAt = (still: VideoStill) => {
    renderer.setView(viewFor(picture, now, still.zoom));
    renderer.setCollage(collage, ids, still.placements, still.angles, crops, undefined, adjustments, tints, matches);
    renderer.draw();
    context.globalAlpha = 1;
    context.fillStyle = "white"; // Below a see-through background, as in a JPEG.
    context.fillRect(0, 0, now.width, now.height);
    if (around) context.drawImage(around, 0, 0);
    const closeCollage = openCollage(context, collage, viewIn(collage, now));
    context.drawImage(element, 0, 0);
    context.globalAlpha = still.textOpacity;
    if (above && still.textOpacity > 0) context.drawImage(above, 0, 0);
    context.globalAlpha = 1;
    closeCollage();
    if (frame) context.drawImage(frame, 0, 0);
    if (!light) return;
    context.globalCompositeOperation = "hard-light";
    context.drawImage(light, 0, 0);
    context.globalCompositeOperation = "source-over";
  };
  return {
    hasTexts,
    resize(size) {
      now = size;
      whole = undefined;
      for (const one of [element, flat]) [one.width, one.height] = [size.width, size.height];
      renderer.resize(size.width, size.height, 1);
      const view = viewIn(collage, size);
      if (picture.frame) {
        renderer.setView(viewFor(picture, size, 1));
        renderer.setCollage(collage, [], new Float32Array());
        renderer.draw();
        const outside = layerOf(size), onTop = layerOf(size);
        outside.drawImage(element, 0, 0);
        drawFrameAround(onTop, picture.frame, collage, view);
        [around, frame] = [outside.canvas, onTop.canvas];
      }
      if (shade) {
        const context = layerOf(size);
        context.fillStyle = "rgb(128 128 128)";
        context.fillRect(0, 0, size.width, size.height);
        shadeCanvas(context, shade);
        light = context.canvas;
      }
      if (!hasTexts) return;
      const context = layerOf(size);
      above = context.canvas;
      drawCaptions(context, captions, picture.captionFont, view);
      drawStickers(context, picture.stickers, canvas, view);
      drawTexts(context, picture.texts, canvas, view);
    },
    draw(still) {
      if (still.whole < 1 || !whole) drawAt(still.whole < 1 ? still : { ...still, placements: picture.placements, angles: picture.angles ?? new Float32Array(photos.length), zoom: 1, textOpacity: 1 });
      if (!whole) {
        whole = new OffscreenCanvas(now.width, now.height);
        whole.getContext("2d", { alpha: false, willReadFrequently: true })!.drawImage(flat, 0, 0);
      } else if (still.whole > 0) {
        context.globalAlpha = still.whole;
        context.drawImage(whole, 0, 0);
      }
      return context.getImageData(0, 0, now.width, now.height).data;
    },
    check,
    dispose() {
      renderer.dispose();
      element.getContext("webgl2")?.getExtension("WEBGL_lose_context")?.loseContext(); // Frees its memory now.
    },
  };

  async function giveThumbnails(): Promise<void> {
    const placesOf = new Map<string, number>();
    ids.forEach((id, i) => placesOf.has(id) || placesOf.set(id, i)); // A photomosaic has photos more than once.
    let done = 0;
    for (const [id, i] of placesOf) {
      const photo = photos[i]!;
      const bitmap = await read(photo, Math.max(1, Math.max(photo.width, photo.height) / THUMBNAIL_SIZE));
      const small = shrunk(bitmap, THUMBNAIL_SIZE / Math.max(bitmap.width, bitmap.height));
      const hasRoom = renderer.setThumbnail(id, small, photo, effects?.[i]?.sample ?? sampleOf(small));
      small.close();
      if (!hasRoom) throw new RangeError("No graphics memory for the photos");
      tell({ progress: (READING_SHARE / 2) * (++done / placesOf.size) });
    }
  }

  async function giveSharperCopies(): Promise<void> {
    const photoAt = new Map(ids.map((id, i) => [id, photos[i]!]));
    let done = 0;
    for (let missing = renderer.updateSharperCopies(); missing.length > 0; missing = renderer.updateSharperCopies()) {
      const all = done + missing.length;
      for (const copy of missing) {
        const photo = photoAt.get(copy.photoId)!;
        const bitmap = await read(photo, Math.min(copy.width / copy.copyWidth, copy.height / copy.copyHeight));
        const by = photo.width / bitmap.width;
        const part = copyForGraphicsCard(bitmap, { x: copy.x / by, y: copy.y / by, width: copy.width / by, height: copy.height / by }, copy.copyWidth, copy.copyHeight);
        bitmap.close();
        while (renderer.setSharperCopy(copy, part));
        part.close();
        check();
        tell({ progress: READING_SHARE / 2 + (READING_SHARE / 2) * (++done / all) });
      }
    }
  }
}

/** What `openDrawing` doesn't know of. Whatever is new in a picture has to be drawn in a video too, and is then named here. */
const notDrawnYet = ({
  collage: _1, frame: _2, light: _3, photos: _4, photoIds: _5, placements: _6, crops: _7, backgroundPhoto: _8, angles: _9, adjustments: _10, matches: _20, effects: _11, tints: _12, texts: _13, stickers: _14,
  captions: _15, captionFont: _16, hasOneSize: _17, captionSize: _21, captionSides: _18, faces: _19, ...others
}: Picture) => others;

/** Checked with the types only. */
const mustBeEmpty = (_: Record<string, never>) => {};

function layerOf({ width, height }: PictureSize): OffscreenCanvasRenderingContext2D {
  const context = new OffscreenCanvas(width, height).getContext("2d", { willReadFrequently: true });
  if (!context) throw new RangeError("No memory for the canvas");
  return context;
}

/** Closes the original. Never larger than that. */
function shrunk(original: ImageBitmap, scale: number): ImageBitmap {
  const sideOf = (side: number) => Math.max(1, Math.round(side * Math.min(1, scale)));
  try {
    return copyForGraphicsCard(original, { x: 0, y: 0, width: original.width, height: original.height }, sideOf(original.width), sideOf(original.height));
  } finally {
    original.close();
  }
}

/** The collage fills the picture, or its place in the frame, also where rounding made that a little wider or higher. */
function viewFor({ collage }: Picture, size: PictureSize, zoom: number): Parameters<Renderer["setView"]>[0] {
  const { canvas, within } = collage, whole = wholeCanvas(collage);
  const scale = drawnScale(collage, size);
  return {
    scale: scale * zoom,
    offsetX: (size.width - whole.width * scale) / 2 + ((within?.x ?? 0) + (canvas.width * (1 - zoom)) / 2) * scale,
    offsetY: (size.height - whole.height * scale) / 2 + ((within?.y ?? 0) + (canvas.height * (1 - zoom)) / 2) * scale,
  };
}
