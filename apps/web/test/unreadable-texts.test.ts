import type { Background, Collage, CollageText, Color } from "@quilto/engine";
import { expect, it } from "vitest";
import { INK, WHITE } from "../src/background-choices.ts";
import { textNote } from "../src/print-note.ts";
import { isLostOnBackground, lookWhereItLands } from "../src/unreadable-texts.ts";

const red: Color = [0.42, 0.14, 0.2, 1];
const solid = (color: Color): Background => ({ kind: "solid", color, grain: 0 });
/** One photo in the middle of a canvas of 1000 by 1000. */
const picture = (background: Background, angle = 0) => ({ collage: { background } as Collage, placements: Float32Array.of(200, 200, 600, 600), angles: Float32Array.of(angle) });
const letters = (color: Color, kind: CollageText["backing"]["kind"] = "none") => ({ color, backing: kind === "none" ? { kind } : { kind, color: WHITE } }) as CollageText;
const at = (y: number, x = 500, angle = 0) => ({ x, y, width: 500, height: 80, angle });

it("finds dark letters on a dark background, and none that can be read", () => {
  expect(isLostOnBackground(letters(INK), at(100), picture(solid(red)))).toBe(true);
  expect(isLostOnBackground(letters(WHITE), at(100), picture(solid(red)))).toBe(false);
  expect(isLostOnBackground(letters(WHITE), at(100), picture(solid(WHITE)))).toBe(true);
  for (const kind of ["box", "shadow", "outline"] as const) expect(isLostOnBackground(letters(INK, kind), at(100), picture(solid(red)))).toBe(false);
});

it("only looks at what is beside the photos", () => {
  expect(isLostOnBackground(letters(INK), at(500), picture(solid(red)))).toBe(false);
  expect(isLostOnBackground(letters(INK), at(500, 200), picture(solid(red)))).toBe(true); // Half of it.
  expect(isLostOnBackground(letters(INK), at(500, 100, 90), picture(solid(red)))).toBe(true);
  expect(isLostOnBackground(letters(INK), at(150), picture(solid(red)))).toBe(true);
  expect(isLostOnBackground(letters(INK), at(150), picture(solid(red), 45))).toBe(true); // The turned photo's corner covers some of it.
  expect(isLostOnBackground(letters(INK), { ...at(150), width: 100 }, picture(solid(red), 45))).toBe(false);
});

it("says nothing when the background can be clear there", () => {
  const gradient = (...colors: Color[]): Background => ({ kind: "linear-gradient", angle: 0, grain: 0, stops: colors.map((color, i) => ({ color, at: i })) }) as unknown as Background;
  expect(isLostOnBackground(letters(INK), at(100), picture(gradient(red, WHITE)))).toBe(false);
  expect(isLostOnBackground(letters(INK), at(100), picture(gradient(red, INK)))).toBe(true);
  expect(isLostOnBackground(letters(WHITE), at(100), picture({ kind: "transparent" } as Background))).toBe(false);
});

it("makes a new text readable where it lands", () => {
  const none = { kind: "none" } as const;
  const shadow = { kind: "shadow", color: INK } as const;
  expect(lookWhereItLands({ color: INK, backing: none }, false, solid(WHITE))).toEqual({ color: INK, backing: { kind: "box", color: WHITE } });
  expect(lookWhereItLands({ color: WHITE, backing: none }, false, solid(red))).toEqual({ color: WHITE, backing: { kind: "box", color: INK } });
  expect(lookWhereItLands({ color: WHITE, backing: shadow }, false, solid(red))).toEqual({ color: WHITE, backing: shadow });
  expect(lookWhereItLands({ color: red, backing: shadow }, true, solid(WHITE))).toEqual({ color: red, backing: none });
  expect(lookWhereItLands({ color: INK, backing: none }, true, solid(red))).toEqual({ color: WHITE, backing: none });
  // A picture behind everything is like a photo.
  expect(lookWhereItLands({ color: INK, backing: none }, true, { kind: "transparent" })).toEqual({ color: INK, backing: { kind: "box", color: WHITE } });
});

it("names what is wrong with a text once each", () => {
  expect(textNote([], [])).toBe("");
  expect(textNote(["Mia"], [])).toBe("“Mia” is cut off at the edge.");
  expect(textNote([], ["Mira &\nJonas"])).toBe("“Mira & Jonas” is hard to read on this background.");
  expect(textNote(["Mia", "Lena"], ["Mia", "Lena"])).toBe("2 texts are cut off at the edge. 2 texts are hard to read on this background.");
});
