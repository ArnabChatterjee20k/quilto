import { describe, expect, it } from "vitest";
import { backgroundLimits, parseBackground, photoColors } from "@quilto/engine";
import type { Background, ImageBackground, PatternBackground, PhotoBackground } from "@quilto/engine";
import {
  colorOf, gradientChoices, hexOf, inCanvasPixels, isSameChoice, nameOf, patternChoices, photoColorChoices, solid, suggestedChoices, tabOf, withAdjustmentsOf,
} from "../src/background-choices.ts";

const gradients = gradientChoices.flatMap(([, choices]) => choices);
const image: ImageBackground = { kind: "image", imageId: "image-0", fit: "tile", blur: 0.2, color: [1, 0, 0, 1], grain: 0.1 };
const photo: PhotoBackground = { kind: "photo", photoId: "photo-0", blur: 0.5, color: [1, 1, 1, 1], grain: 0 };
const red = { width: 2, height: 1, pixels: new Uint8ClampedArray([200, 30, 30, 255, 200, 30, 30, 255]) };
const fromPhotos = photoColorChoices(photoColors([red]));
const nameOfColor = (hex: string) => (hex === "#ffffff" ? "White" : undefined);

describe("the choices", () => {
  it("are all valid, named and different from each other", () => {
    const all = [...gradients, ...patternChoices];
    for (const { background } of all) expect(parseBackground(inCanvasPixels(background, { width: 3000, height: 2000 }))).toMatchObject({ ok: true });
    expect(new Set(all.map(({ name }) => name)).size).toBe(all.length);
    for (const [i, one] of all.entries()) for (const other of all.slice(i + 1)) expect(isSameChoice(one.background, other.background), `${one.name}, ${other.name}`).toBe(false);
    for (const { background } of suggestedChoices) expect(gradients.some((choice) => choice.background === background)).toBe(true);
  });

  it("from photos are none without colors", () => {
    expect(photoColorChoices([])).toEqual([]);
    expect(photoColorChoices(photoColors([{ ...red, pixels: new Uint8ClampedArray(8) }]))).toEqual([]);
    expect(fromPhotos.map(({ background }) => background.kind)).toEqual(["linear-gradient", "mesh", "solid"]);
  });
});

describe("isSameChoice", () => {
  it("ignores what the sliders set, also in a copy", () => {
    const adjusted: Record<string, object> = {
      "linear-gradient": { angle: 7 }, "radial-gradient": { radius: 1.7 }, mesh: {}, pattern: { angle: 7, spacing: 99, size: 0.7 },
    };
    for (const { background } of [...gradients, ...patternChoices]) {
      const other = { ...structuredClone(background), grain: 0.9, ...adjusted[background.kind] } as Background;
      expect(isSameChoice(background, other)).toBe(true);
    }
    expect(isSameChoice(photo, { ...photo, blur: 0 })).toBe(true);
  });

  it("tells other pictures and colors apart", () => {
    expect(isSameChoice(photo, { ...photo, photoId: "photo-1" })).toBe(false);
    expect(isSameChoice(image, { ...image, imageId: "image-1" })).toBe(false);
    expect(isSameChoice(solid("#ffffff"), solid("#fffffe"))).toBe(false);
  });
});

describe("tabOf and nameOf", () => {
  it.each<[Background, string, string]>([
    [solid("#ffffff"), "color", "White"],
    [solid("#123456", 0.5), "color", "#123456"],
    [gradients[0]!.background, "gradient", gradients[0]!.name],
    [fromPhotos[0]!.background, "photo-colors", "From your photos"],
    [fromPhotos[1]!.background, "photo-colors", "From your photos"],
    [{ ...patternChoices[0]!.background, spacing: 90 } as Background, "pattern", patternChoices[0]!.name],
    [{ ...patternChoices[0]!.background, color: colorOf("#123456") } as Background, "pattern", "Dots"],
    [image, "image", "Your image"],
    [photo, "photo", "Blurred photo"],
    [{ ...photo, blur: 0 }, "photo", "Photo"],
    [{ kind: "transparent" }, "none", "Transparent"],
  ])("%o", (background, tab, name) => {
    expect(tabOf(background)).toBe(tab);
    expect(nameOf(background, nameOfColor)).toBe(name);
  });
});

describe("withAdjustmentsOf", () => {
  it("keeps the grain, and how a picture is shown", () => {
    expect(withAdjustmentsOf(image, solid("#ffffff"))).toEqual(solid("#ffffff", 0.1));
    expect(withAdjustmentsOf(image, { ...image, imageId: "image-1", fit: "cover", blur: 0, grain: 0 })).toEqual({ ...image, imageId: "image-1" });
    expect(withAdjustmentsOf(photo, { ...photo, photoId: "photo-1", blur: 0.35 })).toEqual({ ...photo, photoId: "photo-1" });
    // A photo starts blurred, also after a sharp image.
    expect(withAdjustmentsOf(image, photo)).toEqual({ ...photo, grain: 0.1 });
    expect(withAdjustmentsOf(image, { kind: "transparent" })).toEqual({ kind: "transparent" });
    expect(withAdjustmentsOf({ kind: "transparent" }, solid("#ffffff"))).toEqual(solid("#ffffff"));
  });
});

describe("inCanvasPixels", () => {
  it("scales a pattern's spacing, never below the engine's limit, and leaves the rest alone", () => {
    const pattern = patternChoices[0]!.background as PatternBackground;
    expect(inCanvasPixels({ ...pattern, spacing: 30 }, { width: 2000, height: 10 })).toEqual({ ...pattern, spacing: 60 });
    expect(inCanvasPixels(pattern, { width: 1, height: 1 })).toMatchObject({ spacing: backgroundLimits.minSpacing });
    expect(inCanvasPixels(gradients[0]!.background, { width: 1, height: 1 })).toBe(gradients[0]!.background);
  });
});

it("hex colors survive the way to a color and back", () => {
  for (let channel = 0; channel < 256; channel++) {
    const hex = `#${channel.toString(16).padStart(2, "0")}00ff`;
    expect(hexOf(colorOf(hex))).toBe(hex);
  }
});
