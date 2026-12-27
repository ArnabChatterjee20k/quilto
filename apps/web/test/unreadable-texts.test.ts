import type { Background, Collage, CollageSticker, CollageText, Color } from "@quilto/engine";
import { expect, it } from "vitest";
import { changeText, parseTexts } from "@quilto/engine";
import { startingChoices, textsOf } from "../src/collage-choices.ts";
import { INK, WHITE } from "../src/background-choices.ts";
import { captionNote, textNote } from "../src/print-note.ts";
import { isLostOnBackground, isLostWhereItIs, lookWhereItLands, partBesidePhotos } from "../src/unreadable-texts.ts";

const red: Color = [0.42, 0.14, 0.2, 1];
const solid = (color: Color): Background => ({ kind: "solid", color, grain: 0 });
/** One photo in the middle of a canvas of 1000 by 1000. */
const picture = (background: Background, angle = 0) => ({ collage: { background, canvas: { width: 1000, height: 1000 } } as Collage, placements: Float32Array.of(200, 200, 600, 600), angles: Float32Array.of(angle), stickers: [] as readonly CollageSticker[] });
const letters = (color: Color, kind: CollageText["backing"]["kind"] = "none") => ({ color, backing: kind === "none" ? { kind } : { kind, color: WHITE } }) as CollageText;
/** Ten letters in a row of 500, turned around its middle. */
const at = (y: number, x = 500, angle = 0) => Array.from({ length: 10 }, (_, i) => {
  const [from, turn] = [i * 50 - 225, (angle * Math.PI) / 180];
  return { x: x + from * Math.cos(turn), y: y + from * Math.sin(turn), width: 40, height: 80, angle, hasEmoji: false };
});

it("finds dark letters on a dark background, and none that can be read", () => {
  expect(isLostOnBackground(letters(INK), at(100), picture(solid(red)))).toBe(true);
  expect(isLostOnBackground(letters(WHITE), at(100), picture(solid(red)))).toBe(false);
  expect(isLostOnBackground(letters(WHITE), at(100), picture(solid(WHITE)))).toBe(true);
  for (const kind of ["box", "shadow", "outline"] as const) expect(isLostOnBackground(letters(INK, kind), at(100), picture(solid(red)))).toBe(false);
});

it("only looks at what is beside the photos", () => {
  expect(isLostOnBackground(letters(INK), at(500), picture(solid(red)))).toBe(false);
  expect(isLostOnBackground(letters(INK), at(500, 200), picture(solid(red)))).toBe(true); // Half of it.
  expect(isLostOnBackground(letters(INK), at(500, 370), picture(solid(red)))).toBe(false); // A little of it.
  expect(isLostOnBackground(letters(INK), at(500, 230, 90), picture(solid(red)))).toBe(false);
  expect(isLostOnBackground(letters(INK), at(150), picture(solid(red)))).toBe(true);
  expect(isLostOnBackground(letters(INK), at(150).slice(4, 6), picture(solid(red), 45))).toBe(false); // On the turned photo's corner.
});

it("says nothing when the background can be clear there", () => {
  const gradient = (...colors: Color[]): Background => ({ kind: "linear-gradient", angle: 0, grain: 0, stops: colors.map((color, i) => ({ color, at: i })) }) as unknown as Background;
  expect(isLostOnBackground(letters(INK), at(100), picture(gradient(red, WHITE)))).toBe(false);
  expect(isLostOnBackground(letters(INK), at(100), picture(gradient(red, INK)))).toBe(true);
  expect(isLostOnBackground(letters(WHITE), at(100), picture({ kind: "transparent" } as Background))).toBe(false);
});

it("leaves out emoji, and what is cut off", () => {
  const emoji = (words: ReturnType<typeof at>) => words.map((word) => ({ ...word, hasEmoji: true }));
  expect(isLostOnBackground(letters(INK), emoji(at(100)), picture(solid(red)))).toBe(false);
  expect(isLostOnBackground(letters(INK), [...emoji(at(100)), ...at(500)], picture(solid(red)))).toBe(false);
  expect(isLostOnBackground(letters(INK), [...emoji(at(500)), ...at(100)], picture(solid(red)))).toBe(true);
  const full = { ...picture(solid(red)), placements: Float32Array.of(0, 0, 1000, 1000) };
  expect(isLostOnBackground(letters(INK), at(500, 0), full)).toBe(false); // Its left half is off the collage.
  expect(isLostOnBackground(letters(INK), at(-200), full)).toBe(false);
});

