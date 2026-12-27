import { FLOATS_PER_TINT, wholeCanvas } from "@quilto/engine";
import { createRenderer, THUMBNAIL_SIZE } from "@quilto/renderer";
import { openPictureParts } from "./opened-parts.ts";
import type { PictureParts } from "./opened-parts.ts";
import { sampleOf } from "./photo-sample.ts";
import { copyForGraphicsCard } from "./picture-copy.ts";
import { decode, whenSilent } from "./picture-drawing.ts";
import { GraphicsStopped, problemOf, UnreadablePhotos } from "./picture-problem.ts";
import type { PictureProblem } from "./picture-problem.ts";
import { chosenIn } from "./picture.ts";
import type { PhotoToDraw, Picture, PictureSize } from "./picture.ts";
import { savingMemory } from "./saving-memory.ts";
import { smallerBy } from "./smaller-decoding.ts";
import { createVideoEncoding, videoConfig } from "./video-encoding.ts";
import type { VideoKind } from "./video-encoding.ts";
import { collageAt, createVideoPictures, FIRST_ZOOM, inDrawingOrder, movingCollage, numbersInDrawingOrder, viewFor } from "./video-frame.ts";
import type { VideoPictures } from "./video-frame.ts";
import { CLOSEST_AT, movement } from "./video-looks.ts";
import type { VideoLook, VideoStill } from "./video-looks.ts";

export interface VideoRequest {
  readonly picture: Picture;
  readonly look: VideoLook;
  readonly seconds: number;
  /** The best first. The next one is for when that would take too long. */
  readonly kinds: readonly VideoKind[];
  readonly memory: keyof typeof savingMemory;
  readonly parts: PictureParts;
}

export type VideoNews =
  /** 0 to 1, and how long the rest takes, once that can be told. */
  | { readonly progress: number; readonly secondsLeft?: number; readonly kind?: VideoKind }
  /** Something took its time and is done. */
  | { readonly isGoingOn: true }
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

const T: Record<string, number> = (globalThis as any).T = {};
const t = (name: string, from: number) => { const now = performance.now(); T[name] = (T[name] ?? 0) + now - from; return now; };
const tell = (news: VideoNews) => postMessage(news);

let toldGoingOnAt = 0;
/** Only after something that can't go on for ever: without this, the page ends the video after a while. */
function tellGoingOn(): void {
  if (performance.now() - toldGoingOnAt < NEWS_EVERY_MS) return;
  toldGoingOnAt = performance.now();
  tell({ isGoingOn: true });
}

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

async function makeVideo({ picture, look, seconds, kinds, memory, parts }: VideoRequest): Promise<Blob> {
  const begun = performance.now(); let at0 = begun;
  await openPictureParts(picture, parts); at0 = t("parts", at0);
  tell({ progress: 0 });
  const at = movement(look, movingCollage(picture, seconds));
  const drawing = await openDrawing(picture, kinds[0]!, memory, parts, at(CLOSEST_AT).zoom); at0 = t("reading photos", at0);
  try {
    for (const [i, kind] of kinds.entries()) {
      const config = await videoConfig(kind);
      if (!config) continue;
      const video = await encode(at, drawing, kind, config, seconds, i + 1 === kinds.length ? Infinity : LONGEST_SECONDS);
      if (video) { t("ALL", begun); console.log("TIMES " + JSON.stringify({ ...T, pictures: seconds * kind.picturesPerSecond, size: `${kind.width}x${kind.height}` })); return video; }
      console.log("TIMES smaller " + JSON.stringify(T)); at0 = performance.now();
    }
    throw new Error("The browser can't make this video");
  } finally {
    drawing.dispose();
  }
}

