import type { Renderer, SharperCopy } from "@quilto/renderer";
import type { PhotoDecoder } from "./photo-decoder.ts";
import { listenForPress } from "./pointer-press.ts";

/** How long nothing must move before photos get sharper. */
const STILL_MS = 150;

/** What it needs to know about the photos in the collage. */
export interface SharpenedPhotos {
  readonly isImporting: boolean;
  /** Thumbnails are on their way again. Without them, no photo seems to need a sharper copy. */
  readonly isBringingBack: boolean;
  fileOf(photoId: string): File;
}

/**
 * Swaps the thumbnails of photos shown large for sharper copies, once nothing moves. Copies come from the original
 * file again, so no original stays decoded. While something moves or a button or finger is down, none is started or uploaded.
 */
export interface SharperPhotos {
  /** Something moved, or photos came or went: drops the waiting copies and starts over when it is still. */
  postpone(): void;
  /** Files that could not be read may be readable now. */
  tryAgain(): void;
  /** Copies one finished bitmap to the GPU. Returns whether there are more for the next frames. */
  uploadNext(): boolean;
  /** Whether nothing gets sharper any more, unless something changes. */
  readonly isDone: boolean;
}

export function createSharperPhotos(renderer: Renderer, photos: SharpenedPhotos, decoder: PhotoDecoder, requestFrame: () => void): SharperPhotos {
  const finished: { copy: SharperCopy; bitmap: ImageBitmap }[] = [];
  /** Their file was fine once but can't be read any more. The renderer keeps asking for them. */
  const unreadableIds = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let isStill = false;
  let isPressed = false;
  let isDone = false;

  function askWhenStill(): void {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (isPressed || photos.isImporting) return; // Letting go and the end of the import start this again.
      if (photos.isBringingBack) return askWhenStill();
      const preparing = renderer.prepareSharperCopies();
      if (preparing) return void prepareFirst(preparing);
      isStill = true;
      ask();
    }, STILL_MS);
  }

  async function prepareFirst(preparing: Promise<void>): Promise<void> {
    const waiting = timer;
    await preparing;
    if (timer === waiting) askWhenStill(); // Otherwise something moved, and that starts it.
  }

  function ask(): void {
    const missing = renderer.updateSharperCopies().filter(({ photoId }) => !unreadableIds.has(photoId));
    const isFinished = new Set(finished.map(({ copy }) => copy.request));
    decoder.makeSharperCopies(
      missing.filter(({ request }) => !isFinished.has(request)).map((copy) => ({ photoId: copy.photoId, file: photos.fileOf(copy.photoId), copy })),
      receive,
    );
    isDone = missing.length === 0;
    if (isDone) performance.mark("photos-sharp"); // For the benchmark and the tests.
    requestFrame(); // Asking also lets go of copies.
  }

  function receive(copy: SharperCopy, bitmap: ImageBitmap | null): void {
    if (bitmap) {
      finished.push({ copy, bitmap });
      requestFrame();
    } else {
      unreadableIds.add(copy.photoId);
      if (isStill) askIfDone();
    }
  }

  /** Making room can remove a smaller copy, so it asks until nothing is missing. */
  function askIfDone(): void {
    if (finished.length === 0 && decoder.unfinishedCopyCount === 0) ask();
  }

  function postpone(): void {
    if (isStill) decoder.makeSharperCopies([], receive);
    isStill = isDone = false;
    askWhenStill();
  }

  listenForPress((nowPressed) => {
    isPressed = nowPressed;
    postpone();
  });

  return {
    get isDone() {
      return isDone;
    },
    postpone,
    tryAgain() {
      unreadableIds.clear();
      postpone();
    },
    uploadNext() {
      const next = isStill ? finished.shift() : undefined;
      if (!next) return false;
      renderer.setSharperCopy(next.copy, next.bitmap); // Ignored if it came too late.
      next.bitmap.close();
      askIfDone();
      return finished.length > 0;
    },
  };
}
