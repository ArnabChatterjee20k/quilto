import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { smallerBy } from "../src/smaller-decoding.ts";

beforeEach(() => vi.stubGlobal("ImageDecoder", class {}));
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
