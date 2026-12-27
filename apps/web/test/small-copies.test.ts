import { expect, test, vi } from "vitest";
import { keepFacesWithCopy, keepSmallCopy, packCopy, readSmallCopy, unpackCopy } from "../src/small-copies.ts";

test("a small copy comes back as it was, and an empty or broken one doesn't", () => {
  const copy = { small: Uint8Array.of(0x89, 1, 2), width: 4000, height: 3000 };
  expect(unpackCopy(packCopy(copy).buffer)).toEqual(copy);
  expect(unpackCopy(new ArrayBuffer(0))).toBeUndefined();
  expect(unpackCopy(new ArrayBuffer(8))).toBeUndefined();
  expect(unpackCopy(packCopy({ ...copy, width: 0 }).buffer)).toBeUndefined();
  expect(unpackCopy(packCopy({ ...copy, height: 4e9 }).buffer)).toBeUndefined();
});

test("the faces come back with a small copy exactly as they were, and broken ones don't take it with them", () => {
  const copy = { small: Uint8Array.of(0xff, 1, 2), width: 4000, height: 3000 };
  const face = { x: 0.1, y: 1 / 3, width: 0.2, height: 0.30000000000000004 };
  for (const faces of [[], [face], [face, { ...face, x: -0.01 }]]) expect(unpackCopy(packCopy({ ...copy, faces }).buffer)).toEqual({ ...copy, faces });
  expect(unpackCopy(packCopy({ ...copy, faces: [{ ...face, y: NaN }] }).buffer)).toEqual(copy);
  const packed = packCopy({ ...copy, faces: [face] });
  expect(unpackCopy(packed.slice(0, 30).buffer)).toBeUndefined();
  packed[1]!++; // Another version found them.
  expect(unpackCopy(packed.buffer)).toEqual(copy);
});

test("how sharp a photo is comes back too, also without faces", () => {
  const copy = { small: Uint8Array.of(0xff, 1, 2), width: 4000, height: 3000 };
  for (const sharpness of [0, 0.4, 1]) for (const faces of [undefined, [], [{ x: 0.1, y: 0.2, width: 0.3, height: 0.4 }]]) {
    const whole = { ...copy, sharpness, ...(faces && { faces }) };
    expect(unpackCopy(packCopy(whole).buffer)).toEqual(whole);
  }
  const packed = packCopy({ ...copy, sharpness: 1 });
  packed[0] = 255; // Broken, so nobody knows.
  expect(unpackCopy(packed.buffer)).toEqual(copy);
});

test("a small copy from before faces were kept with it still works", () => {
  expect(unpackCopy(Uint8Array.of(0, 0, 15, 160, 0, 0, 11, 184, 0xff, 1, 2).buffer)).toEqual({ small: Uint8Array.of(0xff, 1, 2), width: 4000, height: 3000 });
});

test("faces are added to a small copy that is still being written, and don't bring back one that is gone", async () => {
  const kept = new Map<string, ArrayBuffer>();
  const soon = () => new Promise((resolve) => setTimeout(resolve, 5));
  vi.stubGlobal("window", { smallCopies: {
    read: async (key: string) => kept.get(key) ?? new ArrayBuffer(0),
    keep: async (key: string, copy: Uint8Array<ArrayBuffer>) => void (await soon(), kept.set(key, copy.slice().buffer)),
  } });
  const [file, other] = [new File([], "photo.jpg"), new File([], "other.jpg")];
  const copy = { small: Uint8Array.of(0xff, 1, 2), width: 4000, height: 3000 };
  const faces = [{ x: 0.1, y: 0.2, width: 0.3, height: 0.4 }];
  keepSmallCopy(file, copy, () => {});
  keepFacesWithCopy(file, faces);
  keepFacesWithCopy(other, faces);
  await vi.waitFor(async () => expect(await readSmallCopy(file)).toEqual({ ...copy, faces }));
  expect(kept.size).toBe(1);
  vi.unstubAllGlobals();
});

test("a photo doesn't wait forever for its small copy when the answer is no bytes or none", async () => {
  const file = new File([], "photo.jpg");
  for (const read of [async () => [1, 2, 3], async () => Promise.reject(new Error("The disk is gone"))]) {
    vi.stubGlobal("window", { smallCopies: { read } });
    expect(await readSmallCopy(file)).toBeUndefined();
  }
  vi.unstubAllGlobals();
});
