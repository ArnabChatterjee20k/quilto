import { expect, test } from "vitest";
import type { FaceBox } from "@quilto/engine";
import { groupsWith, kindsText, sortOut, sortText } from "../src/sorting-out.ts";
import type { MeasuredPhotos } from "../src/sorting-out.ts";

interface Known {
  readonly light?: number;
  readonly sharpness?: number;
  readonly faces?: number;
  readonly like?: readonly string[];
  readonly size?: readonly [number, number];
}

const face: FaceBox = { x: 0.4, y: 0.4, width: 0.2, height: 0.2 };

/** `like` is true in both ways, as in the page. */
function groupsOf(photos: Readonly<Record<string, Known>>) {
  const ids = Object.keys(photos);
  const measured: MeasuredPhotos = {
    pictureOf(id) {
      const { light = 120, sharpness, size: [width, height] = [4000, 3000] } = photos[id]!;
      return { sample: { width: 2, height: 1, pixels: new Uint8ClampedArray([light, light, light, 255, light, light, light, 255]) }, width, height, ...(sharpness !== undefined && { sharpness }) };
    },
    facesOf: (id) => photos[id]!.faces === undefined ? undefined : Array.from({ length: photos[id]!.faces! }, () => face),
    nearlySameAs: (id) => ids.filter((other) => photos[id]!.like?.includes(other) || photos[other]!.like?.includes(id)),
  };
  return sortOut(ids, measured).map(({ kind, photoIds }) => `${kind} ${photoIds.join("")}`);
}

test("of alike photos, the best has everybody in it, then it is sharp, then not too bright", () => {
  expect(groupsOf({ a: { like: ["b", "c"] }, b: { like: ["c"] }, c: {} })).toEqual(["alike abc"]);
  expect(groupsOf({ a: { faces: 1, sharpness: 1, like: ["b"] }, b: { faces: 2, sharpness: 0.8 } })).toEqual(["alike ba"]);
  expect(groupsOf({ a: { sharpness: 0.7, like: ["b"] }, b: { sharpness: 0.95 } })).toEqual(["alike ba"]);
  expect(groupsOf({ a: { light: 255, sharpness: 1, like: ["b"] }, b: { sharpness: 0.8 } })).toEqual(["alike ba"]);
  expect(groupsOf({ a: { light: 5, faces: 1, like: ["b"] }, b: { faces: 0 } })).toEqual(["alike ba"]);
  expect(groupsOf({ a: { sharpness: 0.93, like: ["b"] }, b: { sharpness: 0.94 } })).toEqual(["alike ab"]); // Nobody sees that.
});

test("all of a group look like the best one, so a long series falls apart instead of joining strangers", () => {
  expect(groupsOf({ a: { like: ["b"] }, b: { like: ["c"] }, c: { like: ["d"] }, d: { like: ["e"] }, e: {} })).toEqual(["alike bac", "alike de"]);
});

test("a photo that was cut or turned is another picture", () => {
  expect(groupsOf({ a: { like: ["b"] }, b: { size: [3000, 4000] } })).toEqual([]);
  expect(groupsOf({ a: { like: ["b"] }, b: { size: [4032, 3024] } })).toEqual(["alike ab"]);
});

test("each photo is in one group: alike, or else very dark, or else blurry", () => {
  expect(groupsOf({ a: { sharpness: 0.4 }, b: { light: 5, sharpness: 0.3 }, c: { sharpness: 0.4, like: ["d"] }, d: {}, e: {}, f: { sharpness: 0.5 } })).toEqual(["alike dc", "blurry af", "dark b"]);
  expect(groupsOf({ a: {}, b: { sharpness: 1 } })).toEqual([]); // Not measured is not blurry.
  expect(groupsOf({})).toEqual([]);
});

test("the line says what is there", () => {
  const [alike, blurry, dark] = [{ kind: "alike", photoIds: ["a", "b"] }, { kind: "blurry", photoIds: ["c"] }, { kind: "dark", photoIds: ["d"] }] as const;
  expect(sortText([alike, alike, blurry])).toBe("5 photos look alike or blurry.");
  expect(sortText([dark])).toBe("1 photo looks dark.");
  expect(kindsText([alike, blurry, dark])).toBe("alike, blurry or dark");
  expect(groupsWith(new Set(["a", "c"]), [alike, blurry, dark])).toEqual([blurry]);
});
