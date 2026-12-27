import type { Thumbnail } from "@quilto/engine";
import type { SharperCopy } from "@quilto/renderer";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createPhotoDecoder } from "../src/photo-decoder.ts";
import type { DecodedPhoto, PhotoRequest, SmallCopy } from "../src/photo-worker.ts";

const file = new File([], "photo.jpg");
const thumbnail = (photoId: string) => ({ photoId, file });
const sharper = (photoId: string, request: number) => ({ photoId, file, copy: { photoId, request } as SharperCopy });

/** What the workers were asked for and have not answered, oldest first. */
let decoding: { name: string; kept: PhotoRequest["kept"]; answer(sample?: Thumbnail): void; sendSmallCopy(sample: Thumbnail): void; fail(): void; crash(): void }[];
let leavingPage: EventTarget;

/** What browsers say when a program that was loaded crashes. For one that couldn't be loaded, they send another kind. */
class ErrorEvent extends Event {}

class FakeWorker extends EventTarget {
  onmessage?: (event: { data: DecodedPhoto | SmallCopy }) => void;
  onerror?: (event: Event) => void;
  terminate() {}
  postMessage({ photoId, copy, kept }: PhotoRequest) {
    const entry = {
      kept,
      name: copy ? `copy ${copy.request}` : photoId,
      answer: (sample?: Thumbnail) => (remove(), this.onmessage!({ data: { photoId, bitmap: {} as ImageBitmap, width: 1, height: 1, ...(sample && { sample }) } })),
      sendSmallCopy: (sample: Thumbnail) => this.onmessage!({ data: { photoId, small: new Uint8Array(1), width: 1, height: 1, sample, facePicture: undefined, wasKept: false } }),
      fail: () => (remove(), this.onmessage!({ data: { photoId, bitmap: null } })),
      crash: () => {
        remove();
        const event = new ErrorEvent("error");
        this.dispatchEvent(event);
        this.onerror!(event);
      },
    };
    const remove = () => decoding.splice(decoding.indexOf(entry), 1);
    decoding.push(entry);
  }
}

beforeEach(() => {
  decoding = [];
  vi.stubGlobal("Worker", FakeWorker);
  vi.stubGlobal("ErrorEvent", ErrorEvent);
  leavingPage = new EventTarget();
  vi.stubGlobal("addEventListener", leavingPage.addEventListener.bind(leavingPage));
  vi.stubGlobal("removeEventListener", leavingPage.removeEventListener.bind(leavingPage));
  vi.stubGlobal("navigator", { hardwareConcurrency: 4 }); // Three workers.
});
afterEach(() => void vi.unstubAllGlobals());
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

/** A browser whose decoder gives pictures of the size that was asked for, or always as large as they are. */
function stubImageDecoder(givesSmaller: boolean): void {
  vi.stubGlobal("OffscreenCanvas", class { getContext() {} convertToBlob = async () => new Blob(["jpeg"]); });
  vi.stubGlobal("createImageBitmap", async () => ({ close() {} }));
  vi.stubGlobal("ImageDecoder", class {
    asked: { desiredWidth: number; desiredHeight: number };
    constructor(asked: { desiredWidth: number; desiredHeight: number }) { this.asked = asked; }
    decode = async () => ({ image: { displayWidth: givesSmaller ? this.asked.desiredWidth : 16, displayHeight: givesSmaller ? this.asked.desiredHeight : 16, close() {} } });
    close() {}
  });
}

