import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { arrangementOf, collagePresets, frameKinds, glowPresets, laterPatternNames, largeSizeLimits, lookOf, noAdjustments, patternShapes, photoFilters, spacesOf, placeLayout, drawingFrom, stickerDrawings, surfaceColors, surfaceNames } from "@quilto/engine";
import type { Background, ChosenPattern, CollageSticker, CollageText, Layout, StickerDrawingId, SurfaceName } from "@quilto/engine";
import { canvasSizes, cornersChoice, drawnLayout, mostSpacing, sheetOf, startingChoices, widestMargin, withSpacesFor } from "../src/collage-choices.ts";
import type { CollageChoices } from "../src/collage-choices.ts";
import { ownCanvas } from "../src/own-size.ts";
import type { OwnSize } from "../src/own-size.ts";
import { packCollageFile } from "../src/collage-file.ts";
import { fileOfPacked, packCollage, packPicture, unpackCollage, unpackPicture } from "../src/kept-files.ts";
import { startingFrame } from "../src/collage-frame.ts";
import type { CollageFrame } from "../src/collage-frame.ts";
import { collageFrameKinds } from "../src/frame-kinds.ts";
import type { FrameKind } from "../src/frame-kinds.ts";
import { isLaterShade, shadeNames, startingLight } from "../src/light-and-shadow.ts";
import type { ShadeKind } from "../src/light-and-shadow.ts";
import type { LightAndShadow } from "../src/light-and-shadow.ts";
import { ACCENTS_FORMAT, ARROW_FORMAT, CALM_ROWS_FORMAT, CIRCLE_FORMAT, COLLAGE_FRAME_FORMAT, EFFECT_COLORS_FORMAT, formatFor, GLOW_FORMAT, IN_ROWS_FORMAT, isTooNew, KEPT_AS_BYTES_FORMAT, KEPT_FORMAT, LIGHT_AND_SHADOW_FORMAT, LYING_PRINTS_FORMAT, PUT_DOWN_FORMAT, MAGNET_FORMAT, MORE_LIGHT_FORMAT, MORE_PRESETS_FORMAT, NEAT_LETTERS_FORMAT, NEW_COLORS_FORMAT, NEW_FRAMES_FORMAT, NEW_PATTERNS_FORMAT, NEW_STICKERS_FORMAT, NEWEST_FORMAT, numbersUsedBy, PATTERN_ON_TOP_FORMAT, pictureIdsOf, readCollage, readPicture, SCRIPTS_FORMAT, SHAPE_FORMAT, SURFACES_FORMAT, UNUSUAL_FRAMES_FORMAT, VIGNETTE_FORMAT, WIDE_BORDER_FORMAT, withHiddenTiles, writtenDown, KEPT_ROWS_FORMAT } from "../src/kept-collage.ts";
import type { KeptCollage } from "../src/kept-collage.ts";

const patternOnTop: ChosenPattern = { pattern: "graffiti", colors: ["#ffffff", "#ff3d8b", "#28e0d0"], strength: 0.8, size: 1.5, angle: 30 };
const photoBackground: Background = { kind: "photo", photoId: "photo-7", blur: 0.4, color: [1, 0.5, 0, 1], grain: 0.1 };
const text: CollageText = {
  id: "7d3c", words: "Mia is 7!\nשלום 🎉", x: 0.25, y: 0.5, width: 0.4, size: 0.09, angle: -30, font: "caveat", color: [1, 1, 1, 1], align: "left",
  backing: { kind: "shadow", color: [0, 0, 0, 0.8] },
};
const sticker: CollageSticker = { id: "s1", drawing: "heart", x: 0.8, y: 0.2, size: 0.2, angle: 15, color: [0.9, 0.35, 0.4, 1], isMirrored: true, hasEdge: true };
const choices: CollageChoices = {
  photoIds: ["photo-3", "photo-0", "photo-12"], lockedPhotoIds: ["photo-0"], placesTaken: { "photo-3": "photo-12", "photo-12": "photo-3" }, replacedShapes: { "photo-0": 0.75 }, largePhotoIds: ["photo-3", "photo-0"],
  crops: { "photo-3": { zoom: 2.5, x: 0, y: 1 }, "photo-12": { zoom: 1, y: 0.25 } }, isMissingFine: true, hasRoomBelowFaces: true, layout: { kind: "mosaic", seed: 9 }, isFreeform: true, keepsLayoutForFreeform: true,
  arrangement: { width: 2400, height: 1600, tiles: [{ photoId: "photo-3", x: -4.5, y: 900, width: 300, height: 200, angle: -33.5, locked: false }] },
  isBackgroundAcross: false, areThingsAcross: true, keepLayout: true, keepBackground: true, size: "A4 print", gap: 7, margin: 0, corners: 80, spacesFrom: null, cornersFrom: null, usuals: { spaces: "circles", style: "blush" }, background: photoBackground, presetId: null, pageId: "", pages: null, aside: null, goesOver: null, fromLook: ["lightAndShadow", "matching"],
  patternOnTop: null,
  photoStyle: { shadow: { strength: 0.45, softness: 24, distance: 6 }, frame: { kind: "border", width: 3, color: [1, 0.5, 0, 1] } },
  adjustments: { ...noAdjustments, brightness: 12, contrast: -5, saturation: 30, warmth: -100, fade: 40 },
  ownAdjustments: { "photo-12": { ...noAdjustments, saturation: -100 } },
  matching: { strength: 0, photoId: null },
  animeStyles: ["soft", "big-eyes"],
  captions: { "photo-0": { words: "Grandma" }, "photo-12": { words: "שלום 🎉" } }, captionLook: { place: "under", font: "caveat", size: "large" },
  collageFrame: null, frameWords: { title: "Lisbon שלום", address: "our-days" },
  lightAndShadow: null,
  texts: [text, { ...text, id: "8", backing: { kind: "none" } }], stickers: [sticker, { id: "s2", drawing: "arrow", x: 0, y: 1, size: 1.5, angle: -180, color: [0, 0, 0, 1] }],
};
const stored: KeptCollage = { format: KEPT_FORMAT, changedAt: 5, choices, photoNames: ["a.jpg", "b.jpg", "<b>c</b>.jpg"] };
const pictures = new Set(["photo-3", "photo-0", "photo-12", "photo-7"]);
const read = (value: unknown, ids: ReadonlySet<string> = pictures) => {
  const result = readCollage(value, ids);
  if (result.kind !== "collage") throw new Error("not a collage");
  return result;
};

