import type { Thumbnail } from "@quilto/engine";
import type { SharperCopy } from "@quilto/renderer";
import { beforeEach, expect, test, vi } from "vitest";
import { createPhotoDecoder } from "../src/photo-decoder.ts";
import type { DecodedPhoto, PhotoRequest, SmallCopy } from "../src/photo-worker.ts";

const file = new File([], "photo.jpg");
const thumbnail = (photoId: string) => ({ photoId, file });
const sharper = (photoId: string, request: number) => ({ photoId, file, copy: { photoId, request } as SharperCopy });

/** What the workers were asked for and have not answered, oldest first. */
let decoding: { name: string; answer(sample?: Thumbnail): void; sendSmallCopy(sample: Thumbnail): void; fail(): void; crash(): void }[];
let leavingPage: EventTarget;

class FakeWorker {
  onmessage?: (event: { data: DecodedPhoto | SmallCopy }) => void;
  onerror?: () => void;
  terminate() {}
  postMessage({ photoId, copy }: PhotoRequest) {
    const entry = {
      name: copy ? `copy ${copy.request}` : photoId,
      answer: (sample?: Thumbnail) => (remove(), this.onmessage!({ data: { photoId, bitmap: {} as ImageBitmap, width: 1, height: 1, ...(sample && { sample }) } })),
      sendSmallCopy: (sample: Thumbnail) => this.onmessage!({ data: { photoId, small: new Uint8Array(1), width: 1, height: 1, sample, facePicture: undefined, wasKept: false } }),
      fail: () => (remove(), this.onmessage!({ data: { photoId, bitmap: null } })),
      crash: () => (remove(), this.onerror!()),
    };
    const remove = () => decoding.splice(decoding.indexOf(entry), 1);
    decoding.push(entry);
  }
}

beforeEach(() => {
  decoding = [];
  vi.stubGlobal("Worker", FakeWorker);
  leavingPage = new EventTarget();
  vi.stubGlobal("addEventListener", leavingPage.addEventListener.bind(leavingPage));
  vi.stubGlobal("removeEventListener", leavingPage.removeEventListener.bind(leavingPage));
  vi.stubGlobal("navigator", { hardwareConcurrency: 4 }); // Three workers.
});
const names = () => decoding.map(({ name }) => name);

test("sharper copies leave a worker free, and thumbnails go before them", () => {
  const decoder = createPhotoDecoder();
  decoder.makeSharperCopies([1, 2, 3, 4].map((i) => sharper(`${i}`, i)), () => {});
  expect(names()).toEqual(["copy 1", "copy 2"]);
  decoder.makeThumbnails([thumbnail("a"), thumbnail("b"), thumbnail("c"), thumbnail("d")], () => {});
  expect(names()).toEqual(["copy 1", "copy 2", "a"]);
  while (decoding.length > 0 && names().some((name) => !name.startsWith("copy"))) decoding[0]!.answer();
  expect(names()).toEqual(["copy 3"].concat("copy 4"));
});

test("a new list of copies replaces the waiting ones and doesn't start one twice", () => {
  const decoder = createPhotoDecoder();
  const made: number[] = [];
  const onMade = (copy: SharperCopy) => made.push(copy.request);
  decoder.makeSharperCopies([1, 2, 3].map((i) => sharper(`${i}`, i)), onMade);
  decoder.makeSharperCopies([sharper("2", 2), sharper("5", 5)], onMade);
  expect(names()).toEqual(["copy 1", "copy 2"]);
  expect(decoder.unfinishedCopyCount).toBe(3);
  while (decoding.length > 0) decoding[0]!.answer();
  expect(made).toEqual([1, 2, 5]);
  expect(decoder.unfinishedCopyCount).toBe(0);
});

test("a crashed worker counts as a photo that can't be read, and the rest goes on", () => {
  const decoder = createPhotoDecoder();
  const decoded: [string, boolean][] = [];
  decoder.makeThumbnails([..."abcd"].map(thumbnail), ({ photoId, bitmap }) => decoded.push([photoId, bitmap !== null]));
  expect(names()).toEqual(["a", "b", "c"]);
  decoding[0]!.crash();
  while (decoding.length > 0) decoding[0]!.answer();
  expect(decoded).toEqual([["a", false], ["b", true], ["c", true], ["d", true]]);
});

test("a photo that couldn't be opened because the page went is opened once more after Back, and only once", () => {
  const decoder = createPhotoDecoder();
  const decoded: [string, boolean][] = [];
  decoder.makeThumbnails([..."abcd"].map(thumbnail), ({ photoId, bitmap }) => decoded.push([photoId, bitmap !== null]));
  decoding[0]!.fail(); // Before that, it is just broken.
  leavingPage.dispatchEvent(new Event("pagehide"));
  expect(names()).toEqual(["b", "c", "d"]);
  decoding[0]!.fail();
  decoding.find(({ name }) => name === "c")!.crash();
  decoding.find(({ name }) => name === "d")!.answer();
  expect(decoded).toEqual([["a", false], ["d", true]]);
  expect(names()).toEqual([]);
  leavingPage.dispatchEvent(new Event("pageshow"));
  expect(names()).toEqual(["b", "c"]);
  decoding[0]!.answer();
  decoding[0]!.fail();
  expect(decoded).toEqual([["a", false], ["d", true], ["b", true], ["c", false]]);
  expect(names()).toEqual([]);
});

test("files that stop right before the page goes are opened again after Back, or when somebody stays", () => {
  vi.useFakeTimers();
  try {
    const decoder = createPhotoDecoder();
    const decoded: [string, boolean][] = [];
    const decode = (photoId: string) => decoder.makeThumbnails([thumbnail(photoId)], ({ bitmap }) => decoded.push([photoId, bitmap !== null]));
    decode("a");
    leavingPage.dispatchEvent(new Event("beforeunload"));
    decoding[0]!.fail();
    leavingPage.dispatchEvent(new Event("pagehide"));
    vi.advanceTimersByTime(5000);
    expect(names()).toEqual([]);
    leavingPage.dispatchEvent(new Event("pageshow"));
    expect(names()).toEqual(["a"]);
    decoding[0]!.answer();

    decode("b");
    leavingPage.dispatchEvent(new Event("beforeunload"));
    decoding[0]!.fail();
    expect(names()).toEqual([]);
    vi.advanceTimersByTime(5000);
    expect(names()).toEqual(["b"]);
    decoding[0]!.answer();
    leavingPage.dispatchEvent(new Event("beforeunload")); // Nothing is underway.
    decode("c");
    decoding[0]!.fail();
    expect(decoded).toEqual([["a", true], ["b", true], ["c", false]]);
  } finally {
    vi.useRealTimers();
  }
});

test("a photo whose small copy never comes goes on without it after a while", () => {
  vi.useFakeTimers();
  try {
    const small: [string, boolean][] = [];
    const decoder = createPhotoDecoder(({ photoId, small: copy }) => small.push([photoId, copy !== undefined]));
    const sample = { width: 1, height: 1, pixels: new Uint8ClampedArray(4) };
    const workers = [..."ab"].map((photoId) => {
      decoder.makeThumbnails([thumbnail(photoId)], () => {});
      return decoding.at(-1)!;
    });
    for (const worker of workers) worker.answer(sample);
    workers[1]!.sendSmallCopy(sample);
    expect(small).toEqual([["b", true]]);
    vi.advanceTimersByTime(60_000);
    expect(small).toEqual([["b", true], ["a", false]]);
  } finally {
    vi.useRealTimers();
  }
});
