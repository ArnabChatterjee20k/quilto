import type { FaceBox } from "@quilto/engine";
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

/** A thumbnail as a JPEG or PNG file, the original's upright pixels, and where the faces are once they were looked for, the largest first. */
export interface KeptCopy {
  readonly small: Uint8Array<ArrayBuffer>;
  readonly width: number;
  readonly height: number;
  readonly faces?: readonly FaceBox[];
  readonly sharpness?: number;
}

/** For how the faces were found and how sharp the photo is, the width, the number of faces and the height, with 2 bytes each. The faces follow, then the thumbnail. */
const START_BYTES = 8;
const MOST_PIXELS = 65_535;
/** Four numbers. */
const FACE_BYTES = 32;
/** Count it up when faces are found in another way, so that they are looked for again. Zero says that nobody has looked. */
const FACES_VERSION = 1;
/** As parts of the photo. A face can reach over its edge. */
const FARTHEST = 10;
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
  write(file, async () => packCopy(copy), onKept);
}

/** Only with a copy that is there. */
export function keepFacesWithCopy(file: File, faces: readonly FaceBox[]): void {
  write(file, async () => {
    const copy = await readSmallCopy(file);
    return copy && packCopy({ ...copy, faces });
  });
}

/** What is still being written, by photo. */
const writes = new Map<string, Promise<void>>();
/** Whoever has the copies removed doesn't want one back that was read just before. */
let isRemoved: Promise<unknown> = Promise.resolve();

/** One after the other for the same photo, because its copy and its faces go into the same file. */
function write(file: File, pack: () => Promise<Uint8Array<ArrayBuffer> | undefined>, onKept = () => {}): void {
  const store = window.smallCopies;
  if (!store) return;
  const photo = likenessOf(file); // Known at once. That another photo can share it only makes that one wait.
  const written = Promise.all([writes.get(photo), isRemoved]).then(pack).then(async (packed) => {
    if (!packed) return;
    await store.keep(await keyOf(file), packed);
    onKept();
  }).catch(() => {}).finally(() => { // It is only slower without.
    if (writes.get(photo) === written) writes.delete(photo);
  });
  writes.set(photo, written);
}

function removeAll(store: SmallCopyStore): Promise<void> {
  const removed = Promise.all(writes.values()).then(() => store.removeAll());
  isRemoved = removed.catch(() => {});
  return removed;
}

export function packCopy({ small, width, height, faces, sharpness }: KeptCopy): Uint8Array<ArrayBuffer> {
  if (Math.max(width, height) > MOST_PIXELS) return new Uint8Array(); // As if there was none.
  const packed = new Uint8Array(START_BYTES + (faces?.length ?? 0) * FACE_BYTES + small.length);
  const view = new DataView(packed.buffer);
  [(faces ? FACES_VERSION : 0) | (sharpness === undefined ? 0 : (Math.round(sharpness * 100) + 1) << 8), width, faces?.length ?? 0, height].forEach((number, i) => view.setUint16(i * 2, number));
  faces?.flatMap((face) => [face.x, face.y, face.width, face.height]).forEach((number, i) => view.setFloat64(START_BYTES + i * 8, number));
  packed.set(small, packed.length - small.length);
  return packed;
}

/** Undefined when it is empty or broken. */
export function unpackCopy(packed: ArrayBuffer): KeptCopy | undefined {
  if (packed.byteLength <= START_BYTES) return undefined;
  const view = new DataView(packed);
  const [found, width, faceCount, height] = [0, 2, 4, 6].map((at) => view.getUint16(at)) as [number, number, number, number];
  const smallAt = START_BYTES + faceCount * FACE_BYTES;
  if (width === 0 || height === 0 || packed.byteLength <= smallAt) return undefined;
  const faces = (found & 0xff) === FACES_VERSION ? Array.from({ length: faceCount }, (_, i) => faceAt(view, START_BYTES + i * FACE_BYTES)) : [undefined];
  const sharpness = ((found >> 8) - 1) / 100; // Zero says that nobody has measured it.
  return { small: new Uint8Array(packed, smallAt), width, height, ...(faces.every((face) => face !== undefined) && { faces }), ...(sharpness >= 0 && sharpness <= 1 && { sharpness }) };
}

function faceAt(view: DataView, start: number): FaceBox | undefined {
  const [x, y, width, height] = [0, 8, 16, 24].map((at) => view.getFloat64(start + at)) as [number, number, number, number];
  const isPlace = [x, y, width, height].every((number) => Math.abs(number) <= FARTHEST) && width >= 0 && height >= 0; // NaN isn't.
  return isPlace ? { x, y, width, height } : undefined;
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

/**
 * Says how much room the small copies take, and removes them on request. For the person they are thumbnails, because a kept
 * collage can also have "only a small copy" of a photo. Returns what to call when there are more.
 */
export function createSmallCopiesNote(announce: (text: string) => void): () => void {
  const store = window.smallCopies;
  if (!store) return () => {};
  const notes = [...document.querySelectorAll<HTMLElement>("[data-small-copies]")];
  let timer: ReturnType<typeof setTimeout> | undefined;

  /** `news` stands in the note that was used. */
  async function show(news = "", used?: HTMLElement): Promise<void> {
    timer = undefined;
    const { count, bytes } = await store!.size().catch(() => ({ count: 0, bytes: 0 }));
    const about = count === 0 ? "" : `Thumbnails of ${count === 1 ? "1 photo" : `${numbers.format(count)} photos`} stay on this device, with where the faces are, also after you delete a collage. So the same photos open faster. They take ${megabytes.format(Math.max(bytes / 1e6, 0.1))} MB, and your collages don’t need them.`;
    for (const note of notes) {
      const text = [note === used && news, about].filter(Boolean).join(" ");
      note.hidden = text === "";
      note.querySelector("span")!.textContent = text;
      note.querySelector("button")!.hidden = count === 0;
    }
  }

  // Without a question first: they are only copies, and are made again.
  for (const note of notes) {
    note.querySelector("button")!.addEventListener("click", async ({ currentTarget }) => {
      clearTimeout(timer); // It would hide the news.
      const hadFocus = document.activeElement === currentTarget;
      const news = await removeAll(store).then(() => "The thumbnails are removed. Your collages are as before.", () => "The thumbnails couldn’t be removed.");
      await show(news, note);
      if (hadFocus && note.querySelector("button")!.hidden) note.focus({ preventScroll: true });
      announce(news);
    });
  }
  void show();
  return () => (timer ??= setTimeout(show, SHOW_AFTER_MS));
}