describe("readCollage", () => {
  it("gives back everything that was stored", () => {
    const { nameOf, ...rest } = read(structuredClone(stored));
    expect(rest).toEqual({ kind: "collage", choices, changedAt: 5, isRepaired: false, numbersUsed: 0 });
    expect([...nameOf]).toEqual([["photo-3", "a.jpg"], ["photo-0", "b.jpg"], ["photo-12", "<b>c</b>.jpg"]]);
    for (const layout of [{ kind: "grid", columns: "auto" }, { kind: "masonry", columns: 4 }, { kind: "justified", rows: 2 }] as const)
      expect(read({ ...stored, choices: { ...choices, layout } }).choices.layout).toEqual(layout);
  });

  it("knows how many ids were given, and only takes a number for that", () => {
    expect(read({ ...stored, numbersUsed: 14 }).numbersUsed).toBe(14);
    for (const numbersUsed of [-1, 1.5, 1e15, NaN, "14", null]) expect(read({ ...stored, numbersUsed })).toMatchObject({ numbersUsed: 0, isRepaired: false });
    expect(numbersUsedBy(["photo-3", "image-12", "photo-5"])).toBe(13);
    expect(numbersUsedBy([])).toBe(0);
  });

  it("knows what a copy was called, and only takes words for that", () => {
    expect(read({ ...stored, copiedWords: "Lisbon" }).copiedWords).toBe("Lisbon");
    expect(read({ ...stored, copiedWords: 5 })).toMatchObject({ copiedWords: undefined, isRepaired: false });
  });

  it("gives back every angle exactly, also a long number from before", () => {
    for (const angle of [33.3, 33.299999999999955, -179.89999999999998, -33.30000000000001, 179.99999999999997, 12.345678901234567, -180]) {
      const turned: CollageChoices = { ...choices, texts: [{ ...text, angle }], stickers: [{ ...sticker, angle }], arrangement: { ...choices.arrangement!, tiles: [{ ...choices.arrangement!.tiles[0]!, angle }] } };
      const { choices: opened, isRepaired } = read(JSON.parse(JSON.stringify({ ...stored, choices: turned })));
      expect(opened).toEqual(turned);
      expect(isRepaired).toBe(false);
    }
  });

  it("gives back a size of the person's own", () => {
    for (const size of [{ width: 40, height: 30, unit: "cm" }, { width: 8.8, height: 2.2, unit: "cm" }, { width: 118, height: 29.5, unit: "in" }, { width: 100, height: 400, unit: "px" }] as const) {
      const { choices: opened, isRepaired } = read({ ...stored, choices: { ...choices, size } });
      expect(opened.size).toEqual(size);
      expect(isRepaired).toBe(false);
    }
  });

  it("takes every length that a slider can set, with any number of photos", () => {
    for (const photoCount of [1, 24, 25, 40, 1000, 100_000])
      for (const margin of [0, widestMargin]) {
        const most = mostSpacing({ ...choices, margin }, photoCount);
        for (const lengths of [{ gap: 0, corners: 0, margin }, { gap: most.gap, corners: cornersChoice(most.corners, photoCount), margin }]) {
          const { choices: opened, isRepaired } = read({ ...stored, choices: { ...choices, ...lengths } });
          expect(opened).toEqual({ ...choices, ...lengths });
          expect(isRepaired).toBe(false);
        }
      }
  });

  it("loses only the taken place that is broken", () => {
    const photoIds = ["photo-0", "photo-1", "photo-2", "photo-3", "photo-4"];
    const opened = (placesTaken: unknown) => read({ ...stored, choices: { ...choices, photoIds, crops: {}, ownAdjustments: {}, captions: {}, placesTaken } });
    const swap = { "photo-0": "photo-1", "photo-1": "photo-0" };
    // Half a swap, after the other photo was made large, and two in the shape of one, after that one was swapped again.
    for (const fine of [swap, { "photo-0": "photo-1" }, { "photo-0": "photo-1", "photo-1": "photo-2", "photo-2": "photo-1" }]) {
      expect(opened(fine)).toMatchObject({ choices: { placesTaken: fine }, isRepaired: false });
      for (const broken of [
        { "photo-4": 7 }, { "photo-4": null }, { "photo-4": "photo-99" }, { "photo-99": "photo-4" }, { "photo-4": "image-1" }, { "image-1": "photo-4" },
        JSON.parse('{ "__proto__": "photo-4", "photo-4": "__proto__" }'),
      ]) {
        const { choices: { placesTaken }, isRepaired } = opened({ ...fine, ...broken });
        expect(placesTaken).toEqual(fine);
        expect(isRepaired).toBe(true);
      }
    }
  });

  it("writes the sizes of prints and cards in numbers, which an older version reads too, and finds their names again", () => {
    const names = ["10 × 15 cm", "15 × 10 cm", "13 × 18 cm", "18 × 13 cm", "A5 portrait", "A5 landscape"];
    for (const size of names) {
      const written = writtenDown({ ...choices, size });
      expect(written.size).toEqual({ ...sheetOf(size), unit: "cm" });
      expect(ownCanvas(written.size as OwnSize)).toEqual(canvasSizes[size]);
      expect(read({ ...stored, choices: written })).toMatchObject({ choices: { size }, isRepaired: false });
    }
    for (const size of ["A4 print", "Square", { width: 10, height: 16, unit: "cm" }] as const) expect(writtenDown({ ...choices, size }).size).toBe(size);
  });

  it("loses only the crop that is broken", () => {
    const fine = { "photo-12": { zoom: 1, y: 0.25 } };
    for (const broken of [null, 3, { zoom: 0.5 }, { zoom: 8.1 }, { zoom: NaN }, { x: 0.5 }, { zoom: 2, x: -0.1 }, { zoom: 2, y: "1" }]) {
      const { choices: { crops }, isRepaired } = read({ ...stored, choices: { ...choices, crops: { ...fine, "photo-3": broken } } });
      expect(crops).toEqual(fine);
      expect(isRepaired).toBe(true);
    }
    expect(read({ ...stored, choices: { ...choices, crops: { ...fine, "photo-99": { zoom: 2 } } } }).choices.crops).toEqual(fine);
  });

  it("loses only the text that is damaged, and leaves out one without words", () => {
    const [first, second] = choices.texts;
    const opened = (texts: unknown[]) => read({ ...stored, choices: { ...choices, texts } });
    for (const damaged of [null, "Hi", {}, { ...text, id: "9", size: 90 }, { ...text, id: "9", font: "arial" }, { ...text, id: "9", words: 5 }, { ...text, id: "9", backing: null }, first])
      expect(opened([first, damaged, second]), JSON.stringify(damaged)).toMatchObject({ choices, isRepaired: true });
    // Its words were being typed again, so nothing is wrong with it.
    for (const words of ["", " \n"]) expect(opened([first, { ...text, id: "9", words }, second])).toMatchObject({ choices, isRepaired: false });
    expect(opened(Array.from({ length: 51 }, (_, i) => ({ ...text, id: `${i}` })))).toMatchObject({ choices: { texts: { length: 50 } }, isRepaired: true });
  });

  it("loses only the sticker that is damaged", () => {
    const [first, second] = choices.stickers;
    const opened = (stickers: unknown[]) => read({ ...stored, choices: { ...choices, stickers } });
    for (const damaged of [null, "heart", {}, { ...sticker, id: "9", drawing: "__proto__" }, { ...sticker, id: "9", x: NaN }, { ...sticker, id: "9", color: "red" }, first])
      expect(opened([first, damaged, second]), JSON.stringify(damaged)).toMatchObject({ choices, isRepaired: true });
    expect(opened(Array.from({ length: 101 }, (_, i) => ({ ...sticker, id: `${i}` })))).toMatchObject({ choices: { stickers: { length: 100 } }, isRepaired: true });
  });

  it("keeps the places of photos that this visit doesn't show", () => {
    const tile = (n: number, x = n) => ({ photoId: `photo-${n}`, x, y: 0, width: 10, height: 10, angle: 5, locked: false });
    const opened = { width: 100, height: 50, tiles: [tile(0), tile(1), tile(2)] };
    const now = (photoIds: string[], tiles: ReturnType<typeof tile>[], width = 100) => withHiddenTiles({ ...choices, photoIds, arrangement: { ...opened, width, tiles } }, opened).arrangement!.tiles;
    expect(now(["photo-0", "photo-1", "photo-2"], [tile(0, 9), tile(2)])).toEqual([tile(0, 9), tile(1), tile(2)]);
    expect(now(["photo-0", "photo-2"], [tile(0, 9), tile(2)])).toEqual([tile(0, 9), tile(2)]); // Removed.
    expect(now(["photo-0", "photo-1"], [tile(0)], 200)).toEqual([tile(0)]); // Other lengths, after starting again.
    expect(withHiddenTiles({ ...choices, arrangement: null }, opened).arrangement).toBeNull();
  });

  it("keeps how much the photos match and to which one, and tells an older Quilto only while they do", async () => {
    const [first] = choices.photoIds;
    for (const matching of [{ strength: 60, photoId: null }, { strength: 100, photoId: first! }]) {
      const packed = packCollage({ ...stored, choices: { ...choices, matching } }, false);
      expect(packed.format).toBe(17);
      // Whoever knows what came before, but not this, has to say so.
      const all = { patternOnTop: { shape: "stars" }, lightAndShadow: { kind: "leaves" }, collageFrame: { kind: "wood" }, photoStyle: { frame: { kind: "border", width: 90, color: [1, 1, 1, 1], most: 120 } } };
      expect(formatFor({ ...choices, ...all, matching } as unknown as CollageChoices)).toBe(17);
      expect(read(await unpackCollage(packed))).toMatchObject({ isRepaired: false, choices: { matching } });
    }
    expect(formatFor({ ...choices, matching: { strength: 0, photoId: null } })).toBe(KEPT_FORMAT);
    expect(read({ ...stored, choices: { ...choices, matching: { strength: 60, photoId: "photo-99999" } } }).choices.matching).toEqual({ strength: 60, photoId: null });
    for (const matching of [null, 5, {}, { strength: 101, photoId: null }, { strength: 60, photoId: 7 }])
      expect(read({ ...stored, choices: { ...choices, matching } })).toMatchObject({ isRepaired: true, choices: { matching: { strength: 0, photoId: null } } });
    const { matching: _, ...before } = choices;
    expect(read({ ...stored, choices: before })).toMatchObject({ isRepaired: false, choices: { matching: { strength: 0, photoId: null } } });
  });

  it("tells an older Quilto that it is too old only where that would show other colors", async () => {
    const withColors = (id: string) => ({ ...choices, adjustments: photoFilters.find((filter) => filter.id === id)!.adjustments });
    for (const usable of [choices, withColors("vivid"), withColors("black-and-white")]) {
      expect(formatFor(usable)).toBe(KEPT_FORMAT);
      expect(formatFor(usable, true)).toBe(KEPT_AS_BYTES_FORMAT);
    }
    const warmer = { ...noAdjustments, warmth: 20 };
    for (const changed of [withColors("crisp"), { ...choices, adjustments: { ...noAdjustments, shadowTint: 9, skinKept: 100 } }, { ...choices, adjustments: { ...warmer, strength: 50 } }, { ...choices, adjustments: { ...warmer, tint: 1 } }, { ...choices, ownAdjustments: { "photo-12": { ...noAdjustments, highlights: -9 } } }])
      for (const isWebKit of [false, true]) {
        const packed = packCollage({ ...stored, choices: changed }, isWebKit);
        expect(packed.format).toBe(NEW_COLORS_FORMAT);
        const withVignette = packCollage({ ...stored, choices: { ...changed, adjustments: { ...changed.adjustments, vignette: 5 } } }, isWebKit);
        expect(withVignette.format).toBe(VIGNETTE_FORMAT);
        expect(read(await unpackCollage(packed))).toMatchObject({ kind: "collage", isRepaired: false, choices: changed });
      }
    for (const broken of [undefined, {}, { adjustments: "red", ownAdjustments: null }, { ownAdjustments: { a: null } }]) expect(formatFor(broken as never)).toBe(KEPT_FORMAT);
    expect(formatFor(withColors("album"))).toBe(VIGNETTE_FORMAT);
    // An older Quilto opens it and shows the photos without the effect.
    expect(formatFor({ ...choices, adjustments: { ...noAdjustments, effect: "leaves", effectStrength: 40 } })).toBe(KEPT_FORMAT);
    expect(formatFor(withColors("honey"))).toBe(VIGNETTE_FORMAT); // An older one would leave its colors out on skin.
    // Kept by an older one, which can still open it.
    const { skinKept, ...olds } = withColors("honey").adjustments;
    expect(formatFor({ ...choices, adjustments: olds as never })).toBe(NEW_COLORS_FORMAT);
  });

  it("keeps the colors of an effect, and tells an older Quilto that it is too old for them", async () => {
    const blue = { ...noAdjustments, effect: "pink-light" as const, effectColors: [[0.2, 0.5, 1, 1]] as const };
    const inTwo = { ...noAdjustments, effect: "two-colors" as const, effectColors: [[0, 0, 0.3, 1], [1, 0.8, 0.6, 1]] as const };
    for (const changed of [{ ...choices, adjustments: blue }, { ...choices, ownAdjustments: { "photo-12": inTwo } }] as CollageChoices[]) for (const isWebKit of [false, true]) {
      const packed = packCollage({ ...stored, choices: changed }, isWebKit);
      expect(packed.format).toBe(EFFECT_COLORS_FORMAT);
      expect(read(await unpackCollage(packed))).toMatchObject({ isRepaired: false, choices: { adjustments: changed.adjustments, ownAdjustments: changed.ownAdjustments } });
    }
    // Whoever knows these colors knows everything else.
    expect(formatFor({ ...choices, adjustments: blue, background: glowPresets[0]!.background, collageFrame: startingFrame("card", photoBackground), matching: { strength: 1, photoId: null } })).toBe(EFFECT_COLORS_FORMAT);
    // Without a chosen color, nothing is different.
    const { effectColors: _, ...plain } = blue;
    expect(formatFor({ ...choices, adjustments: plain })).toBe(KEPT_FORMAT);
    expect(Object.keys(read({ ...stored, choices: { ...choices, adjustments: plain } }).choices.adjustments)).not.toContain("effectColors");
    for (const effectColors of ["blue", [], [[2, 0, 0, 1]], [[1, 0]], [[0, 0, null, 1]]]) expect(formatFor({ ...choices, adjustments: { ...blue, effectColors } as never })).toBe(KEPT_FORMAT);
  });

  it("doesn't open what only another newer version has", () => {
    expect([9, 14, 16, 18, 21, 23, 24, 25, 27, 28, 29, 30, 31, 32].filter(isTooNew)).toEqual([25, 28]);
    expect(readCollage({ ...stored, format: 25 }, pictures)).toEqual({ kind: "newer" });
  });

  it("tells an older Quilto that it is too old for a new frame, which it would leave out for good", async () => {
    for (const kind of frameKinds) for (const isWebKit of [false, true]) {
      const framed = { ...choices, photoStyle: { frame: { kind, width: 9, ...(["border", "double", "framed", "tape"].includes(kind) && { color: [1, 0, 0, 1] }) } } } as CollageChoices;
      const packed = packCollage({ ...stored, choices: framed }, isWebKit);
      expect(packed.format, kind).toBe(["border", "print", "paper"].includes(kind) ? (isWebKit ? KEPT_AS_BYTES_FORMAT : KEPT_FORMAT) : kind === "magnet" ? MAGNET_FORMAT : NEW_FRAMES_FORMAT);
      expect(read(await unpackCollage(packed))).toMatchObject({ kind: "collage", isRepaired: false, choices: framed });
    }
  });

  it("tells an older Quilto that it is too old for a border it would draw and keep thinner", async () => {
    for (const isWebKit of [false, true]) {
      const wide: CollageChoices = { ...choices, layout: { kind: "shape", form: "circle" }, photoStyle: { frame: { kind: "border", width: 24, color: [1, 0, 0, 1], most: 0.5 } } };
      const packed = packCollage({ ...stored, choices: wide }, isWebKit);
      expect(packed.format).toBe(WIDE_BORDER_FORMAT);
      expect(read(await unpackCollage(packed))).toMatchObject({ isRepaired: false, choices: { photoStyle: wide.photoStyle } });
    }
  });

  it("tells an older Quilto that it is too old for a new sticker, which it would leave out for good", async () => {
    for (const isWebKit of [false, true]) {
      const packed = packCollage({ ...stored, choices: { ...choices, stickers: [sticker, { ...sticker, id: "s2", drawing: "candle" }] } }, isWebKit);
      expect(packed.format).toBe(NEW_STICKERS_FORMAT);
      expect(read(await unpackCollage(packed)).choices.stickers).toHaveLength(2);
    }
    expect(formatFor({ ...choices, stickers: "many" as never })).toBe(KEPT_FORMAT);
  });

  it("keeps a pattern on top, says so to an older Quilto, and reads older collages without one", () => {
    // The number itself: others that came later count on it, and collages are kept with it.
    expect(formatFor({ ...choices, patternOnTop })).toBe(11);
    for (const kept of [patternOnTop, { ...patternOnTop, pattern: "hearts", colors: "auto" } as const])
      expect(readCollage({ ...stored, format: PATTERN_ON_TOP_FORMAT as never, choices: { ...choices, patternOnTop: kept } }, pictures)).toMatchObject({ choices: { patternOnTop: kept } });
    for (const pattern of laterPatternNames) {
      const later = { ...patternOnTop, pattern, colors: "auto" } as const;
      expect(formatFor({ ...choices, patternOnTop: later })).toBe(37);
      expect(readCollage({ ...stored, format: 37 as never, choices: { ...choices, patternOnTop: later } }, pictures)).toMatchObject({ choices: { patternOnTop: later } });
    }
    const { patternOnTop: _none, ...older } = choices;
    expect(readCollage({ ...stored, choices: older as CollageChoices }, pictures)).toEqual(readCollage(stored, pictures));
  });

  it("keeps a font that an older Quilto doesn't know beside one that it can show", async () => {
    const words = { text: "7", font: "anton" } as const;
    const changed = {
      ...choices, texts: [{ ...choices.texts[0]!, font: "dancing-script" }, { ...choices.texts[0]!, id: "t2", font: "oswald" }], stickers: [{ ...sticker, drawing: "bubble", words }], captionLook: { font: "kalam" },
    } as unknown as CollageChoices;
    for (const isWebKit of [false, true]) {
      const unpacked = await unpackCollage(packCollage({ ...stored, choices: changed }, isWebKit));
      const { choices: kept } = unpacked as KeptCollage;
      expect(kept.texts.map(({ font }) => font)).toEqual(["caveat", "oswald"]);
      expect(kept.stickers[0]!.words!.font).toBe("oswald");
      expect(kept.captionLook!.font).toBe("shantell-sans");
      expect(read(unpacked)).toMatchObject({ isRepaired: false, choices: { texts: changed.texts, captionLook: { font: "kalam" } } });
      // One from a newer version has the font that is kept with it.
      const newer = { ...(unpacked as object), choices: { ...kept, texts: [{ ...kept.texts[0]!, laterFont: "one-from-later" }] } };
      expect(read(newer)).toMatchObject({ isRepaired: false, choices: { texts: [{ font: "caveat" }] } });
      expect(read(await unpackCollage(packCollage(unpacked as KeptCollage, isWebKit))).choices.texts).toEqual(changed.texts);
    }
  });

  it("tells an older Quilto that it is too old for a new pattern, which it would replace with white for good", async () => {
    for (const shape of patternShapes) for (const isWebKit of [false, true]) {
      const patterned: CollageChoices = { ...choices, background: { kind: "pattern", shape, spacing: 40, size: 0.5, angle: 0, shapeColor: [1, 0, 0, 1], color: [1, 1, 1, 1], grain: 0 } };
      const packed = packCollage({ ...stored, choices: patterned }, isWebKit);
      expect(packed.format, shape).toBe(["dots", "lines", "checks"].includes(shape) ? (isWebKit ? KEPT_AS_BYTES_FORMAT : KEPT_FORMAT) : ["lights", "paws"].includes(shape) ? MORE_PRESETS_FORMAT : ["lattice", "blossoms", "postmarks", "mirrors"].includes(shape) ? MAGNET_FORMAT : NEW_PATTERNS_FORMAT);
      expect(read(await unpackCollage(packed)).choices.background).toEqual(patterned.background);
    }
  });

  it("keeps a surface, and tells an older Quilto that it is too old for one, which it would replace with white for good", async () => {
    for (const isWebKit of [false, true]) {
      const lying: CollageChoices = { ...choices, layout: { kind: "shape", form: "circle" }, background: { kind: "surface", surface: "linen", centimeter: 50, angle: 12, color: [1, 0, 0, 1], grain: 0.2 } };
      const packed = packCollage({ ...stored, choices: lying }, isWebKit);
      expect(packed.format).toBe(SURFACES_FORMAT);
      // A Quilto that knows the other new things but no surface would open it otherwise.
      expect(formatFor({ ...lying, patternOnTop, lightAndShadow: startingLight("palm") })).toBe(SURFACES_FORMAT);
      expect(read(await unpackCollage(packed))).toMatchObject({ isRepaired: false, choices: { background: lying.background } });
    }
  });

  it("keeps photos that lie as prints, the small things beside them and the surfaces that came with those, and tells an older Quilto that it is too old for each", async () => {
    // How the last Quilto before surfaces decides. It is on people's devices, so this must not follow later changes.
    const isTooNewBefore = (format: number) => format > 26 || [18, 19, 21, 25].includes(format);
    const firstSurfaces: readonly SurfaceName[] = ["oak", "walnut", "whitewashed", "herringbone", "marble", "black-marble", "concrete", "terrazzo", "denim", "canvas", "velvet", "satin", "knit", "linen", "felt", "tartan"];
    const thing = { id: "a", drawing: "heart", x: 0.2, y: 0.3, size: 0.2, angle: 4, color: [1, 0, 0, 1], findsPlace: true } as const;
    const lyingOn = (surface: SurfaceName) => ({ background: { kind: "surface", surface, centimeter: 50, angle: 0, color: surfaceColors[surface], grain: 0 } }) as const;
    const drawings = (Object.keys(stickerDrawings) as StickerDrawingId[]).filter((id) => stickerDrawings[id].group === "desk");
    expect(drawings).toHaveLength(5);
    const news: Partial<CollageChoices>[] = [
      { layout: { kind: "scatter", prints: true } },
      { photoStyle: { frame: { kind: "print", width: 13 }, shadow: { strength: 0.5, softness: 48, distance: 12, lying: true } } },
      { stickers: [{ ...thing, fromPreset: true }] },
      ...drawings.map((drawing) => ({ stickers: [{ ...thing, drawing }] })),
      ...surfaceNames.filter((name) => !firstSurfaces.includes(name)).map(lyingOn),
    ];
    for (const isWebKit of [false, true]) for (const changes of news) {
      // Also with a surface that has the lower number.
      for (const others of [{}, lyingOn("oak")]) {
        const packed = packCollage({ ...stored, choices: { ...choices, ...others, ...changes } as CollageChoices }, isWebKit);
        expect(packed.format, JSON.stringify(changes)).toBe(LYING_PRINTS_FORMAT);
        expect(isTooNewBefore(packed.format)).toBe(true);
        const { isRepaired, choices: found } = read(await unpackCollage(packed)) as { isRepaired: boolean; choices: CollageChoices };
        expect(isRepaired).toBe(false);
        for (const [name, value] of Object.entries(changes)) expect(found[name as keyof CollageChoices]).toEqual(value);
      }
    }
    for (const name of firstSurfaces) {
      const format = formatFor({ ...choices, ...lyingOn(name), layout: { kind: "scatter" }, stickers: [thing] });
      expect([format, isTooNewBefore(format)]).toEqual([SURFACES_FORMAT, true]);
    }
  });

  it("keeps each way of putting prints down, also on a page that isn't open, and tells a Quilto with only the first one that it is too old", async () => {
    // The last Quilto before these ways, as it is on people's devices.
    const isTooNewBefore = (format: number) => format > 34;
    for (const isWebKit of [false, true]) for (const prints of ["stuck in", "heap", "strewn"] as const) {
      const packed = packCollage({ ...stored, choices: { ...choices, layout: { kind: "scatter", prints } } }, isWebKit);
      expect([packed.format, isTooNewBefore(packed.format), isTooNew(packed.format)]).toEqual([PUT_DOWN_FORMAT, true, false]);
      const { isRepaired, choices: found } = read(await unpackCollage(packed)) as { isRepaired: boolean; choices: CollageChoices };
      expect([isRepaired, found.layout]).toEqual([false, { kind: "scatter", prints }]);
    }
    expect(formatFor({ ...choices, layout: { kind: "scatter", prints: true } })).toBe(LYING_PRINTS_FORMAT);
  });

  it("keeps a glow, and tells an older Quilto that it is too old for one, which it would replace with white for good", async () => {
    for (const isWebKit of [false, true]) for (const { background } of glowPresets) {
      const glowing: CollageChoices = { ...choices, background: { ...background, angle: 40, second: [0, 1, 0, 1] } };
      const packed = packCollage({ ...stored, choices: glowing }, isWebKit);
      expect(packed.format).toBe(GLOW_FORMAT);
      expect(read(await unpackCollage(packed))).toMatchObject({ isRepaired: false, choices: { background: glowing.background } });
    }
    // Together with a circle, the higher one counts.
    expect(formatFor({ ...choices, layout: { kind: "shape", form: "circle" }, background: glowPresets[0]!.background })).toBe(GLOW_FORMAT);
    // An older Quilto can know what came before it, but not the glow.
    const glowing = { ...choices, background: glowPresets[0]!.background };
    expect(formatFor({ ...glowing, collageFrame: startingFrame("mac", photoBackground) })).toBe(GLOW_FORMAT);
    expect(formatFor({ ...glowing, lightAndShadow: startingLight("palm") })).toBe(GLOW_FORMAT);
    expect(formatFor({ ...glowing, patternOnTop })).toBe(GLOW_FORMAT);
    expect(formatFor({ ...glowing, photoStyle: { frame: { kind: "border", width: 30, color: [1, 1, 1, 1], most: 80 } } as never })).toBe(GLOW_FORMAT);
    // Lower numbers can also be from a newer version.
    for (const format of [25]) expect(readCollage({ ...stored, format }, pictures)).toEqual({ kind: "newer" });
  });

  it("keeps a grid in strips, and tells an older Quilto that it is too old for one, which it would replace with a usual grid for good", async () => {
    for (const isWebKit of [false, true]) for (const strips of ["columns", "film"] as const) for (const columns of ["auto", 3] as const) {
      const striped: CollageChoices = { ...choices, layout: { kind: "grid", columns, strips } };
      const packed = packCollage({ ...stored, choices: striped }, isWebKit);
      expect(packed.format).toBe(MORE_PRESETS_FORMAT);
      expect(read(await unpackCollage(packed))).toMatchObject({ isRepaired: false, choices: { layout: striped.layout } });
    }
    // Together with a circle, the higher one counts.
    expect(formatFor({ ...choices, layout: { kind: "shape", form: "circle" }, background: { kind: "pattern", shape: "lights", spacing: 40, size: 0.5, angle: 0, shapeColor: [1, 0, 0, 1], color: [1, 1, 1, 1], grain: 0 } })).toBe(MORE_PRESETS_FORMAT);
  });

  it("names the pattern on top first, together with what came before it, because a Quilto that knows only the others would drop it", async () => {
    const lights = { kind: "pattern", shape: "lights", spacing: 40, size: 0.5, angle: 0, shapeColor: [1, 0, 0, 1], color: [1, 1, 1, 1], grain: 0 } as const;
    const others: Partial<CollageChoices>[] = [{ background: lights }, { layout: { kind: "grid", columns: 3, strips: "film" } }, { layout: { kind: "shape", form: "arrow", order: [2, 0, 1] } }, { collageFrame: startingFrame("mac", photoBackground) }];
    for (const other of others) {
      const both: CollageChoices = { ...choices, ...other, patternOnTop };
      const packed = packCollage({ ...stored, choices: both }, false);
      expect(packed.format).toBe(PATTERN_ON_TOP_FORMAT);
      expect(read(await unpackCollage(packed))).toMatchObject({ isRepaired: false, choices: { ...other, patternOnTop } });
    }
  });

  it("tells an older Quilto that it is too old for a shape, which it would replace with rows for good", async () => {
    for (const isWebKit of [false, true]) for (const isFreeform of [false, true]) {
      const shaped: CollageChoices = { ...choices, isFreeform, layout: { kind: "shape", form: "letters", words: "A♥M", order: [2, 0, 1] } };
      const packed = packCollage({ ...stored, choices: shaped }, isWebKit);
      expect(packed.format).toBe(SHAPE_FORMAT);
      expect(read(await unpackCollage(packed))).toMatchObject({ isRepaired: false, choices: { layout: shaped.layout } });
    }
    expect(formatFor({ ...choices, layout: null as never })).toBe(KEPT_FORMAT);
    expect(formatFor({ ...choices, layout: { kind: "shape", shape: "star" } as never, patternOnTop })).toBe(PATTERN_ON_TOP_FORMAT);
    const lights = { kind: "pattern", shape: "lights", spacing: 40, size: 0.5, angle: 0, shapeColor: [1, 0, 0, 1], color: [1, 1, 1, 1], grain: 0 } as const;
    // The first ten presets were there before it, the second ten came after it.
    expect(formatFor({ ...choices, background: lights, patternOnTop })).toBe(PATTERN_ON_TOP_FORMAT);
    expect(formatFor({ ...choices, background: { ...lights, shape: "mirrors" }, patternOnTop })).toBe(MAGNET_FORMAT);
    expect(formatFor({ ...choices, photoStyle: { frame: { kind: "magnet", width: 10 } }, patternOnTop })).toBe(MAGNET_FORMAT);
  });

  it("keeps a frame around the collage, and tells an older Quilto that it is too old for it", async () => {
    for (const kind of Object.keys(collageFrameKinds) as CollageFrame["kind"][]) for (const color of [undefined, [1, 0.5, 0, 1] as const]) {
      const framed: CollageChoices = { ...choices, collageFrame: { ...startingFrame(kind, photoBackground), ...(color && { color, isDark: true }) } };
      const packed = packCollage({ ...stored, choices: framed }, false);
      expect(packed.format, kind).toBe((collageFrameKinds[kind] as FrameKind).isLater ? UNUSUAL_FRAMES_FORMAT : COLLAGE_FRAME_FORMAT);
      expect(read(await unpackCollage(packed))).toMatchObject({ isRepaired: false, choices: { collageFrame: framed.collageFrame, frameWords: choices.frameWords } });
    }
    const withMonth = (month: string) => read({ ...stored, choices: { ...choices, frameWords: { month, title: "Lisbon" } } });
    expect(withMonth("2028-02")).toMatchObject({ isRepaired: false, choices: { frameWords: { month: "2028-02", title: "Lisbon" } } });
    for (const month of ["2028-13", "2028-00", "July", "0028-02", "2028-2"]) expect(withMonth(month), month).toMatchObject({ isRepaired: true, choices: { frameWords: { title: "Lisbon" } } });
    // Together with what has a number of its own, the frame's is written: every version that knows the frame knows the others.
    expect(formatFor({ ...choices, layout: { kind: "shape", form: "arrow", order: [2, 0, 1] }, collageFrame: startingFrame("mac", photoBackground) })).toBe(COLLAGE_FRAME_FORMAT);
    const wide = { frame: { kind: "border", width: 20, color: [1, 0, 0, 1], edge: 40, most: 0.5 } } as const;
    expect(formatFor({ ...choices, photoStyle: wide, collageFrame: startingFrame("mac", photoBackground) })).toBe(WIDE_BORDER_FORMAT);
    const { collageFrame: _, frameWords: _words, ...before } = choices;
    expect(read({ ...stored, choices: before })).toMatchObject({ isRepaired: false, choices: { collageFrame: null, frameWords: {} } });
  });

  it("keeps soft shadows, and tells an older Quilto that it is too old for them, also with a frame", async () => {
    for (const kind of Object.keys(shadeNames) as ShadeKind[]) {
      const lit: CollageChoices = { ...choices, collageFrame: startingFrame("wood", photoBackground), lightAndShadow: { ...startingLight(kind), from: "bottom-left", turn: -12 } };
      const packed = packCollage({ ...stored, choices: lit }, false);
      expect(packed.format).toBe(isLaterShade(kind) ? MORE_LIGHT_FORMAT : LIGHT_AND_SHADOW_FORMAT);
      expect(read(await unpackCollage(packed))).toMatchObject({ isRepaired: false, choices: { lightAndShadow: lit.lightAndShadow } });
    }
    // The Quilto before it knows the frame and the first ten new presets, and its own test says "newer" to 12.
    expect(LIGHT_AND_SHADOW_FORMAT).toBe(12);
    const others = { ...choices, background: { kind: "pattern", shape: "lights", colors: [[0, 0, 0, 1], [1, 1, 1, 1]], size: 40, angle: 0 } as unknown as Background, collageFrame: startingFrame("wood", photoBackground) };
    expect(formatFor({ ...others, lightAndShadow: startingLight("palm") })).toBe(LIGHT_AND_SHADOW_FORMAT);
    expect(formatFor({ ...others, lightAndShadow: null })).not.toBe(LIGHT_AND_SHADOW_FORMAT);
    // Light and shadow came first, so whoever knows this frame knows them too.
    expect(formatFor({ ...others, collageFrame: startingFrame("ticket", { kind: "transparent" }), lightAndShadow: startingLight("palm") })).toBe(UNUSUAL_FRAMES_FORMAT);
    expect(formatFor({ ...others, collageFrame: startingFrame("card", photoBackground), matching: { strength: 1, photoId: null }, background: glowPresets[0]!.background })).toBe(UNUSUAL_FRAMES_FORMAT);
    const { lightAndShadow: _, ...before } = choices;
    expect(read({ ...stored, choices: before })).toMatchObject({ isRepaired: false, choices: { lightAndShadow: null } });
  });

  it("tells a Quilto that knows shapes, but no circle, the same", async () => {
    const shaped: CollageChoices = { ...choices, layout: { kind: "shape", form: "circle", order: [2, 0, 1] } };
    const packed = packCollage({ ...stored, choices: shaped }, false);
    expect(packed.format).toBe(CIRCLE_FORMAT);
    expect(CIRCLE_FORMAT).toBeGreaterThan(SHAPE_FORMAT);
    expect(read(await unpackCollage(packed))).toMatchObject({ isRepaired: false, choices: { layout: shaped.layout } });
    expect(formatFor({ ...choices, layout: { kind: "shape", form: "heart" } })).toBe(SHAPE_FORMAT);
  });

  it("tells a Quilto that knows circles, but no arrow, the same", async () => {
    const shaped: CollageChoices = { ...choices, layout: { kind: "shape", form: "arrow", order: [2, 0, 1] }, photoStyle: { frame: { kind: "border", width: 3, edge: 9, color: [1, 0.5, 0, 1] } } };
    const packed = packCollage({ ...stored, choices: shaped }, false);
    expect(packed.format).toBe(ARROW_FORMAT);
    expect(ARROW_FORMAT).toBeGreaterThan(CIRCLE_FORMAT);
    expect(read(await unpackCollage(packed))).toMatchObject({ isRepaired: false, choices: { layout: shaped.layout, photoStyle: shaped.photoStyle } });
  });

  it("gives letters with accents a format of their own, and only those", () => {
    const formatOf = (layout: Record<string, unknown>) => formatFor({ layout: { kind: "shape", form: "letters", ...layout } as unknown as CollageChoices["layout"] });
    for (const words of ["JOSÉ", "É", "ŁÓDŹ", "Œ", "zoë"]) expect(formatOf({ words }), words).toBe(ACCENTS_FORMAT);
    for (const words of ["JOSE", "A&B♥", "2026", "", undefined, 5, null, "\u0301", "日本"]) expect(formatOf({ words }), `${words}`).toBe(SHAPE_FORMAT);
    expect(formatOf({ example: "É" })).toBe(ACCENTS_FORMAT);
    expect(formatOf({ form: "heart", words: "É" })).toBe(SHAPE_FORMAT);
  });

  it("keeps Hindi and Bengali letters with how they look, in a format of their own", async () => {
    const drawn = drawingFrom({ columns: 40, lines: 30, distances: Float32Array.from({ length: 1200 }, (_, i) => Math.hypot(i % 40 - 20, Math.floor(i / 40) - 15) - 12) });
    const written: CollageChoices = { ...choices, layout: { kind: "shape", form: "letters", words: "শ্রী♥", drawn } };
    const packed = packCollage({ ...stored, choices: written }, false);
    expect(packed.format).toBe(SCRIPTS_FORMAT);
    expect(read(await unpackCollage(packed))).toMatchObject({ isRepaired: false, choices: { layout: written.layout } });
    const readLayout = (layout: Record<string, unknown>) => read({ ...stored, format: SCRIPTS_FORMAT, choices: { ...choices, layout: { kind: "shape", form: "letters", ...layout } as never } }).choices.layout;
    // Without a usable drawing, what needs none is left. A drawing that nothing needs goes.
    for (const broken of [undefined, null, "x", { columns: 7, cells: drawn.cells }, { columns: 40, cells: 5 }]) {
      expect(readLayout({ words: "A ক", drawn: broken })).toEqual({ kind: "shape", form: "letters", words: "A" });
      expect(readLayout({ words: "ক", drawn: broken })).toEqual({ kind: "shape", form: "letters" });
    }
    expect(readLayout({ words: "AB", drawn })).toEqual({ kind: "shape", form: "letters", words: "AB" });
    expect(readLayout({ words: `ক<b>${"খ".repeat(90)}`, drawn })).toEqual({ kind: "shape", form: "letters", words: "কBখখ", drawn });
    expect(formatFor({ layout: { ...written.layout, form: "heart" } as never })).toBe(SHAPE_FORMAT);
  });

  it("doesn't open what a format that isn't in this version brings", () => {
    for (let format = 0; format <= NEWEST_FORMAT + 2; format++) {
      const isKnown = ![25, 28, 36].includes(format) && format <= NEWEST_FORMAT;
      expect(isTooNew(format), `${format}`).toBe(!isKnown);
      if (!isKnown) expect(readCollage({ format, changedAt: 1, choices: {} }, new Set()), `${format}`).toEqual({ kind: "newer" });
    }
  });

  it("keeps the year of New Year, also when it is opened in another year", async () => {
    const layout = { kind: "shape", form: "letters", example: "2019" } as const;
    expect(read(await unpackCollage(packCollage({ ...stored, choices: { ...choices, layout } }, false)))).toMatchObject({ isRepaired: false, choices: { layout } });
  });

  it("keeps an example so that a Quilto without examples shows it too, instead of its own", async () => {
    const layout = { kind: "shape", form: "letters", example: "A", order: [2, 0, 1] } as const;
    const shaped: CollageChoices = { ...choices, layout };
    expect(await packCollageFile({ ...stored, choices: shaped }, []).text()).toContain(JSON.stringify({ kind: "shape", form: "letters", order: [2, 0, 1], words: "A", isExample: true }));
    for (const kept of [await unpackCollage(packCollage({ ...stored, choices: shaped }, false)), { ...stored, choices: writtenDown(shaped) }]) {
      expect(read(kept)).toMatchObject({ isRepaired: false, choices: { layout } });
      const { isExample, ...older } = (kept as { choices: { layout: Record<string, unknown> } }).choices.layout;
      expect([isExample, older]).toEqual([true, { kind: "shape", form: "letters", words: "A", order: [2, 0, 1] }]);
    }
    // What the person wrote is never an example, and what is no letter is neither.
    const own = { kind: "shape", form: "letters", words: "MIA", example: "A" } as const;
    expect(read(await unpackCollage(packCollage({ ...stored, choices: { ...choices, layout: own } }, false)))).toMatchObject({ choices: { layout: own } });
    expect(read({ ...stored, choices: { ...choices, layout: { kind: "shape", form: "letters", words: "日", isExample: true } } })).toMatchObject({ choices: { layout: { kind: "shape", form: "letters" } } });
  });

  it("keeps the way a layout places its photos, new or former", () => {
    const layouts = [{ kind: "circles", isCentered: true }, { kind: "honeycomb", isCentered: true }, { kind: "grid", columns: "auto", wide: [2, 0] }, { kind: "shape", form: "heart", isTall: true }] as const;
    for (const layout of layouts) {
      expect(formatFor({ ...choices, layout, patternOnTop })).toBe(CALM_ROWS_FORMAT);
      expect(readCollage({ ...stored, format: CALM_ROWS_FORMAT as never, choices: { ...choices, layout } }, pictures)).toMatchObject({ choices: { layout } });
    }
    for (const layout of [{ kind: "circles" }, { kind: "honeycomb" }, { kind: "grid", columns: "auto" }, { kind: "shape", form: "heart" }] as const) {
      expect(formatFor({ ...choices, layout })).toBeLessThan(CALM_ROWS_FORMAT);
      const read = readCollage({ ...stored, choices: { ...choices, layout } }, pictures);
      expect((read as { choices: CollageChoices }).choices.layout).toEqual(layout);
    }
  });

  it("keeps more light, its colors and its brightness, and leaves what is broken out", () => {
    const former = { kind: "window", strength: 35, softness: 40, size: 100, from: "top-right", turn: 0 } as const;
    expect(formatFor({ ...choices, lightAndShadow: former })).toBeLessThan(MORE_LIGHT_FORMAT);
    for (const more of [{ kind: "water" }, { brightness: 0 }, { lightColor: [1, 0.5, 0, 1] }, { shadowColor: [0, 0, 0, 1] }] as const) {
      const lightAndShadow = { ...former, ...more } as LightAndShadow;
      expect(formatFor({ ...choices, lightAndShadow, patternOnTop }), JSON.stringify(more)).toBe(MORE_LIGHT_FORMAT);
      // Also with letters in rows and on pages, which all share the light: only a version that knows this knows them all.
      expect(formatFor({ ...choices, lightAndShadow, layout: { kind: "grid", columns: "auto", strips: "rows" }, pages: { before: [], after: [{ ...choices, layout: { kind: "shape", form: "letters", words: "2027", isTall: true } }] } as never })).toBe(MORE_LIGHT_FORMAT);
      expect(read({ ...stored, format: MORE_LIGHT_FORMAT as never, choices: { ...choices, lightAndShadow } }).choices.lightAndShadow).toEqual(lightAndShadow);
    }
    for (const broken of [{ kind: "cane" }, { brightness: 101 }, { brightness: "5" }, { lightColor: [1, 2, 0, 1] }, { shadowColor: [1, 1] }, { lightColor: "red" }])
      expect(read({ ...stored, choices: { ...choices, lightAndShadow: { ...former, ...broken } } }).choices.lightAndShadow, JSON.stringify(broken)).toBeNull();
  });

  it("keeps letters and strips in several rows, and says so to an older Quilto", () => {
    for (const layout of [{ kind: "shape", form: "letters", words: "2027", isTall: true }, { kind: "grid", columns: "auto", strips: "rows" }, { kind: "grid", columns: "auto", strips: "reels" }] as const) {
      expect(formatFor({ ...choices, layout, patternOnTop })).toBe(IN_ROWS_FORMAT);
      expect(readCollage({ ...stored, format: IN_ROWS_FORMAT as never, choices: { ...choices, layout } }, pictures)).toMatchObject({ choices: { layout } });
    }
    // Where they can't stand in rows, an older one shows the same.
    for (const words of ["7", "50", "MIA"]) expect(formatFor({ ...choices, layout: { kind: "shape", form: "letters", words, isTall: true, isNeat: true } })).toBe(NEAT_LETTERS_FORMAT);
  });

  it("keeps the space that the rows of a shape were found for", () => {
    const rowsFor = { x: 35, y: 35.5, width: 1010, height: 1280 }, heart = { kind: "shape", form: "heart", isTall: true } as const;
    expect(formatFor({ ...choices, layout: { ...heart, rowsFor } })).toBe(KEPT_ROWS_FORMAT);
    expect(formatFor({ ...choices, layout: heart })).toBeLessThan(KEPT_ROWS_FORMAT);
    expect(readCollage({ ...stored, format: KEPT_ROWS_FORMAT as never, choices: { ...choices, layout: { ...heart, rowsFor } } }, pictures)).toMatchObject({ choices: { layout: { ...heart, rowsFor } } });
    for (const broken of [{ ...rowsFor, width: 0 }, { ...rowsFor, y: -1 }, { x: 1 }, "wide", null]) expect(read({ ...stored, choices: { ...choices, layout: { ...heart, rowsFor: broken } } }).choices.layout).toEqual(heart);
  });

  it("keeps the way letters place their photos, new or former", () => {
    const former = { kind: "shape", form: "letters", words: "25" } as const, neat = { ...former, isNeat: true } as const;
    expect(formatFor({ ...choices, layout: neat, patternOnTop })).toBe(NEAT_LETTERS_FORMAT);
    expect(formatFor({ ...choices, layout: former })).toBeLessThan(NEAT_LETTERS_FORMAT);
    expect(read({ ...stored, format: NEAT_LETTERS_FORMAT as never, choices: { ...choices, layout: neat } }).choices.layout).toEqual(neat);
    expect(read({ ...stored, choices: { ...choices, layout: former } }).choices.layout).toEqual(former);
    expect(read({ ...stored, choices: { ...choices, layout: { ...former, isNeat: "yes" } } }).choices.layout).toEqual(former);
  });

  it("leaves a newer format alone", () => {
    expect(readCollage({ ...stored, format: NEWEST_FORMAT + 1 }, pictures)).toEqual({ kind: "newer" });
    // Also one that was given to something else, which can come after the newest of this version.
    for (const format of [25, 28]) expect(readCollage({ ...stored, format }, pictures)).toEqual({ kind: "newer" });
  });

  it("opens a collage from before a choice existed, and ignores choices it doesn't know", () => {
    const { corners: _, photoStyle: __, ...older } = choices;
    const { choices: opened, isRepaired } = read({ ...stored, choices: { ...older, sparkles: 3 } });
    expect(opened).toEqual({ ...choices, corners: startingChoices.corners, photoStyle: {} });
    expect(isRepaired).toBe(false);
  });

  it("keeps the other photos' own colors when one's are broken or its photo is gone", () => {
    const fine = choices.ownAdjustments;
    for (const broken of [{ "photo-3": "red" }, { "photo-99": fine["photo-12"] }]) {
      const opened = read({ ...stored, choices: { ...choices, ownAdjustments: { ...fine, ...broken } } });
      expect(opened.choices.ownAdjustments).toEqual(fine);
      expect(opened.isRepaired).toBe(true);
    }
  });

  it("loses only the caption that is broken or whose photo is gone, and opens a collage from before there were any", () => {
    for (const broken of [{ "photo-3": 7 }, { "photo-3": null }, { "photo-3": " \n" }, { "photo-99": "Mia" }, JSON.parse('{ "__proto__": "Mia" }')]) {
      const opened = read({ ...stored, choices: { ...choices, captions: { ...choices.captions, ...broken } } });
      expect(opened.choices.captions).toEqual(choices.captions);
      expect(Object.keys(broken).length === 0 || opened.isRepaired).toBe(true);
    }
    expect(read({ ...stored, choices: { ...choices, captions: { "photo-3": { words: `Mia\n${"a".repeat(1000)}`, side: "top" } } } }).choices.captions["photo-3"]).toEqual({ words: `Mia ${"a".repeat(76)}`, side: "top" });
    expect(read({ ...stored, choices: { ...choices, captions: { "photo-3": { words: "Mia", side: "left" } } } }).choices.captions["photo-3"]).toEqual({ words: "Mia" });
    const { captions: _, ...older } = choices;
    expect(read({ ...stored, choices: older })).toMatchObject({ choices: { ...older, captions: {} }, isRepaired: false });
  });

  it("opens a collage from before texts, stickers, marked presets and Keep background", () => {
    const { texts: _, stickers: ____, presetId: __, keepBackground: ___, ...older } = choices;
    const { choices: opened, isRepaired } = read({ ...stored, choices: older });
    expect(opened).toEqual({ ...choices, texts: [], stickers: [], presetId: null, keepBackground: false });
    expect(isRepaired).toBe(false);
  });

  it("keeps the preset only while the look is as it was stored", () => {
    for (const preset of collagePresets) {
      const look = lookOf(preset, { ids: ["photo-3"], colors: [{ color: [0.2, 0.5, 0.9, 1], share: 1 }] });
      const fromPreset = { ...choices, isFreeform: false, ...look, presetId: preset.id };
      const presetIn = (changed: object, ids = pictures) => read(JSON.parse(JSON.stringify({ ...stored, choices: { ...fromPreset, ...changed } })), ids).choices.presetId;
      expect(presetIn({}), preset.id).toBe(preset.id);
      expect(presetIn({ corners: -1 })).toBeNull();
      for (const id of ["matted", "carnival", "from a later Quilto"]) expect(presetIn({ presetId: id })).toBeNull(); // Not on the list, or no longer.
      expect(presetIn({ photoStyle: { frame: { kind: "print", width: 1e9 } } })).toBeNull();
      expect(presetIn({ largePhotoIds: ["photo-99"] })).toBe(preset.id); // Not part of the look.
      expect(presetIn({ presetId: undefined })).toBeNull(); // Stored before it was kept.
      if (look.background.kind === "photo") expect(presetIn({}, new Set(["photo-0"]))).toBeNull();
    }
  });

  it("keeps which look the spaces came with, only while they are as they were stored", () => {
    const [{ gap, margin }, { corners }] = [spacesOf(arrangementOf("circles")!, choices.photoIds.length), spacesOf(arrangementOf("blush")!, choices.photoIds.length)];
    const own = { ...choices, gap, margin, corners, spacesFrom: "circles", cornersFrom: "blush" };
    const opened = (changed: object) => { const { spacesFrom, cornersFrom } = read({ ...stored, choices: { ...own, ...changed } }).choices; return [spacesFrom, cornersFrom]; };
    expect(opened({})).toEqual(["circles", "blush"]);
    for (const broken of [{ gap: -1 }, { margin: "wide" }, { spacesFrom: "from a later Quilto" }, { spacesFrom: 3 }, { spacesFrom: "__proto__" }]) expect(opened(broken)).toEqual([null, "blush"]);
    for (const broken of [{ corners: -1 }, { cornersFrom: "from a later Quilto" }, { cornersFrom: {} }]) expect(opened(broken)).toEqual(["circles", null]);
  });

  it("keeps the spaces that a look had before it was changed, also when photos are added or removed", () => {
    for (const count of [4, 40, 200])
      for (const preset of collagePresets) {
        const photoIds = Array.from({ length: count }, (_, i) => `photo-${i}`);
        const now = withSpacesFor({ ...choices, ...lookOf(preset, { ids: ["photo-3"], colors: [{ color: [0.2, 0.5, 0.9, 1], share: 1 }] }), lockedPhotoIds: [], largePhotoIds: [] }, photoIds);
        const reopened = (changed: object) => read({ ...stored, photoNames: [], choices: { ...now, ...changed } }, new Set(photoIds)).choices;
        const label = `${preset.id}, ${count}`;
        expect(reopened({}), label).toMatchObject({ spacesFrom: now.spacesFrom, cornersFrom: now.cornersFrom });
        for (const others of [[...photoIds, "photo-5000"], photoIds.slice(1)]) {
          for (const then of [{ gap: preset.gap + 3 }, { margin: now.margin + 7 }]) {
            const more = withSpacesFor(reopened(then), others);
            expect(more, label).toMatchObject({ gap: now.gap, margin: now.margin, ...then, spacesFrom: null, cornersFrom: now.cornersFrom });
          }
          expect(withSpacesFor(reopened({ corners: now.corners + 3 }), others), label).toMatchObject({ corners: now.corners + 3, spacesFrom: now.spacesFrom, cornersFrom: null });
        }
      }
  });

  it("takes the spaces of a collage from before that for the person's own, and shows them as before", () => {
    const { spacesFrom: _, cornersFrom: __, ...older } = { ...startingChoices, photoIds: [] as string[] };
    for (const [count, gap] of [[3, "auto"], [24, "auto"], [40, 11], [200, 5], [1000, 2]] as const) {
      const photoIds = Array.from({ length: count }, (_, i) => `photo-${i}`);
      const { choices: opened, isRepaired } = read({ ...stored, photoNames: [], choices: { ...older, photoIds } }, new Set(photoIds));
      expect(opened).toMatchObject({ gap, margin: 56, spacesFrom: null, cornersFrom: null });
      expect(isRepaired).toBe(false);
      expect(withSpacesFor(opened, [...photoIds, "photo-5000"])).toEqual({ ...opened, photoIds: [...photoIds, "photo-5000"] });
    }
  });

  it("keeps every kind of layout", () => {
    const layouts: { [Kind in Layout["kind"]]: Extract<Layout, { kind: Kind }> } = {
      grid: { kind: "grid", columns: 3 }, justified: { kind: "justified", rows: "auto" }, masonry: { kind: "masonry", columns: 4 },
      mosaic: { kind: "mosaic", seed: 2 }, feature: { kind: "feature", at: "center" }, scatter: { kind: "scatter" },
      honeycomb: { kind: "honeycomb" }, circles: { kind: "circles" }, shape: { kind: "shape", form: "letters", words: "A♥50", order: [2, 0, 1] },
      photomosaic: { kind: "photomosaic", photoId: "photo-1", seed: 7, known: 12, likeness: 0.4, gap: 2, corners: 3, lockedAt: { "photo-2": { x: 0.25, y: 0.5 } } },
    };
    const fit = { photos: 4, shape: 1.5, width: 0.85, height: 1 };
    for (const layout of [layouts.grid, layouts.justified, layouts.masonry, layouts.mosaic, layouts.feature, layouts.scatter]) {
      expect(read({ ...stored, choices: { ...choices, layout: { ...layout, fit } } }).choices.layout).toEqual({ ...layout, fit });
      for (const broken of [null, 3, {}, { ...fit, width: 0 }, { ...fit, height: 2 }, { ...fit, shape: "wide" }, { ...fit, photos: 1.5 }]) expect(read({ ...stored, choices: { ...choices, layout: { ...layout, fit: broken } } }).choices.layout).toEqual(layout);
    }
    for (const layout of Object.values(layouts)) expect(read({ ...stored, choices: { ...choices, layout } }).choices.layout).toEqual(layout);
  });

  it("keeps where the large photos are and their size", () => {
    for (const at of ["corner", "center", "spread"] as const)
      for (const size of [undefined, largeSizeLimits.min, -1, 40, largeSizeLimits.max]) {
        const layout = { kind: "feature", at, ...(size !== undefined && { size }) } as const;
        const opened = read({ ...stored, choices: { ...choices, layout } });
        expect(opened.choices.layout).toEqual(layout);
        expect(opened.isRepaired).toBe(false);
      }
  });

  it("keeps the layout that an arrangement was started in, and opens without it if it is broken", () => {
    const plain = choices.arrangement!;
    const startedIn = { layout: { kind: "scatter" }, gap: "auto", margin: 12, photoIds: ["photo-12", "photo-0"] };
    const opened = (arrangement: unknown) => read({ ...stored, choices: { ...choices, arrangement } }).choices.arrangement;
    expect(opened({ ...plain, startedIn })).toEqual({ ...plain, startedIn });
    for (const broken of [1, null, {}, { ...startedIn, layout: "scatter" }, { ...startedIn, gap: -1 }, { ...startedIn, margin: "12" }, { ...startedIn, photoIds: ["photo-0", "photo-0"] }])
      expect(opened({ ...plain, startedIn: broken })).toEqual(plain);
  });

  it("keeps what an arrangement was made from in another size, and opens without that if it is broken or without end", () => {
    const plain = choices.arrangement!;
    const from = (first: unknown) => ({ ...plain, width: 1600, madeFrom: { first, tiles: plain.tiles } });
    const opened = (arrangement: unknown) => read({ ...stored, choices: { ...choices, arrangement } }).choices.arrangement;
    for (const arrangement of [from(plain), from(from(from(plain)))]) expect(opened(arrangement)).toEqual(arrangement);
    for (const madeFrom of [1, null, {}, { first: plain }, { first: { ...plain, width: 0 }, tiles: plain.tiles }, { first: plain, tiles: [...plain.tiles, ...plain.tiles] }])
      expect(opened({ ...plain, madeFrom })).toEqual(plain);
    let deep: unknown = plain;
    for (let i = 0; i < 1000; i++) deep = from(deep);
    expect(JSON.stringify(opened(deep)).length).toBeLessThan(JSON.stringify(plain).length * 8);
    const endless: Record<string, unknown> = { ...plain };
    endless.madeFrom = { first: endless, tiles: plain.tiles };
    expect(opened(endless)).toMatchObject({ tiles: plain.tiles });
  });

  it("keeps how the photos of an arrangement are cut out", () => {
    for (const outline of ["hexagon", "circle"] as const) {
      const arrangement = { ...choices.arrangement!, outline };
      const opened = read({ ...stored, choices: { ...choices, arrangement } });
      expect(opened.choices.arrangement).toEqual(arrangement);
      expect(withHiddenTiles({ ...choices, arrangement }, arrangement).arrangement).toEqual(arrangement);
    }
    expect(read(stored).choices.arrangement).not.toHaveProperty("outline");
  });

  it("leaves captions from before their look could be chosen as they were, and lets go of a place or font that another version has", () => {
    const { captionLook: _, ...older } = choices;
    expect(read({ ...stored, choices: older })).toMatchObject({ isRepaired: false, choices: { captionLook: null } });
    expect(read({ ...stored, choices: { ...choices, captionLook: null } })).toMatchObject({ isRepaired: false, choices: { captionLook: null } });
    expect(read({ ...stored, choices: { ...older, captions: {} } }).choices.captionLook).toEqual(startingChoices.captionLook);
    expect(read({ ...stored, choices: { ...choices, captionLook: { place: "beside", font: "caveat" } } }).choices.captionLook).toEqual({ font: "caveat" });
    expect(read({ ...stored, choices: { ...choices, captionLook: { size: "huge" } } }).choices.captionLook).toEqual({ size: "medium" });
    expect(read({ ...stored, choices: { ...choices, captionLook: { place: "photo", font: "__proto__" } } }).choices.captionLook).toEqual({ place: "photo" });
  });

  it("moves no photo in a collage from before faces had room below them, also when it is stored again", () => {
    const { hasRoomBelowFaces: _, ...older } = choices;
    const opened = read({ ...stored, choices: older });
    expect(opened).toMatchObject({ isRepaired: false, choices: { hasRoomBelowFaces: false } });
    expect(read({ ...stored, choices: opened.choices }).choices.hasRoomBelowFaces).toBe(false);
    expect(startingChoices.hasRoomBelowFaces).toBe(true);
  });

  it("opens a collage from before Adjust as it was, and goes back to the first look there", () => {
    const { usuals: _, ...older } = choices;
    const { choices: opened, isRepaired } = read({ ...stored, choices: older });
    expect(isRepaired).toBe(false);
    expect(opened).toEqual({ ...choices, usuals: startingChoices.usuals });
    expect(read({ ...stored, choices: { ...choices, usuals: { spaces: "circles", style: "__proto__" } } })).toMatchObject({ isRepaired: false, choices: { usuals: { spaces: "circles", style: startingChoices.usuals.style } } });
  });

  it("replaces only what is broken", () => {
    const broken: { [Name in Exclude<keyof CollageChoices, "edges" | "pageAmong" | "fromBeside" | "pageId">]: unknown[] } = { // The id is new after each start.
      photoIds: ["photo-3", [1], ["photo-3", "photo-3"], [""], ["x".repeat(300)], ["image-5"], ["photo-1e3"], ["__proto__"]],
      lockedPhotoIds: [null, { length: 3 }],
      placesTaken: [null, [], "photo-3", 4],
      replacedShapes: [null, [], "photo-3", 4],
      largePhotoIds: [null, 3, "photo-3", ["image-1"], ["photo-3", "photo-3"], ["__proto__"]],
      crops: [null, [], "photo-3", 4],
      layout: [null, [], { kind: "spiral" }, { kind: "grid" }, { kind: "grid", columns: 0 }, { kind: "justified", rows: 1.5 }, { kind: "mosaic", seed: NaN }, { kind: "feature" }, { kind: "feature", at: "left" }, { kind: "feature", at: "corner", size: 101 }, { kind: "feature", at: "corner", size: 0.5 }, { kind: "feature", at: "spread", size: null }, { kind: "feature", at: "spread", size: "40" }],
      isMissingFine: ["true", 1],
      hasRoomBelowFaces: ["true", 1],
      isFreeform: ["true", 1],
      arrangement: [{}, { width: 0, height: 1, tiles: [] }, { width: 1, height: 1, tiles: [{ ...choices.arrangement!.tiles[0], angle: Infinity }] },
        { ...choices.arrangement, tiles: [...choices.arrangement!.tiles, ...choices.arrangement!.tiles] }, { ...choices.arrangement, tiles: new Array(5) }, { ...choices.arrangement, outline: "star" }],
      keepLayout: [null],
      isBackgroundAcross: ["yes", null, 1],
      areThingsAcross: ["yes", null, 1],
      keepsLayoutForFreeform: ["yes", null],
      keepBackground: ["on"],
      size: ["constructor", "__proto__", 3, { width: 40, height: 30 }, { width: 40, height: 30, unit: "m" }, { width: "40", height: 30, unit: "cm" }, { width: 1e6, height: 1e6, unit: "cm" }, { width: 100, height: 20, unit: "cm" }],
      gap: ["wide", -1, NaN, 1e9],
      margin: ["auto", Infinity, -1],
      corners: [undefined, -1, 1e9],
      photoStyle: [null, 4, { shadow: { strength: 2, softness: 1, distance: 1 } }, { shadow: {} }, { frame: { kind: "gold", width: 4 } }, { frame: { kind: "border", width: 4 } }, { frame: { kind: "print", width: -1 } }],
      patternOnTop: [
        "stars", { pattern: "stars" }, { ...patternOnTop, pattern: "scales" }, { ...patternOnTop, colors: ["#ffffff"] }, { ...patternOnTop, colors: ["red", "#ffffff", "#ffffff"] },
        { ...patternOnTop, strength: 2 }, { ...patternOnTop, size: 0 }, { ...patternOnTop, angle: null },
      ],
      background: [null, { kind: "solid" }, { ...photoBackground, blur: 2 }, "#fff", { ...photoBackground, photoId: "image-1" }, { kind: "image", imageId: "photo-0", fit: "tile", blur: 0, color: [0, 0, 0, 1], grain: 0 }],
      collageFrame: [4, {}, { ...startingFrame("wood", photoBackground), kind: "gold" }, { ...startingFrame("wood", photoBackground), width: 1e6 }, { ...startingFrame("wood", photoBackground), color: [1, 1, 2, 1] }, { ...startingFrame("wood", photoBackground), color: "red" }, { ...startingFrame("mac", photoBackground), isDark: "yes" }],
      lightAndShadow: [4, {}, { ...startingLight("palm"), kind: "cloud" }, { ...startingLight("palm"), from: "top" }, { ...startingLight("palm"), strength: 101 }, { ...startingLight("palm"), turn: NaN }, { ...startingLight("palm"), size: "100" }],
      frameWords: [null, 4, ["a"], { title: 4 }, { title: "Lisbon", other: "x" }, { title: "  " }],
      adjustments: [null, 4, "vivid", []],
      ownAdjustments: [null, 4, []],
      animeStyles: [null, 4, "soft", { length: 2 }, ["__proto__"], [3]],
      matching: [null, 4, "60", { strength: -1, photoId: null }, { strength: 101, photoId: null }, { strength: 60, photoId: 3 }],
      captions: [null, 4, [], "Grandma"],
      captionLook: [4, [], "under"],
      texts: [null, "Hi", {}, { length: 1 }],
      stickers: [null, "heart", {}, { length: 1 }],
      presetId: [3, {}],
      fromLook: [null, "matching", {}],
      spacesFrom: [3, {}],
      cornersFrom: [3, {}],
      usuals: [null, 3, [], {}, { spaces: "circles" }, { spaces: "circles", style: {} }],
      aside: [], // It is left out without a repair, see page-switch.test.ts.
      pages: [4, "all", [], {}, { before: 3, after: [] }],
      goesOver: [4, "photo-3", {}, { photoId: "photo-3" }, { photoId: 3, share: 0.3 }, { photoId: "photo-3", share: 0.9 }, { photoId: "photo-3", share: NaN }],
    };
    for (const [name, values] of Object.entries(broken))
      for (const value of values) {
        const { choices: opened, isRepaired } = read({ ...stored, choices: { ...choices, [name]: value } });
        expect(isRepaired, `${name} ${JSON.stringify(value)}`).toBe(true);
        for (const [other, expected] of Object.entries({ ...choices, pageId: opened.pageId }))
          if (other !== name) expect(opened[other as keyof CollageChoices], `${other} when ${name} is ${JSON.stringify(value)}`).toEqual(expected);
      }
  });

  it("loses only the shape of a place that is broken, and opens a collage from before there were any", () => {
    for (const shape of [0, -1, NaN, Infinity, 1e300, "1", null, { width: 1 }]) {
      const { choices: opened, isRepaired } = read({ ...stored, choices: { ...choices, replacedShapes: { "photo-0": 0.75, "photo-3": shape } } });
      expect(opened.replacedShapes, String(shape)).toEqual({ "photo-0": 0.75 });
      expect(isRepaired).toBe(true);
    }
    expect(read({ ...stored, choices: { ...choices, replacedShapes: { "photo-0": 0.75, "photo-99": 2 } } }).choices.replacedShapes).toEqual({ "photo-0": 0.75 });
    const { replacedShapes: _, ...older } = choices;
    expect(read({ ...stored, choices: older })).toMatchObject({ choices: { ...older, replacedShapes: {} }, isRepaired: false });
  });

  it("shows every stored photo when the list or all of it is broken", () => {
    for (const value of [null, 5, "x", [], {}, { ...stored, choices: 4 }]) {
      const { choices: opened, isRepaired } = read(value, new Set(["photo-1", "photo-2", "image-0"]));
      expect(opened).toEqual({ ...startingChoices, photoIds: ["photo-1", "photo-2"] });
      expect(isRepaired).toBe(true);
    }
  });

  it("falls back to the background's color when its picture is gone, and forgets what was chosen for photos that are not there", () => {
    const { choices: opened } = read({ ...stored, choices: { ...choices, lockedPhotoIds: ["photo-0", "photo-99"], largePhotoIds: ["photo-3", "photo-99"] } }, new Set(["photo-3"]));
    expect(opened.background).toEqual({ kind: "solid", color: photoBackground.color, grain: 0.1 });
    expect(opened.lockedPhotoIds).toEqual(["photo-0"]);
    expect(opened.largePhotoIds).toEqual(["photo-3"]);
  });

  it("opens a collage from when only one photo could be large", () => {
    const { largePhotoIds: _, ...older } = choices;
    for (const [enlargedPhotoId, large] of [["photo-3", ["photo-3"]], ["photo-0", []], [null, []], [3, []], ["__proto__", []]] as const) {
      const opened = read({ ...stored, choices: { ...older, layout: { kind: "feature", at: "corner" }, enlargedPhotoId } });
      expect(opened.choices.largePhotoIds, String(enlargedPhotoId)).toEqual(large);
      expect(opened.isRepaired).toBe(false);
      expect(drawnLayout(opened.choices)).toEqual({ kind: "feature", at: "corner" });
    }
  });

  it("never throws, whatever part is replaced by whatever", () => {
    const junk = [undefined, null, NaN, -1, 1e300, "", "photo-3", [], {}, [[]], true, { length: 1e9 }];
    const everywhere = (value: unknown, replacement: unknown): unknown[] => [
      replacement,
      ...(typeof value === "object" && value !== null
        ? Object.entries(value).flatMap(([key, part]) => everywhere(part, replacement).map((changed) => (Array.isArray(value) ? value.with(Number(key), changed) : { ...value, [key]: changed })))
        : []),
    ];
    for (const replacement of junk) for (const value of everywhere(stored, replacement)) expect(() => readCollage(value, pictures)).not.toThrow();
  });
});

