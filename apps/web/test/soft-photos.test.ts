import { expect, it } from "vitest";
import type { PhotoCrop, PhotoStyle } from "@quilto/engine";
import { collageFrom, sheetOf, startingChoices } from "../src/collage-choices.ts";
import type { ChosenSize } from "../src/collage-choices.ts";
import { pictureDpi } from "../src/picture.ts";
import { softPhotos } from "../src/soft-photos.ts";

const poster: ChosenSize = { width: 40, height: 30, unit: "cm" };

/** Photos with these widths, all square in squares with these sides in canvas pixels. */
function soft(photoWidths: number[], sides: number[], { size = poster, scale = 1, crops = [] as PhotoCrop[], photoStyle = {} as PhotoStyle } = {}): number[] {
  const collage = collageFrom({ ...startingChoices, size, photoStyle }, photoWidths.length);
  const photos = photoWidths.map((width) => ({ file: undefined as never, width, height: width }));
  return softPhotos({ collage, photos, placements: new Float32Array(sides.flatMap((side) => [0, 0, side, side])), crops }, scale, pictureDpi(collage, scale, sheetOf(size)));
}

it("finds the photos with under 150 of their own pixels for each inch of their place", () => {
  expect(soft([320, 320, 1500, 1490], [2700, 300, 3000, 3000])).toEqual([0, 3]);
});

it("is the same for a sheet when the file has fewer pixels, but not when it prints larger with more of them", () => {
  expect([0.5, 1, 2].map((scale) => soft([1400, 1600], [3000, 3000], { scale }))).toEqual([[0], [0], [0, 1]]);
  expect([0.5, 1, 2].map((scale) => soft([1000], [1500], { scale, size: "Photo 3:2" }))).toEqual([[], [], [0]]);
});

it("counts only what shows of a photo, and only the place inside its frame", () => {
  expect(soft([1600, 1600], [3000, 3000], { crops: [{ zoom: 2 }] })).toEqual([0]);
  expect(soft([1450], [3000])).toEqual([0]);
  expect(soft([1450], [3000], { photoStyle: { frame: { kind: "border", width: 100, color: [1, 1, 1, 1] } } })).toEqual([]);
});
