import { describe, expect, test } from "vitest";
import {
  coverCrop, LAYER_BYTES, LAYER_SIZE, MAX_CHUNKS, nextChunkLayers, SLOT_BYTES, SLOT_SIZE, slotsInChunk, writeSlotPixels,
} from "../src/thumbnail-atlas.ts";

describe("coverCrop", () => {
  test("crops the sides of a wide photo in a square cell", () => {
    expect(coverCrop(128, 64, 50, 50, undefined, "rectangle")).toEqual([32, 0, 64, 64]);
  });
  test("takes a third of a tall photo's lost height off the top, but at most 8% of the photo", () => {
    expect(coverCrop(100, 121, 100, 100, undefined, "rectangle")).toEqual([0, 7, 100, 100]);
    expect(coverCrop(100, 200, 200, 100, undefined, "rectangle")).toEqual([0, 16, 100, 50]);
  });
  test("takes less off the top in a hexagon or circle, with the same limit", () => {
    for (const outline of ["hexagon", "circle"] as const) {
      expect(coverCrop(100, 140, 100, 100, undefined, outline)).toEqual([0, 5, 100, 100]);
      expect(coverCrop(100, 400, 100, 100, undefined, outline)).toEqual([0, 32, 100, 100]);
    }
  });
  test("keeps the whole photo when the shapes match", () => {
    expect(coverCrop(120, 80, 30, 20, undefined, "rectangle")).toEqual([0, 0, 120, 80]);
  });
  test("keeps the cell's proportions and stays inside the photo", () => {
    for (const [width, height, cellWidth, cellHeight] of [[128, 85, 33, 71], [1, 128, 90, 7], [97, 128, 41, 40]] as const) {
      const [x, y, cropWidth, cropHeight] = coverCrop(width, height, cellWidth, cellHeight, undefined, "rectangle");
      expect(cropWidth / cropHeight).toBeCloseTo(cellWidth / cellHeight, 6);
      expect(Math.min(x, y)).toBe(0);
      expect(x * 2 + cropWidth).toBeCloseTo(width, 6);
      expect(y).toBeCloseTo(Math.min((height - cropHeight) / 3, height * 0.08), 6);
    }
  });
});

describe("atlas slots", () => {
  test("gives every slot of a chunk its own place, first place on top of the stack", () => {
    const slots = slotsInChunk(3, 4);
    expect(slots).toHaveLength(256);
    expect(slots.at(-1)).toEqual({ chunk: 3, layer: 0, x: 0, y: 0 });
    expect(new Set(slots.map((slot) => `${slot.layer} ${slot.x} ${slot.y}`)).size).toBe(256);
    for (const { layer, x, y } of slots) {
      expect(layer).toBeLessThan(4);
      expect(Math.max(x, y)).toBeLessThanOrEqual(LAYER_SIZE - SLOT_SIZE);
    }
  });

  test("holds 5,000 photos with little waste and stays within the limits every WebGL2 device has", () => {
    const chunkLayers: number[] = [];
    let chunksFor5000 = 0;
    while (chunkLayers.length < MAX_CHUNKS) {
      chunkLayers.push(nextChunkLayers(chunkLayers));
      const capacity = chunkLayers.reduce((sum, layers) => sum + layers, 0) * 64;
      if (capacity >= 5000 && !chunksFor5000) {
        chunksFor5000 = chunkLayers.length;
        expect(capacity).toBeLessThan(5000 * 1.25);
      }
    }
    expect(chunksFor5000).toBeGreaterThan(0);
    expect(Math.max(...chunkLayers)).toBeLessThanOrEqual(256);
  });
});

describe("writeSlotPixels", () => {
  const slot = new Uint8Array(SLOT_BYTES);
  const pixel = (index: number) => [...slot.subarray(index * 4, index * 4 + 4)];

  test("sizes the slot for all its mipmaps", () => {
    expect(SLOT_BYTES).toBe((4 ** 8 - 1) / 3 * 4);
    expect(LAYER_BYTES).toBe(SLOT_BYTES * 64);
  });

  test("repeats the last row and column through the square", () => {
    writeSlotPixels(new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255]), 2, 1, slot);
    expect(pixel(0)).toEqual([255, 0, 0, 255]);
    expect(pixel(127)).toEqual([0, 255, 0, 255]);
    expect(pixel(127 * 128)).toEqual([255, 0, 0, 255]);
    expect(pixel(128 * 128)).toEqual([128, 128, 0, 255]);
  });

  test("averages premultiplied colours, so hidden colour never shows", () => {
    const pixels = new Uint8ClampedArray(128 * 128 * 4);
    for (let i = 0; i < 128 * 128; i++) pixels.set(i % 2 ? [255, 255, 255, 0] : [200, 0, 0, 255], i * 4);
    writeSlotPixels(pixels, 128, 128, slot);
    expect(pixel(128 * 128)).toEqual([100, 0, 0, 128]);
    expect(pixel(SLOT_BYTES / 4 - 1)).toEqual([100, 0, 0, 128]);
  });
});
