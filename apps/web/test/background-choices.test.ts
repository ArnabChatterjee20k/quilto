import { describe, expect, it } from "vitest";
import { backgroundLimits, collagePresets, parseBackground, photoColors, surfaceNames } from "@quilto/engine";
import type { Background, GlowBackground, ImageBackground, PatternBackground, PhotoBackground } from "@quilto/engine";
import {
  blendsWithPage, colorOf, colorsOf, glowChoices, gradientChoices, hexOf, inCanvasPixels, isSameChoice, nameOf, patternChoices, photoColorChoices, solid, suggestedChoices, surfaceChoices, tabOf, unadjusted, withAdjustmentsOf,
} from "../src/background-choices.ts";

const gradients = gradientChoices.flatMap(([, choices]) => choices);
const image: ImageBackground = { kind: "image", imageId: "image-0", fit: "tile", blur: 0.2, color: [1, 0, 0, 1], grain: 0.1 };
const photo: PhotoBackground = { kind: "photo", photoId: "photo-0", blur: 0.5, color: [1, 1, 1, 1], grain: 0 };
const red = { width: 2, height: 1, pixels: new Uint8ClampedArray([200, 30, 30, 255, 200, 30, 30, 255]) };
const fromPhotos = photoColorChoices(photoColors([red]));
const nameOfColor = (hex: string) => (hex === "#ffffff" ? "White" : undefined);

describe("the choices", () => {
  it("are all valid, named and different from each other", () => {
    const all = [...gradients, ...glowChoices, ...patternChoices, ...surfaceChoices];
    for (const { background } of all) expect(parseBackground(inCanvasPixels(background, { width: 3000, height: 2000 }))).toMatchObject({ ok: true });
    expect(new Set(all.map(({ name }) => name)).size).toBe(all.length);
    for (const [i, one] of all.entries()) for (const other of all.slice(i + 1)) expect(isSameChoice(one.background, other.background), `${one.name}, ${other.name}`).toBe(false);
    for (const { background } of suggestedChoices) expect(gradients.some((choice) => choice.background === background)).toBe(true);
  });

  it("have every gradient, pattern and surface of the presets, so that each has its name", () => {
    for (const { name, background } of collagePresets)
      if (typeof background !== "string" && background.kind !== "solid") expect([...gradients, ...patternChoices, ...surfaceChoices].some((choice) => isSameChoice(choice.background, background)), name).toBe(true);
  });

  it("have every surface once", () => {
    expect(surfaceChoices.map(({ background }) => "surface" in background && background.surface)).toEqual(surfaceNames);
  });

  it("keep the name of a surface in the person's color, and offer its usual one again", () => {
    const [oak] = surfaceChoices;
    const blue = { ...oak!.background, color: colorOf("#263b5e") } as Background;
    expect(nameOf(blue, nameOfColor)).toBe("Light oak");
    expect(isSameChoice(blue, oak!.background)).toBe(false);
    expect(unadjusted(blue)).toEqual(oak!.background);
    expect(tabOf(blue)).toBe("surface");
  });

  it("keep their names in a kept collage", () => {
    for (const { name, background } of [...gradients, ...glowChoices, ...patternChoices, ...surfaceChoices]) expect(nameOf(JSON.parse(JSON.stringify(background)) as Background, nameOfColor)).toBe(name);
    expect(nameOf(collagePresets.find(({ id }) => id === "birthday")!.background as Background, nameOfColor)).toBe("Party dots");
  });

  it("from photos are none without colors", () => {
    expect(photoColorChoices([])).toEqual([]);
    expect(photoColorChoices(photoColors([{ ...red, pixels: new Uint8ClampedArray(8) }]))).toEqual([]);
    expect(fromPhotos.map(({ background }) => background.kind)).toEqual(["linear-gradient", "mesh", "solid"]);
  });
});

describe("unadjusted", () => {
  it("is the choice before anybody moved a slider", () => {
    for (const { background } of [...gradients, ...patternChoices, ...surfaceChoices]) {
      expect(unadjusted(background)).toEqual(background);
      expect(unadjusted({ ...background, grain: 0.4, ...(background.kind === "pattern" && { spacing: 99, angle: 7 }), ...(background.kind === "surface" && { centimeter: 99, angle: 7 }) } as Background)).toEqual(background);
    }
    expect(unadjusted(photo)).toEqual({ ...photo, blur: 0.35 });
    expect(unadjusted(image)).toEqual({ ...image, blur: 0, grain: 0 });
    expect(unadjusted(solid("#123456", 0.2))).toEqual(solid("#123456"));
    const own = { ...(patternChoices.find(({ name }) => name === "Pencil lines")!.background as PatternBackground), color: colorOf("#123456") };
    expect(unadjusted(own)).toMatchObject({ kind: "pattern", shape: "lines" });
  });
});

