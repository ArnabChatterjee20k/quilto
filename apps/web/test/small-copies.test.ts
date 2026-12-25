import { expect, test, vi } from "vitest";
import { packCopy, readSmallCopy, unpackCopy } from "../src/small-copies.ts";

test("a small copy comes back as it was, and an empty or broken one doesn't", () => {
  const copy = { small: Uint8Array.of(0x89, 1, 2), width: 4000, height: 3000 };
  expect(unpackCopy(packCopy(copy).buffer)).toEqual(copy);
  expect(unpackCopy(new ArrayBuffer(0))).toBeUndefined();
  expect(unpackCopy(new ArrayBuffer(8))).toBeUndefined();
  expect(unpackCopy(packCopy({ ...copy, width: 0 }).buffer)).toBeUndefined();
  expect(unpackCopy(packCopy({ ...copy, height: 4e9 }).buffer)).toBeUndefined();
});

test("a photo doesn't wait forever for its small copy when the answer is no bytes or none", async () => {
  const file = new File([], "photo.jpg");
  for (const read of [async () => [1, 2, 3], async () => Promise.reject(new Error("The disk is gone"))]) {
    vi.stubGlobal("window", { smallCopies: { read } });
    expect(await readSmallCopy(file)).toBeUndefined();
  }
  vi.unstubAllGlobals();
});