describe("readPicture", () => {
  const sample = { width: 2, height: 1, pixels: new Uint8ClampedArray(8) };
  const picture = { name: "a.jpg", width: 4000, height: 3000, fileSize: 5e6, fileDate: 1.7e12, sample, small: new Uint8Array([1, 2]) };

  it("reads what was stored, with and without a small copy", () => {
    expect(readPicture(picture)).toEqual(picture);
    const { small: _, ...image } = picture;
    expect(readPicture(image)).toEqual(image);
  });

  it("refuses anything broken", () => {
    for (const changes of [{ name: 3 }, { width: 0 }, { width: 1.5 }, { height: Infinity }, { small: "x" }, { small: [1] }, { fileSize: -1 }, { fileDate: "now" }, { sample: undefined }, { sample: { ...sample, width: 3 } }, { sample: { ...sample, pixels: [0] } }])
      expect(readPicture({ ...picture, ...changes }), JSON.stringify(changes)).toBeUndefined();
    for (const value of [undefined, null, 3, []]) expect(readPicture(value)).toBeUndefined();
  });
});

describe("kept files", () => {
  const sample = { width: 2, height: 1, pixels: new Uint8ClampedArray([1, 2, 3, 255, 4, 5, 6, 0]) };
  const picture = { name: "é <b>.jpg", width: 4000, height: 3000, fileSize: 5e6, fileDate: 1.7e12, sample, small: new Uint8Array([1, 2, 3]) };

  it("gives back what was packed", async () => {
    expect(await unpackCollage(packCollage(stored, false))).toEqual(stored);
    const asBytes = packCollage(stored, true);
    expect(await unpackCollage(asBytes)).toEqual({ ...stored, format: 2 });
    expect(readCollage(await unpackCollage(asBytes), pictures)).toEqual(readCollage(stored, pictures));
    // The versions that only know files leave everything above 1 alone. Below that, they would take bytes for a damaged collage.
    expect(asBytes.format).toBeGreaterThan(1);
    expect(packCollage(stored, false).format).toBe(1);
    expect(await unpackPicture(packPicture(picture))).toEqual(picture);
    const { small: _, ...image } = picture;
    expect(await unpackPicture(packPicture(image))).toEqual(image);
  });

  it("keeps where the faces are, and loses only those when they are broken", async () => {
    const face = { x: 0.1, y: -0.01, width: 0.2, height: 0.3 };
    for (const faces of [[], [face], [face, { ...face, x: 0.5 }]]) expect(await unpackPicture(packPicture({ ...picture, faces }))).toEqual({ ...picture, faces });
    for (const faces of [null, 3, "x", {}, [3], [null], [face, { ...face, width: -1 }], [{ ...face, x: "0" }], [{ ...face, y: 1e9 }], [{ x: 0, y: 0 }], Array(1e4).fill(face)])
      expect(readPicture({ ...picture, faces }), JSON.stringify(faces).slice(0, 80)).toEqual(picture);
  });

  it("says which file a picture is of without reading it, unless it is from before", () => {
    const { type } = packPicture({ ...picture, fileSize: 5, fileDate: -7.5 });
    expect(fileOfPacked(new Blob([], { type }))).toEqual({ fileSize: 5, fileDate: -7.5 });
    for (const other of ["", "image/png", "5"]) expect(fileOfPacked(new Blob([], { type: other }))).toBeUndefined();
  });

  it("puts nothing about the photos outside of files", () => {
    expect(Object.keys(packCollage(stored, false))).toEqual(["format", "changedAt", "data"]);
  });

  it("doesn't trip over a file that is cut off or something else", async () => {
    const whole = new Uint8Array(await packPicture(picture).arrayBuffer());
    for (let length = 0; length < whole.length - 3; length++) expect(await unpackPicture(new Blob([whole.slice(0, length)])), `${length} bytes`).toBeUndefined();
    for (const value of [undefined, null, 3, {}, new Blob(["x".repeat(99)])]) expect(await unpackPicture(value)).toBeUndefined();
    for (const value of [undefined, null, 3, {}, { format: 1, data: new Blob(["{"]) }, { format: 1, data: new Blob(["null"]) }])
      expect(readCollage(await unpackCollage(value), new Set(["photo-1"]))).toMatchObject({ kind: "collage", isRepaired: true });
    expect(readCollage(await unpackCollage({ ...packCollage(stored, false), format: 99 }), pictures)).toEqual({ kind: "newer" });
  });
});