it("knows how much of a frame is beside the photos", () => {
  const part = (y: number, angles?: Float32Array) => partBesidePhotos({ x: 500, y, width: 500, height: 90, angle: 0 }, Float32Array.of(200, 200, 600, 600), angles);
  expect(part(100)).toBe(1);
  expect(part(500)).toBe(0);
  expect(part(170)).toBeCloseTo(2 / 3, 9); // One of three rows is on it.
  expect(part(170, Float32Array.of(45))).toBeLessThan(0.7);
});

it("makes a new text readable where it lands", () => {
  const none = { kind: "none" } as const;
  const shadow = { kind: "shadow", color: INK } as const;
  expect(lookWhereItLands({ font: "montserrat", color: INK, backing: none }, false, solid(WHITE))).toEqual({ color: INK, backing: { kind: "box", color: WHITE } });
  expect(lookWhereItLands({ font: "montserrat", color: WHITE, backing: none }, false, solid(red))).toEqual({ color: WHITE, backing: { kind: "box", color: INK } });
  expect(lookWhereItLands({ font: "montserrat", color: WHITE, backing: shadow }, false, solid(red))).toEqual({ color: WHITE, backing: shadow });
  expect(lookWhereItLands({ font: "montserrat", color: red, backing: shadow }, true, solid(WHITE))).toEqual({ color: red, backing: none });
  expect(lookWhereItLands({ font: "montserrat", color: INK, backing: none }, true, solid(red))).toEqual({ color: WHITE, backing: none, followsBackground: true, withShadow: true });
  // A picture behind everything is like a photo.
  expect(lookWhereItLands({ font: "montserrat", color: INK, backing: none }, true, { kind: "transparent" })).toEqual({ color: INK, backing: { kind: "box", color: WHITE } });
});

it("lets a text beside the photos follow the background, until a person chooses its color", () => {
  const text = { id: "a", words: "Mia", x: 0.5, y: 0.9, width: 0.5, size: 0.05, angle: 0, font: "montserrat", align: "center", color: INK, backing: { kind: "none" } } as const;
  const drawnOn = (one: CollageText, background: Background) => {
    const [{ color, backing }] = textsOf({ ...startingChoices, texts: [one], background }) as [CollageText];
    return { color, backing: backing.kind };
  };
  const [landed] = changeText([text], "a", lookWhereItLands(text, true, solid(WHITE))) as [CollageText];
  expect(drawnOn(landed, solid(WHITE))).toEqual({ color: INK, backing: "none" });
  expect(drawnOn(landed, solid([0.1, 0.1, 0.15, 1]))).toEqual({ color: WHITE, backing: "none" });
  expect(drawnOn(text, solid([0.1, 0.1, 0.15, 1]))).toEqual({ color: INK, backing: "none" }); // One that was kept before stays as it was.
  const [onPhotos] = changeText([landed], "a", lookWhereItLands(landed, false, solid(WHITE))) as [CollageText];
  expect(onPhotos).not.toHaveProperty("followsBackground");
  const { texts } = parseTexts(JSON.parse(JSON.stringify([landed])));
  expect(texts).toEqual([landed]);
});

it("names what is wrong with a text once each", () => {
  expect(textNote([], [])).toBe("");
  expect(textNote(["Mia"], [])).toBe("“Mia” is cut off at the edge.");
  expect(textNote([], ["Mira &\nJonas"])).toBe("“Mira & Jonas” is hard to read on this background.");
  expect(textNote(["Mia", "Lena"], ["Mia", "Lena"])).toBe("2 texts are cut off at the edge. 2 texts are hard to read on this background.");
});

it("doesn't call letters on a ribbon lost", () => {
  const ribbon: CollageSticker = { id: "a", drawing: "banner", x: 0.5, y: 0.1, size: 0.7, angle: 0, color: red };
  const onWhite = picture(solid(WHITE));
  expect(isLostOnBackground(letters(WHITE), at(100), { ...onWhite, stickers: [ribbon] })).toBe(false);
  expect(isLostOnBackground(letters(WHITE), at(100), { ...onWhite, stickers: [{ ...ribbon, angle: 90 }] })).toBe(true); // It reaches past it.
});