describe("isSameChoice", () => {
  it("ignores what the sliders set, also in a copy", () => {
    const adjusted: Record<string, object> = {
      "linear-gradient": { angle: 7 }, "radial-gradient": { radius: 1.7 }, mesh: {}, pattern: { angle: 7, spacing: 99, size: 0.7 }, surface: { angle: 7, centimeter: 99 },
    };
    for (const { background } of [...gradients, ...patternChoices, ...surfaceChoices]) {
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
    [solid("#123456", 0.5), "color", "Dark blue"],
    [gradients[0]!.background, "gradient", gradients[0]!.name],
    [fromPhotos[0]!.background, "photo-colors", "Photo colors"],
    [fromPhotos[1]!.background, "photo-colors", "Photo colors"],
    [{ ...patternChoices[0]!.background, spacing: 90 } as Background, "pattern", patternChoices[0]!.name],
    [{ ...patternChoices[0]!.background, color: colorOf("#123456") } as Background, "pattern", "Dots"],
    [image, "image", "Other image"],
    [photo, "photo", "Your photo, blurred"],
    [{ ...photo, blur: 0 }, "photo", "Your photo"],
    [{ kind: "transparent" }, "none", "Transparent"],
  ])("%o", (background, tab, name) => {
    expect(tabOf(background)).toBe(tab);
    expect(nameOf(background, nameOfColor)).toBe(name);
  });
});

it("a glow in colors of the person's own keeps its name and place, and goes back to its usual angle", () => {
  for (const { name, background } of glowChoices as readonly { name: string; background: GlowBackground }[]) {
    const turned: Background = { ...background, angle: 120, grain: 0.3 };
    const own: Background = { ...turned, second: [0, 1, 0, 1] };
    expect(isSameChoice(background, turned)).toBe(true);
    for (const part of ["color", "first", "second"]) expect(isSameChoice(background, { ...background, [part]: [0, 1, 0, 1] } as Background), part).toBe(false);
    for (const one of [turned, own]) {
      expect(tabOf(one)).toBe("glow");
      expect(nameOf(one, nameOfColor)).toBe(name);
      expect(unadjusted(one)).toEqual(background);
    }
    expect(colorsOf(own)).toEqual([background.color, background.first, [0, 1, 0, 1]]);
    expect(blendsWithPage(own, undefined, colorOf("#101011")), name).toBe(hexOf(background.color) !== "#ffffff");
  }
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

describe("blendsWithPage", () => {
  const page = colorOf("#161617");
  const blends = (background: Background, pixels?: number[][]) => blendsWithPage(background, pixels && new Uint8ClampedArray(pixels.flat()), page);

  it("is for colors as dark as the page, whatever their hue", () => {
    for (const hex of ["#161617", "#000000", "#181416", "#1f1f1f", "#101828"]) expect(blends(solid(hex)), hex).toBe(true);
    for (const hex of ["#ffffff", "#263b5e", "#4b5560", "#b8472f", "#808080"]) expect(blends(solid(hex)), hex).toBe(false);
  });

  it("looks at every color of a gradient and a pattern, and never minds the checkerboard", () => {
    const pattern = patternChoices[0]!.background as PatternBackground;
    expect(blends(pattern)).toBe(false);
    expect(blends({ ...pattern, shapeColor: page })).toBe(true);
    expect(blends({ kind: "linear-gradient", angle: 0, grain: 0, stops: [{ color: [1, 1, 1, 1], position: 0 }, { color: page, position: 1 }] })).toBe(true);
    expect(blends({ kind: "transparent" })).toBe(false);
  });

  it("looks at the pixels of a picture, and at the color where it is clear or doesn't reach", () => {
    const [dark, light, clear] = [[10, 10, 10, 255], [240, 240, 240, 255], [240, 240, 240, 0]];
    expect(blends(photo, [dark, ...Array(9).fill(light)])).toBe(true);
    expect(blends(photo, [dark, ...Array(10).fill(light)])).toBe(false);
    expect(blends({ ...image, color: page }, [clear, light])).toBe(true);
    expect(blends({ ...image, color: page }, [light])).toBe(false);
    expect(blends({ ...image, color: page, fit: "contain" }, [light])).toBe(true);
  });
});

it("hex colors survive the way to a color and back", () => {
  for (let channel = 0; channel < 256; channel++) {
    const hex = `#${channel.toString(16).padStart(2, "0")}00ff`;
    expect(hexOf(colorOf(hex))).toBe(hex);
  }
});
