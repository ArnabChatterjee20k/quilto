import { isSame } from "@quilto/engine";
import type { Background, CanvasSize, Color, ImageBackground, PatternOnTop, PhotoColor, Thumbnail } from "@quilto/engine";
import { needsDrawings } from "@quilto/renderer";
import type { Renderer } from "@quilto/renderer";
import type { OpenedPicture } from "./keeping-worker.ts";
import type { BackgroundAnswers, BackgroundRequest, DecodedPicture, PreparedPart } from "./background-worker.ts";
import { readable } from "./kept-originals.ts";
import { isStandIn, standInFor } from "./missing-originals.ts";
import { noteFailures } from "./new-version.ts";
import { patternDrawings } from "./parts.ts";
import { bitmapOf } from "./photo-sample.ts";
import { createSwatchDrawing } from "./swatch-drawing.ts";
import type { Swatch, SwatchDrawing, SwatchPicture } from "./swatch-drawing.ts";

/** What it needs to know about the photos in the collage. */
export interface BackgroundPhotos {
  fileOf(photoId: string): File;
  /** The original's size and a small copy. Undefined until the photo is decoded. */
  pictureOf(photoId: string): SwatchPicture | undefined;
}

/** The pictures behind the collage, and everything about backgrounds that takes time: it all happens in one worker. */
export interface BackgroundPictures {
  /** Reads an image the person picked. Returns its id, or undefined when it can't be read. */
  addImage(file: File): Promise<string | undefined>;
  /** A small copy, when the background is a picture. */
  sampleOf(background: Background): Thumbnail | undefined;
  /** Brings back an image from an earlier visit. */
  restore(image: OpenedPicture): void;
  /** New ids count from here at least. */
  countFrom(number: number): void;
  imageName(imageId: string): string;
  /** Those with their original. */
  imagesNow(): readonly (SwatchPicture & { readonly id: string; readonly file: File })[];
  /** The whole original and its size, for a saved picture. Undefined for backgrounds without a picture. */
  originalOf(background: Background): { readonly file: File; readonly width: number; readonly height: number } | undefined;
  /** Whether the color behind the image shows through it. */
  hasClearParts(imageId: string): boolean;
  /** Gives the renderer the picture its background needs. Set the background there first: its picture can be there at once. */
  show(background: Background): void;
  /** Gives it again and draws all swatches again, after the graphics stopped. */
  showAgain(): void;
  /** Gives what arrived while the renderer drew something else than the collage. */
  showMissed(): void;
  /** Builds ahead of time, in the worker, what `drawWhole` and `drawSwatch` need. */
  prepare(part: PreparedPart): Promise<unknown>;
  findColors(samples: readonly Thumbnail[]): Promise<readonly PhotoColor[]>;
  /** The background alone on the whole canvas, with the small copy when it is a picture. Null when it can't be drawn. */
  drawWhole(background: Background, canvas: CanvasSize, size: CanvasSize, patternOnTop?: PatternOnTop): Promise<ImageBitmap | null>;
  /** Draws what the background looks like. Of several calls for one swatch, only the last one counts. */
  drawSwatch(swatch: HTMLCanvasElement, background: Background, canvas: CanvasSize, patternOnTop?: PatternOnTop): void;
}

interface AddedImage extends SwatchPicture {
  readonly file: File;
}

/** Small pictures that are asked for again sooner than this wait until nobody asks any more. */
const REST_MS = 250;

