import { describe, expect, test } from "vitest";
import { collagePresets, drawingFrom, lookOf } from "@quilto/engine";
import type { CollageText } from "@quilto/engine";
import { startingChoices } from "../src/collage-choices.ts";
import type { CollageChoices } from "../src/collage-choices.ts";
import { startingLight } from "../src/light-and-shadow.ts";
import { readCollage } from "../src/kept-collage.ts";
import { changesFrom, isLookFile, lookFile, lookFrom, lookToSave, MOST_LOOK_BYTES, namedOf, readLook, usableName } from "../src/saved-looks.ts";

const text = (id: string, more: Partial<CollageText> = {}): CollageText => ({ id, words: "Grandma’s garden", x: 0.2, y: 0.7, width: 0.4, size: 0.05, angle: 8, align: "left", font: "montserrat", color: [1, 1, 1, 1], backing: { kind: "none" }, ...more });
const ids = (count: number) => Array.from({ length: count }, (_, i) => `photo-${i + 3}`);
const collage = (more: Partial<CollageChoices> = {}): CollageChoices => ({ ...startingChoices, photoIds: ids(5), ...more });
const full = collage({
  layout: { kind: "shape", form: "letters", words: "MIA", example: "50" }, gap: 9, margin: 33, spacesFrom: null, corners: 12, cornersFrom: null,
  photoStyle: { frame: { kind: "paper", width: 14 } }, lightAndShadow: startingLight("palm"), adjustments: { ...startingChoices.adjustments, saturation: -40 }, matching: { strength: 60, photoId: "photo-6" },
  patternOnTop: { pattern: "stars", colors: "auto", size: 1, strength: 1, angle: 0 },
  background: { kind: "photo", photoId: "photo-4", blur: 0.6, color: [0.4, 0.4, 0.4, 1], grain: 0 },
  texts: [text("text-1", { titleAt: "top", color: [1, 0, 0, 1] }), text("text-2", { backing: { kind: "box", color: [0, 0, 0, 1] } })],
  captions: { "photo-3": { words: "Uncle Ben" } }, frameWords: { title: "Our week" }, ownAdjustments: { "photo-3": startingChoices.adjustments }, crops: { "photo-3": { zoom: 2 } }, lockedPhotoIds: ["photo-5"],
});

