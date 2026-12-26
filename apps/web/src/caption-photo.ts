import { adjustmentAmounts, changePhoto, coverCrop, effectOf, isSame, softCopyOf, speckSize } from "@quilto/engine";
import type { Collage, PhotoAdjustments, PhotoCrop, PhotoMatch, Thumbnail } from "@quilto/engine";
import type { Renderer } from "@quilto/renderer";
import type { PhotoDecoder } from "./photo-decoder.ts";

/** What the collage shows of a photo. */
export interface ShownPart {
  readonly file: File;
  /** Of the original. */
  readonly width: number;
  readonly height: number;
  readonly crop: PhotoCrop | undefined;
  /** Of its frame in the collage. */
  readonly frameWidth: number;
  readonly frameHeight: number;
  /** Its own, or those of all photos. */
  readonly adjustments: PhotoAdjustments | undefined;
  readonly match: PhotoMatch | undefined;
  /** For a glow. */
  readonly sample: Thumbnail | undefined;
}

/** Going past a photo faster than this doesn't decode it. */
const SHARPER_AFTER_MS = 250;

/** The picked photo beside the field above a phone's keyboard, where the one in the collage is too small to tell who is in it. */
export interface CaptionPhoto {
  /** Undefined while it isn't in sight. */
  show(photoId: string | undefined): void;
}

export function createCaptionPhoto(renderer: Renderer, decoder: PhotoDecoder, partOf: (photoId: string) => ShownPart | undefined): CaptionPhoto {
  const canvas = document.querySelector<HTMLCanvasElement>("#caption-photo")!;
  const context = canvas.getContext("2d", { willReadFrequently: true })!; // Not on the graphics card, which can lose it.
  let shown: readonly unknown[] | undefined;
  /** The photo whose sharper picture is there. It stays until the next one, also when the frame gets another shape. */
  let sharpId: string | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastRequest = 0;

  async function draw(photoId: string, part: ShownPart): Promise<void> {
    const now = shown;
    const scale = (Math.max(canvas.clientWidth, canvas.clientHeight) * devicePixelRatio) / Math.max(part.frameWidth, part.frameHeight);
    const [width, height] = [part.frameWidth, part.frameHeight].map((side) => Math.max(1, Math.round(side * scale))) as [number, number];
    const collage: Collage = {
      canvas: { width, height }, layout: { kind: "grid", columns: 1 }, margin: 0, gap: 0, cornerRadius: 0, background: { kind: "transparent" },
      ...(part.adjustments && { adjustments: part.adjustments }),
    };
    timer = setTimeout(() => sharpen(photoId, part, width, height), SHARPER_AFTER_MS);
    // The small copy is there at once, though too coarse for a face.
    const image = await renderer.drawApart(width, height, collage, [photoId], Float32Array.of(0, 0, width, height), undefined, [part.crop], undefined, undefined, [part.match]);
    if (shown === now && image && sharpId !== photoId) put(image);
  }

  /** From the original, one at a time, because each takes a lot of memory. */
  function sharpen(photoId: string, part: ShownPart, width: number, height: number): void {
    if (decoder.unfinishedCopyCount > 0) return void (timer = setTimeout(sharpen, SHARPER_AFTER_MS, photoId, part, width, height));
    const now = shown;
    const [x, y, partWidth, partHeight] = coverCrop(part.width, part.height, width, height, part.crop, "rectangle");
    const copy = { request: ++lastRequest, photoId, x, y, width: partWidth, height: partHeight, copyWidth: width, copyHeight: height };
    decoder.makeSharperCopies([{ photoId, file: part.file, copy }], (_, bitmap) => {
      if (bitmap && shown === now) {
        const drawing = new OffscreenCanvas(width, height).getContext("2d", { willReadFrequently: true })!;
        drawing.drawImage(bitmap, 0, 0);
        const image = drawing.getImageData(0, 0, width, height);
        const [amounts, effect] = [adjustmentAmounts(part.adjustments, undefined, part.match), effectOf(part.adjustments, undefined, photoId)];
        const around = part.sample && { soft: softCopyOf(part.sample), part: [x / part.width, y / part.height, partWidth / part.width, partHeight / part.height] as const };
        if (amounts || effect) changePhoto(image.data, width, 0, 0, { amounts, effect, around }, { middleX: width / 2, middleY: height / 2, halfWidth: width / 2, halfHeight: height / 2, turn: [1, 0], speckPx: speckSize({ width, height }) });
        put(image);
        sharpId = photoId;
      }
      bitmap?.close();
    });
  }

  function put(image: ImageData): void {
    [canvas.width, canvas.height] = [image.width, image.height];
    context.putImageData(image, 0, 0);
  }

  return {
    show(photoId) {
      const part = photoId === undefined ? undefined : partOf(photoId);
      const next = part && [photoId, ...Object.values(part)];
      if (isSame(next, shown)) return;
      clearTimeout(timer);
      if (next?.[0] !== shown?.[0]) sharpId = undefined;
      shown = next;
      if (part) void draw(photoId!, part);
    },
  };
}
