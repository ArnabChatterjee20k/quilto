import type { CollageSticker } from "@quilto/engine";
import { expect, test } from "vitest";
import { createThingsOnPhotos } from "../src/things-on-photos.ts";

const canvas = { width: 1000, height: 1000 };
const placed = (all: Record<string, readonly [x: number, y: number, width: number, height: number]>) => ({ canvas, ids: Object.keys(all), placements: Float32Array.from(Object.values(all).flat()), angles: undefined });
/** In the middle of the upper edge of a photo at 100, 200 that is 300 wide. */
const tape: CollageSticker = { id: "tape", drawing: "paper-tape", x: 0.25, y: 0.2, size: 0.15, angle: -2, color: [1, 1, 1, 1], findsPlace: true, fromPreset: true };
const start = placed({ a: [100, 200, 300, 400], b: [500, 200, 300, 400] });

test("tape goes with its photo, also to the place of another one, and stays the same while nothing moves", () => {
  const things = createThingsOnPhotos(), stickers = [tape];
  expect(things.follow(stickers, ["a", "b"], start)).toBe(stickers);
  expect(things.follow(stickers, ["a", "b"], start)).toBe(stickers);
  const swapped = things.follow(stickers, ["b", "a"], placed({ b: [100, 200, 300, 400], a: [500, 200, 300, 400] }));
  expect(swapped[0]!.x).toBeCloseTo(0.65);
  const smaller = things.follow(swapped, ["b", "a"], placed({ b: [100, 200, 300, 400], a: [500, 600, 150, 200] }));
  expect(smaller[0]).toMatchObject({ y: expect.closeTo(0.6), x: expect.closeTo(0.575), size: expect.closeTo(0.075) });
});

test("it goes away with its photo, and stays on the one that comes in its place", () => {
  const things = createThingsOnPhotos(), stickers = [tape];
  things.follow(stickers, ["a", "b"], start);
  expect(things.follow(stickers, ["b"], placed({ b: [100, 200, 600, 700] }))).toEqual([]);
  expect(things.follow(stickers, [], placed({}))).toEqual([]);
  expect(things.follow(stickers, ["c", "b"], placed({ c: [100, 300, 300, 400], b: [500, 200, 300, 400] }))[0]!.y).toBeCloseTo(0.3);
});

test("what somebody moved or added stays, and nothing changes while photos are missing or shown many times", () => {
  const things = createThingsOnPhotos(), own = [{ ...tape, fromPreset: undefined, findsPlace: undefined } as unknown as CollageSticker, { ...tape, id: "pencil", drawing: "pencil" } as CollageSticker], stickers = [tape];
  things.follow(own, ["a", "b"], start);
  things.follow(stickers, ["a", "b"], start);
  expect(things.follow(own, ["b"], placed({ b: [0, 0, 600, 700] }))).toBe(own);
  expect(things.follow(stickers, ["a", "b"], placed({ b: [0, 0, 600, 700] }))).toBe(stickers);
  expect(things.follow(stickers, ["a"], placed({ a: [0, 0, 60, 70] }))[0]!.x).toBeCloseTo(0.03);
});

test("in another color it still goes with its photo, but one that somebody added near a photo doesn't", () => {
  const things = createThingsOnPhotos(), { fromPreset: _, ...own } = tape, blue = [{ ...own, color: [0, 0, 1, 1] } as CollageSticker], added = [{ ...own, angle: 0, y: 0.25 } as CollageSticker];
  things.follow(blue, ["a", "b"], start);
  things.follow(added, ["a", "b"], start);
  expect([blue[0]!, added[0]!].map(things.isOnPhoto)).toEqual([true, false]);
  const later = placed({ a: [100, 400, 300, 400], b: [500, 200, 300, 400] });
  expect(things.follow(blue, ["a", "b"], later)[0]).toMatchObject({ y: expect.closeTo(0.4), color: [0, 0, 1, 1] });
  expect(things.follow(added, ["a", "b"], later)).toBe(added);
});

test("tape that was left behind in an older collage stays until its photo moves", () => {
  const things = createThingsOnPhotos(), behind = [{ ...tape, y: 0.3 }];
  expect(things.follow(behind, ["a", "b"], start)).toBe(behind);
  expect(things.follow(behind, ["a", "b"], placed({ a: [100, 400, 300, 400], b: [500, 200, 300, 400] }))[0]!.y).toBeCloseTo(0.5);
});