describe("pictureIdsOf", () => {
  it("has the photos and the picture behind them", () => {
    expect([...pictureIdsOf(choices)]).toEqual(["photo-3", "photo-0", "photo-12", "photo-7"]);
    expect([...pictureIdsOf({ ...choices, background: { kind: "image", imageId: "image-2", fit: "tile", blur: 0, color: [0, 0, 0, 1], grain: 0 } })].at(-1)).toBe("image-2");
    expect([...pictureIdsOf(startingChoices)]).toEqual([]);
    expect([...pictureIdsOf({ ...choices, photoIds: [] })]).toEqual([]);
  });
});

it("places the photos of a kept collage where they were before, in every layout", () => {
  // Written by the version before the presets from Diwali to Velvet. A new way to arrange needs a mark in the layout, never other numbers here.
  const before = JSON.parse(readFileSync(new URL("places-before.json", import.meta.url), "utf8")) as { layout: Layout; angles: number[] | null; places: number[] }[];
  expect(new Set(before.map(({ layout }) => layout.kind))).toEqual(new Set(["justified", "masonry", "grid", "mosaic", "feature", "scatter", "honeycomb", "circles", "shape"]));
  const shapes = [[3, 2], [2, 3], [4, 3], [1, 1], [9, 16]] as const;
  for (const { layout, angles, places } of before) {
    const { choices: opened } = read({ ...stored, choices: { ...choices, layout, isFreeform: false, arrangement: null } });
    const photos = Array.from({ length: 30 }, (_, i) => ({ id: `photo-${i}`, width: shapes[i % 5]![0], height: shapes[i % 5]![1] }));
    const placed = placeLayout(photos, { canvas: { width: 1080, height: 1920 }, layout: opened.layout, margin: 54, gap: 21.6, cornerRadius: 0, background: opened.background });
    expect([...placed.placements], JSON.stringify(layout)).toEqual(places);
    expect(placed.angles ? [...placed.angles] : null, JSON.stringify(layout)).toEqual(angles);
  }
});
