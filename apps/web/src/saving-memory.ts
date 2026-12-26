/** Phones and tablets. They close a page that takes too much. */
export const hasLittleMemory = () => matchMedia("(pointer: coarse)").matches;

/** In GB. Only some browsers say it. */
const VERY_LITTLE_MEMORY = 2;

/** Set once a save ended for an unknown reason, which is mostly a lack of memory. */
let hasRunShort = false;
export function noteShortage(): void {
  hasRunShort = true;
}

/** How many photos a phone may hold decoded at once. `readsSmaller`: the browser can read them smaller, and then one takes about 3 MB instead of 48. */
export function mostPhotosAtOnce(readsSmaller: boolean): number {
  const { deviceMemory = Infinity } = navigator as { deviceMemory?: number };
  return readsSmaller && !hasRunShort && deviceMemory > VERY_LITTLE_MEMORY ? 4 : 2;
}

/** How much memory saving a picture can take. */
export interface SavingMemory {
  /** Drawn at once. */
  readonly bandPixels: number;
  /** Originals held decoded. A single larger one is still drawn, alone. */
  readonly mostDecodedPixels: number;
  /** On a phone, fewer than this as `mostPhotosAtOnce` says. */
  readonly mostDecodedPhotos: number;
  /** Of those pixels, the most for the rest of photos that reach into the next band. */
  readonly mostCutPixels: number;
  /** Of the background's own picture. On the graphics card it takes a third more. */
  readonly mostBackgroundPixels: number;
  readonly mostAdjustingWorkers: number;
  /** Drawn, and waiting for the encoder, which then works beside the drawing. With none, it doesn't. */
  readonly mostWaitingBytes: number;
  /** Reads photos no larger than their places need, where the browser can. A few pixels come out a little different. */
  readonly readsSmaller: boolean;
}

export const savingMemory = {
  /** 64 MB for a band, the most that iPhones allow in one canvas, and 200 MB for the originals. */
  usual: { bandPixels: 16_000_000, mostDecodedPixels: 50_000_000, mostDecodedPhotos: 4, mostCutPixels: 16_000_000, mostBackgroundPixels: 16_000_000, mostAdjustingWorkers: 4, mostWaitingBytes: 32_000_000, readsSmaller: false },
  /** For phones and tablets: at most half of that, and with photos from a camera far less. */
  little: { bandPixels: 8_000_000, mostDecodedPixels: 16_000_000, mostDecodedPhotos: 4, mostCutPixels: 8_000_000, mostBackgroundPixels: 16_000_000, mostAdjustingWorkers: 2, mostWaitingBytes: 32_000_000, readsSmaller: true },
  /** After it didn't work. Slower, because a photo is decoded again for each band that it reaches into. */
  least: { bandPixels: 2_000_000, mostDecodedPixels: 0, mostDecodedPhotos: 1, mostCutPixels: 0, mostBackgroundPixels: 4_000_000, mostAdjustingWorkers: 0, mostWaitingBytes: 0, readsSmaller: true },
} satisfies Record<string, SavingMemory>;