describe("a saved look", () => {
  test("has no drawing of a word that a font drew, and one that has it is read without it", async () => {
    const drawn = drawingFrom({ columns: 40, lines: 30, distances: Float32Array.from({ length: 1200 }, (_, i) => Math.hypot((i % 40) - 20, Math.floor(i / 40) - 15) - 12) });
    const letters = { kind: "shape", form: "letters", words: "মা", drawn, example: "30" } as const;
    const look = lookToSave({ ...full, layout: letters }, "Maa");
    const text = await lookFile(look).text();
    expect(text).not.toMatch(/drawn|মা/);
    expect(await lookFrom(lookFile(look))).toMatchObject({ lost: [], choices: { layout: { kind: "shape", form: "letters", example: "30" } } });
    expect({ ...full, ...changesFrom(look, full, 5) }.layout).toEqual({ kind: "shape", form: "letters", example: "30" });

    const older = JSON.parse(text);
    older.choices.layout.drawn = drawn;
    const read = (await lookFrom(new File([JSON.stringify(older)], "Maa.quilto-look.txt")))!;
    expect([read.lost, read.choices.layout]).toEqual([[], look.choices.layout]);
    expect(await lookFile(read).text()).not.toContain("drawn");
  });

  test("comes back whole, on a collage with other photos and words", () => {
    const look = lookToSave(full, "Beach");
    expect([look.name, look.lost]).toEqual(["Beach", []]);
    const other = collage({ isFreeform: true, photoIds: ["photo-90", "photo-91"], texts: [text("text-7", { words: "Hello" }), text("text-8", { words: "Title", titleAt: "bottom" })] });
    const next = { ...other, ...changesFrom(look, other, 2) };
    expect(next).toMatchObject({ gap: 9, margin: 33, corners: 12, photoStyle: full.photoStyle, lightAndShadow: full.lightAndShadow, patternOnTop: full.patternOnTop, adjustments: full.adjustments, matching: { strength: 60, photoId: null }, isFreeform: false, photoIds: other.photoIds, captions: {}, frameWords: {} });
    expect(next.layout).toEqual({ kind: "shape", form: "letters", example: "50" });
    expect(next.background).toEqual({ ...full.background, photoId: "photo-90" });
    expect(next.texts).toEqual([
      { ...other.texts[0], backing: full.texts[1]!.backing },
      { ...other.texts[1], color: [1, 0, 0, 1] },
    ]);
  });

  test("has no words, names, photos or places of the collage in it", async () => {
    const written = await lookFile(lookToSave(full, "Beach")).text();
    for (const personal of ["MIA", "Grandma", "Ben", "Our week", "photo-3", "photo-4", "photo-5", "photo-6", "0.7"]) expect(written).not.toContain(personal);
    const mosaic = await lookFile(lookToSave(collage({ layout: { kind: "photomosaic", photoId: "photo-4", seed: 3, likeness: 0.4, gap: 0, corners: 0, lockedAt: { "photo-5": { x: 0.123, y: 0.5 } } } }), "Face")).text();
    for (const personal of ["photo-4", "photo-5", "0.123"]) expect(mosaic).not.toContain(personal);
  });

  test("has nothing of what was only right for the photos of that collage", () => {
    const layoutOf = (layout: CollageChoices["layout"]) => lookToSave(collage({ layout }), "Look").choices.layout;
    expect(layoutOf({ kind: "shape", form: "heart", order: [4, 3, 2, 1, 0] } as never)).toEqual({ kind: "shape", form: "heart" });
    expect(layoutOf({ kind: "photomosaic", photoId: "photo-4", seed: 3, likeness: 0.4, gap: 0, corners: 0, lockedAt: {}, known: 5 })).not.toHaveProperty("known");
    expect(layoutOf({ kind: "grid", columns: 3, wide: [1, 4] })).toEqual({ kind: "grid", columns: 3 });
    for (const layout of [{ kind: "honeycomb", isCentered: true }, { kind: "shape", form: "heart", isTall: true }] as const) expect(layoutOf(layout)).toEqual(layout);
    expect(layoutOf({ kind: "grid", columns: 3, fit: { width: 0.7, height: 0.7, photoCount: 5 } } as never)).toEqual({ kind: "grid", columns: 3 });
  });

  test("keeps that a text has its color or nothing behind it because somebody chose that", () => {
    const chosen = { font: "abril-fatface", followsBackground: false } as const;
    const look = lookToSave(collage({ texts: [text("text-1", { ...chosen, titleAt: "top" }), text("text-2", chosen)] }), "Mine");
    expect(look.lost).toEqual([]);
    const other = collage({ texts: [text("text-7", { font: "abril-fatface" }), text("text-8", { font: "abril-fatface", titleAt: "bottom", followsBackground: true, withShadow: true })] });
    const { texts } = changesFrom(look, other, 5);
    expect(texts!.map(({ followsBackground, withShadow }) => [followsBackground, withShadow])).toEqual([[false, undefined], [false, undefined]]);
  });

  test("keeps the colors of effects", () => {
    const adjustments = { ...startingChoices.adjustments, effect: "pink-light" as const, effectColors: [[0.2, 0.5, 1, 1]] as const };
    const look = lookToSave(collage({ adjustments }), "Blue light");
    expect([look.lost, look.choices.adjustments]).toEqual([[], adjustments]);
  });

  test("leaves the background alone when that is a picture of the person's own", () => {
    const look = lookToSave(collage({ background: { kind: "image", imageId: "image-3", blur: 0, fit: "cover", zoom: 1, x: 0.5, y: 0.5, color: [1, 0, 0, 1], grain: 0 } as never }), "Mine");
    expect(look.choices.background).toBeUndefined();
    expect(changesFrom(look, full, 5)).not.toHaveProperty("background");
  });

  test("leaves alone what the person keeps", () => {
    const changes = changesFrom(lookToSave(full, "Beach"), collage({ keepLayout: true, keepBackground: true }), 5);
    for (const kept of ["layout", "gap", "margin", "spacesFrom", "isFreeform", "background", "patternOnTop", "collageFrame"]) expect(changes).not.toHaveProperty(kept);
    expect(changes.photoStyle).toEqual(full.photoStyle);
  });

  test("of a preset gets that preset's spaces for as many photos as there are", () => {
    for (const preset of collagePresets) {
      const photos = (count: number) => ({ ids: ids(count), colors: [] });
      const saved = collage({ photoIds: ids(300), ...lookOf(preset, photos(300)) });
      const look = lookToSave(saved, preset.name);
      expect(look.lost, preset.id).toEqual([]);
      const { gap, margin, corners } = lookOf(preset, photos(7));
      expect(changesFrom(look, collage({ photoIds: ids(7) }), 7), preset.id).toMatchObject({ gap, margin, corners, photoStyle: preset.photoStyle });
    }
  });

  test("stays marked in a kept collage, and any other mark is dropped", () => {
    const opened = (presetId: unknown) => (readCollage({ format: 1, choices: { ...full, presetId } }, new Set(full.photoIds)) as { choices: CollageChoices }).choices.presetId;
    expect(opened("mine-0a1b2c")).toBe("mine-0a1b2c");
    for (const other of ["mine-", "mine-<b>", "mine-A", `mine-${"a".repeat(31)}`, "nobody-knows"]) expect(opened(other), other).toBe(null);
  });
});

