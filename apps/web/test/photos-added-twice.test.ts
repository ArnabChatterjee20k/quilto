import { noAdjustments } from "@quilto/engine";
import { expect, test } from "vitest";
import { photoReplaced, photosSwapped, startingChoices, withoutPhotos } from "../src/collage-choices.ts";
import type { CollageChoices } from "../src/collage-choices.ts";
import { copiesToTakeOut } from "../src/photos-added-twice.ts";

/** a, b and c, and later a and b once more. */
const twice: CollageChoices = { ...startingChoices, photoIds: ["a", "b", "c", "a2", "b2"] };
const olderIds = new Map([["a2", ["a"]], ["b2", ["b"]]]);
const without = (choices: CollageChoices, ...ids: string[]) => withoutPhotos(choices, new Set(ids));

test("copies go while the older ones are there", () => {
  expect(copiesToTakeOut(twice, olderIds)).toEqual(["a2", "b2"]);
  expect(copiesToTakeOut(without(twice, "c"), olderIds)).toEqual(["a2", "b2"]);
});

test("a copy stays when the older one was removed or replaced, and one that is gone doesn't count", () => {
  expect(copiesToTakeOut(without(twice, "a"), olderIds)).toEqual(["b2"]);
  expect(copiesToTakeOut(photoReplaced(twice, "b", "new", 1), olderIds)).toEqual(["a2"]);
  expect(copiesToTakeOut(without(twice, "a", "b"), olderIds)).toEqual([]);
  expect(copiesToTakeOut(without(twice, "a2"), olderIds)).toEqual(["b2"]);
  expect(copiesToTakeOut({ ...twice, photoIds: [] }, olderIds)).toEqual([]);
});

test("of three equal photos one always stays, whichever were removed before", () => {
  const choices = { ...startingChoices, photoIds: ["a", "a2", "a3", "a4"] };
  const older = new Map([["a2", ["a"]], ["a3", ["a", "a2"]], ["a4", ["a", "a2"]]]); // The last two came together.
  for (let gone = 0; gone < 16; gone++) {
    const photoIds = choices.photoIds.filter((_, i) => (gone & (1 << i)) === 0);
    const going = copiesToTakeOut({ ...choices, photoIds }, older);
    const left = photoIds.filter((id) => !going.includes(id));
    if (photoIds.length > 0) expect(left.length, `${photoIds}`).toBeGreaterThan(0);
    if (photoIds.includes("a")) expect(left).toEqual(["a"]);
    if (photoIds[0] === "a2") expect(left).toEqual(["a2"]);
  }
});

test("a copy that the person did something with stays", () => {
  const changes: Partial<CollageChoices>[] = [
    { lockedPhotoIds: ["a2"] },
    { largePhotoIds: ["a2"] },
    { crops: { a2: { x: 0.5, y: 0.5, zoom: 2 } } as unknown as CollageChoices["crops"] },
    { ownAdjustments: { a2: { ...noAdjustments, brightness: 20 } } },
    { captions: { a2: { words: "Grandma" } } },
    { background: { kind: "photo", photoId: "a2" } as unknown as CollageChoices["background"] },
  ];
  for (const change of changes) expect(copiesToTakeOut({ ...twice, ...change }, olderIds), Object.keys(change)[0]).toEqual(["b2"]);
});

test("a copy that was moved by hand stays until that is undone", () => {
  const swapped = { ...twice, ...photosSwapped(twice, "a2", "c") };
  const places = new Map([["a2", { photoIds: twice.photoIds, tile: undefined }]]);
  expect(copiesToTakeOut(swapped, olderIds, places)).toEqual(["b2"]);
  expect(copiesToTakeOut(twice, olderIds, places)).toEqual(["a2", "b2"]);
});
