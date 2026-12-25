import { markOf } from "./file-mark.ts";
import { likenessOf } from "./missing-originals.ts";
import { THUMBNAIL_SIZE } from "@quilto/renderer";

/** A place on the disk for small copies, so that the same photos open faster next time. It may forget any of them. */
interface SmallCopyStore {
  /** Empty when there is none. */
  read(key: string): Promise<ArrayBuffer>;
  keep(key: string, copy: Uint8Array<ArrayBuffer>): Promise<void>;
  size(): Promise<{ readonly count: number; readonly bytes: number }>;
  removeAll(): Promise<void>;
}

declare global {
  interface Window {
    /** Set before the page starts by a program that has such a place, as the desktop app does. A browser has none. */
    smallCopies?: SmallCopyStore;
  }
}

/** A thumbnail as a JPEG or PNG file, and the original's upright pixels. */
export interface KeptCopy {
  readonly small: Uint8Array<ArrayBuffer>;
  readonly width: number;
  readonly height: number;
}

/** Bytes for the width and the height, which come first. */
const SIZE_BYTES = 8;
const MOST_PIXELS = 65_535;
const SHOW_AFTER_MS = 1000;

const megabytes = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });
const numbers = new Intl.NumberFormat("en");

/** WebKit gives the date in whole seconds, so another photo can have the same name, size and date. */
const keyOf = async (file: File) => `${await markOf(file)} ${likenessOf(file)}`;

export async function readSmallCopy(file: File): Promise<KeptCopy | undefined> {
  // The photo waits for this, so it always gets an answer.
  return window.smallCopies && keyOf(file).then((key) => window.smallCopies!.read(key)).then(unpackCopy).catch(() => undefined);
}

export function keepSmallCopy(file: File, copy: KeptCopy, onKept: () => void): void {
  if (window.smallCopies) void keyOf(file).then((key) => window.smallCopies!.keep(key, packCopy(copy))).then(onKept, () => {}); // It is only slower without.
}

export function packCopy({ small, width, height }: KeptCopy): Uint8Array<ArrayBuffer> {
  const packed = new Uint8Array(SIZE_BYTES + small.length);
  const size = new DataView(packed.buffer);
  size.setUint32(0, width);
  size.setUint32(4, height);
  packed.set(small, SIZE_BYTES);
  return packed;
}

/** Undefined when it is empty or broken. */
export function unpackCopy(packed: ArrayBuffer): KeptCopy | undefined {
  if (packed.byteLength <= SIZE_BYTES) return undefined;
  const size = new DataView(packed);
  const [width, height] = [size.getUint32(0), size.getUint32(4)];
  if (![width, height].every((side) => side > 0 && side <= MOST_PIXELS)) return undefined;
  return { small: new Uint8Array(packed, SIZE_BYTES), width, height };
}

/** Null when it can't be read or isn't a thumbnail of such a photo. */
export async function openCopy({ small, width, height }: KeptCopy): Promise<ImageBitmap | null> {
  const bitmap = await createImageBitmap(new Blob([small], { type: small[0] === 0x89 ? "image/png" : "image/jpeg" })).catch(() => null);
  if (!bitmap) return null;
  const scale = Math.min(1, THUMBNAIL_SIZE / Math.max(width, height));
  if (Math.abs(bitmap.width - width * scale) <= 1 && Math.abs(bitmap.height - height * scale) <= 1) return bitmap;
  bitmap.close();
  return null;
}

/** Says how much room the small copies take, and removes them on request. Returns what to call when there are more. */
export function createSmallCopiesNote(announce: (text: string) => void): () => void {
  const store = window.smallCopies;
  if (!store) return () => {};
  const notes = [...document.querySelectorAll<HTMLElement>("[data-small-copies]")];
  let timer: ReturnType<typeof setTimeout> | undefined;

  async function show(): Promise<void> {
    timer = undefined;
    const { count, bytes } = await store!.size().catch(() => ({ count: 0, bytes: 0 }));
    for (const note of notes) {
      note.hidden = count === 0;
      note.querySelector("span")!.textContent = `Small copies of ${count === 1 ? "1 photo" : `${numbers.format(count)} photos`} are kept on this device, also after you delete the collage, so the same photos open faster. They take ${megabytes.format(Math.max(bytes / 1e6, 0.1))} MB.`;
    }
  }

  for (const note of notes) {
    note.querySelector("button")!.addEventListener("click", async () => {
      const isGone = await store.removeAll().then(() => true, () => false);
      await show();
      announce(isGone ? "Small copies removed" : "The small copies could not be removed");
    });
  }
  void show();
  return () => (timer ??= setTimeout(show, SHOW_AFTER_MS));
}