describe("a shared look", () => {
  const shared = async (change: (written: { choices: Record<string, unknown>; parts: Record<string, unknown> } & Record<string, unknown>) => void) => {
    const written = JSON.parse(await lookFile(lookToSave(full, "Beach")).text());
    change(written);
    return lookFrom(new File([JSON.stringify(written)], "Beach.quilto-look.txt"));
  };

  test("is the same with an id of its own", async () => {
    const look = lookToSave(full, "Beach: day 1/2");
    const file = lookFile(look);
    expect(file.name).toBe("Beach  day 1 2.quilto-look.txt");
    const opened = await lookFrom(file);
    expect(opened!.choices).toEqual(look.choices);
    expect(opened!.name).toBe(look.name);
    expect(opened!.id).not.toBe(look.id);
    expect((await lookFrom(file))!.id).not.toBe(opened!.id); // Or the second one would take its place.
  });

  test("names what this Quilto can't use, keeps the rest, and loses nothing when it is handed on", async () => {
    const opened = await shared(({ choices, parts }) => {
      choices.confetti = { kind: "stars" };
      parts.confetti = "confetti";
      choices.unnamed = 1;
      choices.photoStyle = { frame: { kind: "lace", width: 3 } };
      choices.background = { kind: "aquarium" };
    });
    expect(opened!.lost.toSorted()).toEqual(["background", "confetti", "photo frame", "something newer"]);
    expect(opened!.choices).toMatchObject({ gap: 9, margin: 33 });
    for (const part of ["photoStyle", "background", "confetti"]) expect(opened!.choices).not.toHaveProperty(part);
    expect(await lookFile(opened!).text()).toContain("aquarium");
  });

  test("gives a collage no words and no order, whatever is in the file", async () => {
    const opened = await shared(({ choices }) => {
      choices.layout = { kind: "shape", form: "letters", words: "HEY", order: [1, 0] };
      choices.matching = { strength: 30, photoId: "photo-0" };
    });
    expect(changesFrom(opened!, full, 5)).toMatchObject({ layout: { kind: "shape", form: "letters" }, matching: { strength: 30, photoId: null } });
    expect(opened!.choices.layout).toEqual({ kind: "shape", form: "letters" });
  });

  test("has a short list of what can't be used, however many parts are in the file", async () => {
    const opened = await shared(({ choices, parts }) => {
      for (let i = 0; i < 1500; i++) [choices[`part${i}`], parts[`part${i}`]] = [1, `A part with quite a long name ${i}`];
    });
    expect(opened!.lost).toHaveLength(5); // One more than are named. Naming each would take seconds.
    expect(Object.keys((opened!.stored as { choices: object }).choices).length).toBeGreaterThan(1500);
    expect(namedOf(opened!.lost)).toEqual([...Array<string>(4).fill("A part with quite a lon…"), "more"]);
    expect(namedOf(["filter", "confetti"])).toEqual(["filter", "confetti"]);
  });

  test("isn't read when it is far too large", async () => {
    const written = await lookFile(lookToSave(full, "Beach")).text();
    expect(await lookFrom(new File([written + " ".repeat(MOST_LOOK_BYTES)], "Beach.quilto-look.txt"))).toBeUndefined();
  });

  test("isn't taken when it could not be stored", async () => {
    const deep = `{"kind":"quilto look","name":"Beach","choices":{"gap":9,"later":${"[".repeat(50_000)}${"]".repeat(50_000)}}}`;
    expect(await lookFrom(new File([deep], "Beach.quilto-look.txt"))).toBeUndefined();
  });

  test("can be anything", async () => {
    const from = (content: string) => lookFrom(new File([content], "x.txt"));
    for (const content of ["", "[]", "null", "7", "{}", '{"kind":"quilto look"}', '{"kind":"quilto look","choices":[]}', "x".repeat(200_000)]) expect(await from(content), content.slice(0, 40)).toBeUndefined();
    const odd = await from(JSON.stringify({ kind: "quilto look", name: 7, parts: null, choices: { gap: 1e9, margin: "a", layout: { kind: "photomosaic" }, texts: "<b>", constructor: 1, background: { kind: "image", imageId: "image-1" } } }));
    expect(odd!.name).toBe("My look");
    expect(odd!.choices).toEqual({});
    expect(odd!.lost.toSorted()).toEqual(["background", "gap", "layout", "look of texts", "padding", "something newer"]);
    expect(changesFrom(odd!, full, 5)).not.toHaveProperty("layout");
  });

  test("is known by its name, also when it was downloaded twice", () => {
    for (const name of ["Beach.quilto-look.txt", "Beach.quilto-look (1).txt", "Beach.QUILTO-LOOK.txt"]) expect(isLookFile({ name } as File), name).toBe(true);
    for (const name of ["Beach.quilto", "Beach.txt", "quilto-look.jpg", "a.quilto-look.jpg"]) expect(isLookFile({ name } as File), name).toBe(false);
  });
});

test("a name is one line that can be seen", () => {
  expect(usableName("  Our \n\u202E week\u0000 ")).toBe("Our week");
  expect(usableName("🌞".repeat(60))).toBe("🌞".repeat(40));
  for (const whole of ["Mia 👨‍👩‍👧", "🏳️‍🌈", "می‌خواهم"]) expect(usableName(whole)).toBe(whole);
  expect(usableName("👨‍👩‍👧".repeat(60))).toBe("👨‍👩‍👧".repeat(40));
  expect(usableName(`a${"\u0301".repeat(5000)}`).length).toBeLessThan(400);
  for (const none of ["", "  ", "\u200B", "\u200D", 7, null]) expect(usableName(none)).toBe("");
  expect(readLook({ id: "x", choices: {} })).toBeUndefined();
});