/** Nothing when it would take more than `mostSeconds`. */
async function encode(at: (second: number) => VideoStill, drawing: Drawing, kind: VideoKind, config: VideoEncoderConfig, seconds: number, mostSeconds: number): Promise<Blob | undefined> {
  let r = performance.now(); await drawing.resize(kind); r = t("first and layers", r);
  for (const name of Object.keys(T)) if (/^[a-e]/.test(name)) delete T[name];
  const encoding = createVideoEncoding(config, kind);
  try {
    const count = seconds * kind.picturesPerSecond;
    let [toldAt, brokeAt] = [0, performance.now()];
    const doneAt: number[] = [];
    let wholeBefore = 1;
    for (let i = 0; i < count; i++) {
      // The last picture is the finished collage, and also what is seen when a player stops there.
      const still = at(i / kind.picturesPerSecond);
      await encoding.add(await drawing.draw(still), still.whole === 0 && wholeBefore > 0); // Else the finished collage would show faintly for a while.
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
    r = performance.now(); const file = await encoding.finish(); t("e flush", r);
    drawing.check();
    return file;
  } finally {
    encoding.stop();
  }
}

interface Drawing {
  resize(size: PictureSize): Promise<void>;
  /** Opaque RGBA pixels. */
  draw(still: VideoStill): Promise<Uint8ClampedArray>;
  /** Throws if the graphics stopped at any time, because parts can be empty then. */
  check(): void;
  dispose(): void;
}

/** Draws with the screen's renderer, which has all photos on the graphics card. `size` is the largest that will be asked for. */
async function openDrawing(picture: Picture, size: PictureSize, memory: keyof typeof savingMemory, { shade, fontFiles: _fonts, stickersUrl: _stickers, patternsUrl: _patterns, ...otherParts }: PictureParts, closest: number): Promise<Drawing> {
  const { collage, photos, placements, angles, crops, adjustments, matches, effects, tints, backgroundPhoto, surfaceSheet } = picture;
  mustBeEmpty(otherParts);
  mustBeEmpty(notDrawnYet(picture));
  const { background, canvas } = collage;
  const middle = { x: canvas.width / 2, y: canvas.height / 2 };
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
    tellGoingOn();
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
  if (surfaceSheet && "kind" in background && background.kind === "surface") renderer.giveSurface(surfaceSheet, background, wholeCanvas(collage));
  renderer.resize(size.width, size.height, 1);
  renderer.setView(viewFor(collage, size, { zoom: FIRST_ZOOM, fixed: middle }));
  await giveSharperCopies((part) => tell({ progress: READING_SHARE / 2 + (READING_SHARE / 2) * part }));
  if ("kind" in background && background.kind === "glow") await renderer.prepareGlow();
  tellGoingOn();
  await renderer.preparePattern();
  tellGoingOn();
  check();

  const flat = new OffscreenCanvas(size.width, size.height);
  const context = flat.getContext("2d", { alpha: false, willReadFrequently: true });
  if (!context) throw new RangeError("No memory for the canvas");
  let [now, pictures]: [PictureSize, VideoPictures | undefined] = [size, undefined];
  /** Slow zoom begins closer than the copies are made for, and each moment shows other parts. */
  const needsCloserCopies = closest > 1.1;
  let zoomBefore = FIRST_ZOOM;
  const drawPhotos = async (still: VideoStill | undefined) => {
    let a = performance.now();
    renderer.setView(viewFor(collage, now, still ?? { zoom: 1, fixed: middle }));
    if (still) {
      renderer.setCollage(
        collageAt(collage, still), inDrawingOrder(ids, still), numbersInDrawingOrder(still.placements, still, 4), numbersInDrawingOrder(still.angles, still, 1), inDrawingOrder(crops, still), undefined,
        inDrawingOrder(adjustments, still), tints && numbersInDrawingOrder(tints, still, FLOATS_PER_TINT), matches && inDrawingOrder(matches, still),
      );
    }
    else renderer.setCollage(collage, [], new Float32Array());
    if (still && ((needsCloserCopies && still.zoom !== zoomBefore) || still.isCloseUp)) {
      await giveSharperCopies();
      zoomBefore = still.zoom;
    }
    a = t("a1 setCollage, copies", a);
    renderer.draw(); a = t("a2 giving the draw calls", a);
    { const gl = element.getContext("webgl2")!; gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); } a = t("a3 graphics", a);
    return (onto: any) => { let a = performance.now(); (globalThis as any).flush(onto, "b4 white and frame's back"); a = performance.now(); onto.drawImage(element, 0, 0); (globalThis as any).flush(onto, ""); t("b1 graphics to canvas", a); (globalThis as any).S = performance.now(); };
  };
  return {
    async resize(size) {
      now = size;
      for (const one of [element, flat]) [one.width, one.height] = [size.width, size.height];
      renderer.resize(size.width, size.height, 1);
      pictures = await createVideoPictures(context, picture, shade, drawPhotos);
    },
    async draw(still) {
      await pictures!.draw(still);
      (globalThis as any).flush(context, "b3 light, whole"); const a = performance.now(); const { data } = context.getImageData(0, 0, now.width, now.height); t("c1 reading back", a); return data;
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

  async function giveSharperCopies(onPart = (_part: number) => {}): Promise<void> {
    const photoAt = new Map(ids.map((id, i) => [id, photos[i]!]));
    const asked = new Set<string>();
    /** Each only once: one that finds no place would be asked for again and again. */
    const next = () => renderer.updateSharperCopies().filter(({ request: _, ...copy }) => asked.size < asked.add(JSON.stringify(copy)).size);
    let done = 0;
    for (let missing = next(); missing.length > 0; missing = next()) {
      const all = done + missing.length;
      for (const copy of missing) {
        const photo = photoAt.get(copy.photoId)!;
        const bitmap = await read(photo, Math.min(copy.width / copy.copyWidth, copy.height / copy.copyHeight));
        const by = photo.width / bitmap.width;
        const part = copyForGraphicsCard(bitmap, { x: copy.x / by, y: copy.y / by, width: copy.width / by, height: copy.height / by }, copy.copyWidth, copy.copyHeight);
        bitmap.close();
        // Browsers say only after a turn of theirs that the graphics are done with the last part.
        while (renderer.setSharperCopy(copy, part)) {
          await new Promise((resolve) => setTimeout(resolve));
          check();
        }
        part.close();
        check();
        tellGoingOn();
        onPart(++done / all);
      }
    }
  }
}

/** What `openDrawing` doesn't know of. Whatever is new in a picture has to be drawn in a video too, and is then named here. */
const notDrawnYet = ({
  collage: _1, frame: _2, light: _3, photos: _4, photoIds: _5, focus: _21, stops: _24, placements: _6, crops: _7, backgroundPhoto: _8, surfaceSheet: _23, angles: _9, adjustments: _10, matches: _20, effects: _11, tints: _12, texts: _13, stickers: _14,
  captions: _15, captionFont: _16, hasOneSize: _17, captionSize: _22, captionSides: _18, faces: _19, ...others
}: Picture) => others;

/** Checked with the types only. */
const mustBeEmpty = (_: Record<string, never>) => {};

/** Closes the original. Never larger than that. */
function shrunk(original: ImageBitmap, scale: number): ImageBitmap {
  const sideOf = (side: number) => Math.max(1, Math.round(side * Math.min(1, scale)));
  try {
    return copyForGraphicsCard(original, { x: 0, y: 0, width: original.width, height: original.height }, sideOf(original.width), sideOf(original.height));
  } finally {
    original.close();
  }
}
