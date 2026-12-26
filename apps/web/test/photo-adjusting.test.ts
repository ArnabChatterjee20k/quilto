import { afterEach, expect, it, vi } from "vitest";
import { adjustingWorkersFor } from "../src/photo-adjusting.ts";

afterEach(() => vi.unstubAllGlobals());

it("starts workers for effects in a smaller picture than for filters", () => {
  vi.stubGlobal("navigator", { hardwareConcurrency: 8 });
  const usual = { width: 3322, height: 2215 }, small = { width: 1200, height: 800 }, large = { width: 4000, height: 3000 };
  expect([small, usual, large].map((size) => adjustingWorkersFor(size, false))).toEqual([0, 0, 4]);
  expect([small, usual, large].map((size) => adjustingWorkersFor(size, true))).toEqual([0, 4, 4]);
});

it("starts none when there is only one core", () => {
  vi.stubGlobal("navigator", { hardwareConcurrency: 1 });
  expect(adjustingWorkersFor({ width: 4000, height: 3000 }, true)).toBe(0);
});