describe("with little memory", () => {
  /** What begins at once, and how many are being decoded a moment later. The modules are new each time, because they remember what the browser can do. */
  async function decodingOnPhone(deviceMemory?: number, hasRunShort = false): Promise<[string[], number]> {
    vi.stubGlobal("navigator", { hardwareConcurrency: 8, deviceMemory });
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    vi.resetModules();
    if (hasRunShort) (await import("../src/save-picture.ts")).saveWithLeastMemory();
    const decoder = (await import("../src/photo-decoder.ts")).createPhotoDecoder(undefined, undefined, true);
    decoder.makeSharperCopies([sharper("1", 1), sharper("2", 2)], () => {});
    decoder.makeThumbnails([..."abcde"].map(thumbnail), () => {});
    const first = names();
    await new Promise((resolve) => setTimeout(resolve, 20));
    return [first, names().length];
  }

  test("two photos at most are decoded at once", async () => {
    expect(await decodingOnPhone()).toEqual([["copy 1", "a"], 2]);
  });
  test("four are, once the browser has shown that it reads them smaller", async () => {
    stubImageDecoder(true);
    expect(await decodingOnPhone()).toEqual([["copy 1", "a"], 4]);
    decoding = [];
    expect(await decodingOnPhone(4)).toEqual([["copy 1", "a"], 4]);
  });
  test("it stays at two where the decoder gives the full size", async () => {
    stubImageDecoder(false);
    expect((await decodingOnPhone())[1]).toBe(2);
  });
  test("it stays at two with 2 GB, and after a save that failed", async () => {
    stubImageDecoder(true);
    expect((await decodingOnPhone(2))[1]).toBe(2);
    decoding = [];
    expect((await decodingOnPhone(8, true))[1]).toBe(2);
  });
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

test("a crashed worker counts as a photo that can't be read, and the rest goes on", async () => {
  const decoder = createPhotoDecoder();
  const decoded: [string, boolean][] = [];
  decoder.makeThumbnails([..."abcd"].map(thumbnail), ({ photoId, bitmap }) => decoded.push([photoId, bitmap !== null]));
  expect(names()).toEqual(["a", "b", "c"]);
  decoding[0]!.crash();
  await new Promise((resolve) => setTimeout(resolve, 10)); // Whether files can be read at all.
  while (decoding.length > 0) decoding[0]!.answer();
  expect(decoded).toEqual([["a", false], ["b", true], ["c", true], ["d", true]]);
});

/** Reading is refused while the page is about to go, as in WebKit. */
let isRefused = false;
const settle = () => vi.advanceTimersByTimeAsync(1);

describe("while the page is about to go", () => {
  let decoded: [string, boolean][];
  beforeEach(() => {
    vi.useFakeTimers();
    isRefused = false;
    vi.stubGlobal("Blob", class { arrayBuffer = async () => { if (isRefused) throw new DOMException("The I/O read operation failed.", "NotReadableError"); }; });
    decoded = [];
    createPhotoDecoder().makeThumbnails([..."abcde"].map(thumbnail), ({ photoId, bitmap }) => decoded.push([photoId, bitmap !== null]));
  });
  afterEach(() => void vi.useRealTimers());

  for (const sign of ["beforeunload", "pagehide"])
    test(`no waiting photo is begun after ${sign}, and none that fails counts as broken`, async () => {
      leavingPage.dispatchEvent(new Event(sign));
      isRefused = true;
      decoding[0]!.answer();
      expect(names()).toEqual(["b", "c"]);
      decoding[0]!.fail();
      decoding[0]!.crash();
      await vi.advanceTimersByTimeAsync(10_000); // The next page takes long to answer.
      expect(names()).toEqual([]);
      leavingPage.dispatchEvent(new Event("pagehide"));
      isRefused = false;
      leavingPage.dispatchEvent(new Event("pageshow"));
      await settle();
      expect(names()).toEqual(["b", "c", "d"]);
      while (decoding.length > 0) decoding[0]!.answer();
      expect(decoded).toEqual([["a", true], ["b", true], ["c", true], ["d", true], ["e", true]]);
    });

  test("when somebody stays after all, everything goes on", async () => {
    leavingPage.dispatchEvent(new Event("beforeunload"));
    isRefused = true;
    while (decoding.length > 0) decoding[0]!.fail();
    await vi.advanceTimersByTimeAsync(3000);
    isRefused = false;
    await vi.advanceTimersByTimeAsync(3000);
    expect(names()).toEqual(["a", "b", "c"]);
    while (decoding.length > 0) decoding[0]!.answer();
    expect(decoded.map(([, isThere]) => isThere)).toEqual(Array(5).fill(true));
  });

  test("a read that is refused without any sign before pauses too", async () => {
    isRefused = true;
    decoding[0]!.fail();
    await settle();
    decoding[0]!.answer();
    expect(names()).toEqual(["c"]);
    isRefused = false;
    await vi.advanceTimersByTimeAsync(1000);
    expect(names()).toEqual(["c", "a", "d"]);
    expect(decoded).toEqual([["b", true]]);
  });

  test("a broken file is still named, once it was tried while files could be read", async () => {
    decoding[0]!.fail();
    await settle();
    expect(decoded).toEqual([["a", false]]);
    leavingPage.dispatchEvent(new Event("beforeunload"));
    decoding[0]!.fail();
    await vi.advanceTimersByTimeAsync(1000);
    decoding.find(({ name }) => name === "b")!.fail();
    await settle();
    expect(decoded).toEqual([["a", false], ["b", false]]);
  });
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

test("a photo whose small copy from an earlier import came before its thumbnail keeps it", () => {
  vi.useFakeTimers();
  try {
    const small: boolean[] = [];
    const decoder = createPhotoDecoder(({ small: copy }) => small.push(copy !== undefined));
    const sample = { width: 1, height: 1, pixels: new Uint8ClampedArray(4) };
    decoder.makeThumbnails([thumbnail("a")], () => {});
    const [worker] = decoding;
    worker!.sendSmallCopy(sample);
    worker!.answer(sample);
    vi.advanceTimersByTime(60_000);
    expect(small).toEqual([true]);
  } finally {
    vi.useRealTimers();
  }
});

test("a photo that is read again after a refused read gets the small copy and the faces of its earlier import", async () => {
  vi.useFakeTimers();
  try {
    let isRefused = true;
    const read = async () => { if (isRefused) throw new DOMException("The I/O read operation failed.", "NotReadableError"); };
    vi.stubGlobal("Blob", class { arrayBuffer = read; });
    const kept = { small: new Uint8Array(1), width: 1, height: 1, faces: [{ x: 0, y: 0, width: 1, height: 1 }] };
    const decoded: boolean[] = [];
    createPhotoDecoder(() => {}, () => read().then(() => kept)).makeThumbnails([thumbnail("a")], ({ bitmap }) => decoded.push(bitmap !== null));
    await settle();
    expect(decoding[0]!.kept).toBeUndefined();
    decoding[0]!.fail();
    await settle();
    expect(names()).toEqual([]);
    isRefused = false;
    await vi.advanceTimersByTimeAsync(1000);
    expect(decoding[0]!.kept).toBe(kept);
    decoding[0]!.answer();
    expect(decoded).toEqual([true]);
  } finally {
    vi.useRealTimers();
  }
});