export function createBackgroundPictures(
  renderer: Renderer, photos: BackgroundPhotos, requestFrame: () => void, onUnreadable: (background: Background) => void,
  onAdded: (imageId: string, image: SwatchPicture & { readonly file: File }) => void,
): BackgroundPictures {
  /** Kept as long as the page is open, because undo can bring any of them back. Only the file and a small copy. */
  const images = new Map<string, AddedImage>();
  let everAdded = 0;
  /** An image that was just read, so it isn't read twice. */
  let justRead: { readonly id: string; readonly decoded: DecodedPicture } | undefined;
  let shown: Background = { kind: "transparent" };
  let shownKey = "";
  /** The renderer's number for the picture it needs now. */
  let request: number | undefined;
  let isMissed = false;
  type SwatchCall = Pick<Swatch, "background" | "canvas" | "patternOnTop">;
  const waitingSwatches = new Map<HTMLCanvasElement, SwatchCall>();
  /** The last call for each swatch, so a late drawing doesn't cover a newer one. */
  const swatchCalls = new WeakMap<HTMLCanvasElement, SwatchCall>();
  let isDrawingSwatches = false;
  /** Of the waiting ones. Measuring makes the browser lay out the page, so it is done once for all of them. */
  let swatchesInSight: ReadonlySet<HTMLCanvasElement> | undefined;
  const swatchAskedAt = new WeakMap<HTMLCanvasElement, number>();
  /** Runs while something is still being changed. */
  let restTimer: ReturnType<typeof setTimeout> | undefined;
  /** Only where the worker has no WebGL2. */
  let pageSwatches: { readonly element: HTMLCanvasElement; readonly drawing: SwatchDrawing } | undefined;

  let worker: Worker | undefined;
  let requestCount = 0;
  const unanswered = new Map<number, (answer: unknown) => void>();

  /** Null when it can't be done. */
  function ask<Task extends BackgroundRequest["task"]>(request: Extract<BackgroundRequest, { task: Task }>): Promise<BackgroundAnswers[Task] | null> {
    if (!worker) {
      worker = noteFailures(new Worker(new URL("./background-worker.ts", import.meta.url), { type: "module" }));
      worker.onmessage = ({ data: { id, answer } }: MessageEvent<{ id: number; answer: unknown }>) => {
        unanswered.get(id)?.(answer);
        unanswered.delete(id);
      };
      // It never answers again, so the next request starts another one.
      worker.onerror = () => {
        worker?.terminate();
        worker = undefined;
        const givenUp = [...unanswered.values()];
        unanswered.clear();
        for (const answer of givenUp) answer(null);
      };
    }
    const id = requestCount++;
    worker.postMessage({ id, request });
    return new Promise((resolve) => unanswered.set(id, resolve as (answer: unknown) => void));
  }

  let lastReading: Promise<unknown> = Promise.resolve();

  /** Reads one file at a time, because decoded originals are large. Skips the ones nobody wants any more when it is their turn. */
  function read(file: File, isWanted = () => true): Promise<DecodedPicture | null> {
    const reading = lastReading.then(async () => (isWanted() ? ask<"decode">({ task: "decode", file: await readable(file) }) : null));
    lastReading = reading;
    return reading;
  }

  function pictureOf(background: Background): SwatchPicture | undefined {
    if (background.kind === "image") return images.get(background.imageId);
    return background.kind === "photo" ? photos.pictureOf(background.photoId) : undefined;
  }

  async function load(background: Background): Promise<void> {
    if (background.kind !== "image" && background.kind !== "photo") return;
    const { kind } = background;
    const id = background.kind === "image" ? background.imageId : background.photoId;
    // Before reading anything, so a photo that is removed meanwhile can't come back.
    const asked = request = renderer.requestBackgroundPicture();
    const give = (bitmap: ImageBitmap, { width, height }: { width: number; height: number }) => {
      const isTaken = renderer.setBackgroundPicture({ request: asked, kind, id, bitmap, width, height });
      if (asked === request) isMissed = !isTaken;
      bitmap.close();
      requestFrame();
    };
    if (justRead?.id === id) {
      const { decoded } = justRead;
      justRead = undefined;
      give(decoded.bitmap, decoded);
      return;
    }
    const small = pictureOf(background);
    // The small copy is there at once and, blurred, looks nearly the same.
    if (small) give(bitmapOf(small.sample), small);
    if (asked !== request) return;
    const decoded = await read(kind === "image" ? images.get(id)!.file : photos.fileOf(id), () => asked === request);
    if (decoded) give(decoded.bitmap, decoded);
    else if (asked === request) onUnreadable(background);
  }

  /** Null when it can't be done. */
  async function draw(asked: Swatch): Promise<ImageBitmap | null> {
    const swatch = asked.patternOnTop && needsDrawings(asked.patternOnTop) ? { ...asked, drawingsUrl: await patternDrawings.load().catch(() => undefined) } : asked;
    if (!pageSwatches) {
      const drawn = await ask<"draw swatch">({ task: "draw swatch", ...swatch });
      if (drawn !== "no graphics") return drawn;
    }
    await new Promise(requestAnimationFrame); // One in each frame.
    try {
      if (!pageSwatches) {
        const element = document.createElement("canvas");
        pageSwatches = { element, drawing: createSwatchDrawing(element) };
      }
      const { element, drawing } = pageSwatches;
      await drawing.prepareFor(swatch);
      drawing.draw(swatch); // Copied at once, before another one is drawn.
      const copy = new OffscreenCanvas(element.width, element.height);
      copy.getContext("2d")!.drawImage(element, 0, 0);
      return copy.transferToImageBitmap();
    } catch (error) {
      console.warn("A small picture was not drawn:", error);
      pageSwatches = undefined;
      return null;
    }
  }

  function isInSight(swatch: HTMLCanvasElement): boolean {
    const { left, top, right, bottom } = swatch.getBoundingClientRect();
    return right > left && right > 0 && bottom > 0 && left < innerWidth && top < innerHeight;
  }

  /** Those in sight first. */
  async function drawWaitingSwatches(): Promise<void> {
    if (isDrawingSwatches) return;
    isDrawingSwatches = true;
    try {
      while (waitingSwatches.size > 0 && restTimer === undefined) {
        swatchesInSight ??= new Set([...waitingSwatches.keys()].filter(isInSight));
        const swatch = [...waitingSwatches.keys()].find((waiting) => swatchesInSight!.has(waiting)) ?? waitingSwatches.keys().next().value!;
        const call = waitingSwatches.get(swatch)!;
        waitingSwatches.delete(swatch);
        const drawn = await draw({ ...call, picture: pictureOf(call.background) });
        if (!drawn) continue;
        if (swatchCalls.get(swatch) === call) swatch.getContext("2d")!.drawImage(drawn, 0, 0, swatch.width, swatch.height);
        drawn.close();
      }
    } finally {
      isDrawingSwatches = false;
    }
  }

  function fill(swatch: HTMLCanvasElement, color: Color): void {
    const context = swatch.getContext("2d")!, [red, green, blue] = color.map((channel) => channel * 255);
    context.fillStyle = `rgb(${red} ${green} ${blue})`;
    context.fillRect(0, 0, swatch.width, swatch.height);
  }

  function drawSwatch(swatch: HTMLCanvasElement, background: Background, canvas: CanvasSize, patternOnTop?: PatternOnTop): void {
    const call = { background, canvas, patternOnTop }, before = swatchCalls.get(swatch)?.background;
    swatchCalls.set(swatch, call);
    // A plain color doesn't need the worker, so the page starts without one.
    if (background.kind === "solid" && !patternOnTop) {
      waitingSwatches.delete(swatch);
      fill(swatch, background.color);
      return;
    }
    // A surface can take seconds. As on the collage, its color is there until then. A new size or turn keeps what is there.
    if (background.kind === "surface" && !(before?.kind === "surface" && before.surface === background.surface && isSame(before.color, background.color))) fill(swatch, background.color);
    if (background.kind === "glow") renderer.prepareGlow().catch(() => undefined); // Whoever sees it may choose it next. The collage would wait for the graphics then.
    waitingSwatches.set(swatch, call);
    swatchesInSight = undefined;
    // While a key is held on a slider, each step would draw all of them again, and hold up the collage.
    const now = performance.now(), isAgain = now - (swatchAskedAt.get(swatch) ?? -Infinity) < REST_MS;
    swatchAskedAt.set(swatch, now);
    if (!isAgain && restTimer === undefined) return void drawWaitingSwatches();
    clearTimeout(restTimer);
    restTimer = setTimeout(() => {
      restTimer = undefined;
      void drawWaitingSwatches();
    }, REST_MS);
  }

  return {
    async addImage(file) {
      // Decoding a video as an image would read all of it into memory first.
      const decoded = file.type === "" || file.type.startsWith("image/") ? await read(file) : null;
      if (!decoded) return undefined;
      const id = `image-${everAdded++}`;
      const { width, height, sample } = decoded;
      images.set(id, { file, width, height, sample });
      onAdded(id, { file, width, height, sample });
      justRead?.decoded.bitmap.close();
      justRead = { id, decoded };
      return id;
    },
    countFrom: (number) => void (everAdded = Math.max(everAdded, number)),
    restore({ id, name, file = standInFor(name), width, height, sample }) {
      images.set(id, { file, width: width!, height: height!, sample: sample! });
    },
    originalOf(background) {
      const picture = pictureOf(background);
      if (!picture) return undefined;
      const file = background.kind === "photo" ? photos.fileOf(background.photoId) : images.get((background as ImageBackground).imageId)!.file;
      return { file, width: picture.width, height: picture.height };
    },
    sampleOf: (background) => pictureOf(background)?.sample,
    imagesNow: () => [...images].filter(([, { file }]) => !isStandIn(file)).map(([id, image]) => ({ id, ...image })),
    imageName: (imageId) => images.get(imageId)!.file.name,
    hasClearParts: (imageId) => images.get(imageId)!.sample.pixels.some((value, i) => i % 4 === 3 && value < 255),
    show(background) {
      shown = background;
      const key = background.kind === "image" ? `image ${background.imageId}` : background.kind === "photo" ? `photo ${background.photoId}` : "";
      if (key === shownKey) return;
      shownKey = key;
      request = undefined;
      isMissed = false;
      if (key !== `image ${justRead?.id}`) {
        justRead?.decoded.bitmap.close();
        justRead = undefined;
      }
      if (key === "") renderer.setBackgroundPicture(undefined);
      else void load(background);
    },
    showAgain() {
      void load(shown);
      for (const swatch of document.querySelectorAll("canvas")) {
        const last = swatchCalls.get(swatch);
        if (last) drawSwatch(swatch, last.background, last.canvas, last.patternOnTop);
      }
    },
    showMissed() {
      if (isMissed) void load(shown);
      isMissed = false;
    },
    prepare: (part) => ask<"prepare">({ task: "prepare", part }),
    findColors: async (samples) => (await ask<"find colors">({ task: "find colors", samples })) ?? [],
    drawWhole: (background, canvas, size, patternOnTop) => draw({ background, patternOnTop, canvas, size, picture: pictureOf(background) }),
    drawSwatch,
  };
}
