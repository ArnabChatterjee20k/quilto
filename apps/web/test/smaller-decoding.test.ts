import { afterEach, beforeEach, expect, it, vi } from "vitest";

/** `honors` as Chromium, else as Safari, which gives the photo in full. */
async function decoding(honors: boolean): Promise<typeof import("../src/smaller-decoding.ts")> {
  vi.stubGlobal("OffscreenCanvas", class {
    getContext = () => {};
    convertToBlob = async () => new Blob();
  });
  vi.stubGlobal("createImageBitmap", async () => ({ close() {} }));
  vi.stubGlobal("ImageDecoder", class {
    readonly wanted: { readonly desiredWidth: number; readonly desiredHeight: number };
    constructor(wanted: { desiredWidth: number; desiredHeight: number }) { this.wanted = wanted; }
    close() {}
    decode = async () => ({ image: { displayWidth: honors ? this.wanted.desiredWidth : 16, displayHeight: honors ? this.wanted.desiredHeight : 16, close() {} } });
  });
  vi.resetModules();
  const module = await import("../src/smaller-decoding.ts");
  expect(await module.tryReadingSmaller()).toBe(honors);
  return module;
}

let smallerBy: typeof import("../src/smaller-decoding.ts").smallerBy;
beforeEach(async () => ({ smallerBy } = await decoding(true)));
afterEach(() => vi.unstubAllGlobals());

const photo = (width: number, height: number, type = "image/jpeg") => ({ file: new File([], "a", { type }), width, height });

it("reads a photo no smaller than its place, and only at sizes that divide evenly", () => {
  expect([1.9, 2, 3.9, 4, 7.9, 8, 50].map((times) => smallerBy(photo(4000, 3000), times))).toEqual([1, 2, 2, 4, 4, 8, 8]);
  expect(smallerBy(photo(4001, 3000), 8)).toBe(1);
  expect(smallerBy(photo(4000, 3000, "image/png"), 8)).toBe(1);
});

it("reads one that is hardly larger than its place at the next larger size, when there is memory for it", () => {
  const most = 16_000_000;
  expect([2, 2.9, 3, 4, 5.9, 6, 8, 11, 12].map((times) => smallerBy(photo(4000, 3000), times, most))).toEqual([1, 1, 2, 2, 2, 4, 4, 4, 8]);
  expect([2, 4].map((times) => smallerBy(photo(8000, 6000), times, most))).toEqual([2, 2]); // 48 megapixels are too many, 12 aren't.
});

it("reads every photo in full where the browser takes no notice of the size", async () => {
  const { smallerBy: inSafari } = await decoding(false);
  expect(inSafari(photo(4000, 3000), 8)).toBe(1);
});