it("counts every caption that loses its end, also when it is too small to read as well", () => {
  const collage = { canvas: { width: 1000, height: 1000 } };
  const caption = (size: number, isCut: boolean) => ({ size, isCut });
  expect(captionNote([caption(30, false)], collage)).toBe("");
  expect(captionNote([caption(30, false), caption(30, true)], collage)).toBe("1 caption doesn’t fit and ends in “…”.");
  expect(captionNote([caption(5, true), caption(5, true), caption(30, true), caption(5, false)], collage)).toBe("3 captions don’t fit and end in “…”. 3 captions are too small to read.");
});

it("measures captions by the whole picture, also inside of a frame", () => {
  const inside = { canvas: { width: 500, height: 500 } };
  expect(captionNote([{ size: 8, isCut: false }], inside)).toBe("");
  expect(captionNote([{ size: 8, isCut: false }], { ...inside, within: { canvas: { width: 1000, height: 1000 }, x: 250, y: 250, corners: [0, 0] } })).toBe("1 caption is too small to read.");
});

/** The left part of the canvas in one color, and the rest in another. */
function behind(left: number, right: number, part = 0.5, alpha = 255) {
  const [width, height] = [100, 100];
  return { width, height, data: Uint8ClampedArray.from({ length: width * height * 4 }, (_, i) => (i % 4 === 3 ? alpha : (i / 4) % width < width * part ? left : right)) };
}

it("finds letters that are as dark as the photos behind them, when that is most of them", () => {
  const on = picture(solid(WHITE)), isLost = (color: Color, there: ReturnType<typeof behind>, kind?: CollageText["backing"]["kind"], words = at(500)) => isLostWhereItIs(letters(color, kind), words, on, there);
  expect(isLost(INK, behind(20, 20))).toBe(true);
  expect(isLost(WHITE, behind(20, 20))).toBe(false);
  expect(isLost(WHITE, behind(240, 240))).toBe(true);
  expect(isLost(INK, behind(20, 240, 0.6))).toBe(true);
  expect(isLost(INK, behind(20, 240, 0.4))).toBe(false); // Most can be read.
  for (const kind of ["box", "shadow", "outline"] as const) expect(isLost(INK, behind(20, 20), kind), kind).toBe(false);
  expect(isLost(INK, behind(0, 0, 0.5, 0))).toBe(false); // Nobody knows what will be behind it.
  expect(isLost(INK, behind(20, 20), "none", [])).toBe(false);
  expect(isLost(INK, behind(20, 20), "none", at(500).map((word) => ({ ...word, hasEmoji: true })))).toBe(false);
});

it("finds a single word that is lost, but not a letter or two", () => {
  const word = (from: number, to: number, y = 500) => ({ x: (from + to) / 2, y, width: to - from, height: 80, angle: 0, hasEmoji: false });
  const withLove = [word(250, 490), word(520, 750)], shortest = [word(250, 290), word(310, 390), word(420, 750)];
  const isLost = (color: Color, words: readonly ReturnType<typeof word>[], part: number, most?: number) => isLostWhereItIs(letters(color), words, picture(solid(WHITE)), behind(20, 240, part), most);
  for (const color of [INK, WHITE]) expect(isLost(color, withLove, 0.5)).toBe(true); // One of them each time.
  expect(isLost(INK, withLove, 0.3)).toBe(false); // Its first letter only.
  expect(isLost(INK, withLove, 0.35)).toBe(false);
  expect(isLost(INK, withLove, 0.35, 0.25)).toBe(true);
  expect(isLost(INK, shortest, 0.4)).toBe(false); // Two short ones that the rest explains.
  expect(isLost(WHITE, shortest, 0.4)).toBe(true);
});

it("looks in the right place in a frame around the collage", () => {
  // The canvas begins in the middle of the whole picture.
  const collage = { ...picture(solid(WHITE)).collage, within: { x: 1000, y: 0, canvas: { width: 2000, height: 1000 } } } as unknown as Collage;
  expect(isLostWhereItIs(letters(INK), at(500), { collage, stickers: [] }, behind(20, 240))).toBe(false);
  expect(isLostWhereItIs(letters(INK), at(500), { collage, stickers: [] }, behind(240, 20))).toBe(true);
});

it("says which texts are lost on the photos", () => {
  expect(textNote([], [], ["With love"])).toBe("“With love” is hard to read where it is.");
  expect(textNote([], ["Mia"], ["With love", "Us"])).toBe("“Mia” is hard to read on this background. 2 texts are hard to read where they are.");
});
