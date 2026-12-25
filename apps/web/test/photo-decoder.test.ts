import type { SharperCopy } from "@quilto/renderer";
import { beforeEach, expect, test, vi } from "vitest";
import { createPhotoDecoder } from "../src/photo-decoder.ts";
import type { DecodedPhoto, PhotoRequest } from "../src/photo-worker.ts";

const file = new File([], "photo.jpg");
const thumbnail = (photoId: string) => ({ photoId, file });
const sharper = (photoId: string, request: number) => ({ photoId, file, copy: { photoId, request } as SharperCopy });

/** What the workers were asked for and have not answered, oldest first. */
let decoding: { name: string; answer(): void; crash(): void }[];

class FakeWorker {
  addEventListener() {}
  onmessage?: (event: { data: DecodedPhoto }) => void;
  onerror?: () => void;
  terminate() {}
  postMessage({ photoId, copy }: PhotoRequest) {
    const entry = {
      name: copy ? `copy ${copy.request}` : photoId,
      answer: () => (remove(), this.onmessage!({ data: { photoId, bitmap: {} as ImageBitmap, width: 1, height: 1 } })),
      crash: () => (remove(), this.onerror!()),
    };
    const remove = () => decoding.splice(decoding.indexOf(entry), 1);
    decoding.push(entry);
  }
}

beforeEach(() => {
  decoding = [];
  vi.stubGlobal("Worker", FakeWorker);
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
