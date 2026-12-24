import { describe, expect, it } from "vitest";
import type { Background, PhotoCrop, PhotoStyle } from "@quilto/engine";
import { collageFrom, sheetOf, startingChoices } from "../src/collage-choices.ts";
import type { ChosenSize } from "../src/collage-choices.ts";
import { pictureDpi } from "../src/picture.ts";
import { blurForSoftBackground, softPhotos } from "../src/soft-photos.ts";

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

describe("blurForSoftBackground", () => {
  const image = { kind: "image", imageId: "i", fit: "cover", blur: 0, color: [1, 1, 1, 1], grain: 0 } as const;
  const photo = { kind: "photo", photoId: "p", blur: 0, color: [1, 1, 1, 1], grain: 0 } as const;
  /** The poster has 4724 x 3543 pixels. `covered` is how much of its width photos cover. */
  function blurFor(side: number, background: Background = image, { covered = 0.5, scale = 1 } = {}): number | undefined {
    const collage = { ...collageFrom({ ...startingChoices, size: poster }, 1), background };
    const placements = new Float32Array([0, 0, collage.canvas.width * covered, collage.canvas.height]);
    return blurForSoftBackground({ collage, placements, angles: undefined, backgroundPhoto: { file: undefined as never, width: side, height: side } }, scale, pictureDpi(collage, scale, sheetOf(poster)));
  }

  const isSoft = (...about: Parameters<typeof blurFor>) => blurFor(...about) !== undefined;

  it("finds a picture with under 150 of its own pixels for each inch", () => {
    for (const background of [image, photo]) expect([320, 2350, 2370, 4000].map((side) => isSoft(side, background))).toEqual([true, true, false, false]);
    expect(isSoft(4000, image, { scale: 2 })).toBe(true);
  });

  it("counts how large the picture is shown", () => {
    expect([1760, 1780].map((side) => isSoft(side, { ...image, fit: "contain" }))).toEqual([true, false]);
    expect(isSoft(320, { ...image, fit: "tile" })).toBe(false); // Never larger than it is.
    expect(isSoft(320, { ...image, fit: "tile" }, { scale: 2.1 })).toBe(true);
  });

  it("asks for as much blur as hides the picture's own pixels, and no more", () => {
    // Each pixel of the smaller one is 14.8 canvas pixels wide, and 1 % of blur reaches 3.5.
    expect([320, 1600, 2350, 10].map((side) => blurFor(side))).toEqual([0.05, 0.01, 0.01, 1]);
    for (const background of [image, photo]) {
      expect(blurFor(320, { ...background, blur: 0.04 })).toBe(0.05);
      expect(blurFor(320, { ...background, blur: 0.05 })).toBeUndefined();
    }
  });

  it("says nothing about blur, other backgrounds and a picture that hardly shows", () => {
    expect(isSoft(320, { ...image, blur: 0.35 })).toBe(false);
    expect(isSoft(320, { kind: "solid", color: [1, 1, 1, 1], grain: 0 })).toBe(false);
    expect([0.9, 0.98].map((covered) => isSoft(320, photo, { covered }))).toEqual([true, false]);
  });
});
