import { expect, it } from "vitest";
import { collagePresets, lookOf, placeLayout } from "@quilto/engine";
import type { Collage, Layout, Photo } from "@quilto/engine";
import { collageFrom, startingChoices } from "../src/collage-choices.ts";
import type { CollageChoices } from "../src/collage-choices.ts";
import { looksDifferent } from "../src/visible-change.ts";

const photosOf = (count: number): Photo[] => Array.from({ length: count }, (_, i) => ({ id: String(i), width: i % 2 ? 1500 : 1000, height: 1200 }));
const black = { kind: "solid", color: [0, 0, 0, 1], grain: 0 } as const;
const white = { kind: "solid", color: [1, 1, 1, 1], grain: 0 } as const;
const shadow = { strength: 0.4, softness: 40, distance: 8 };
const rows: Layout = { kind: "justified", rows: "auto" };

function placed(choices: Partial<CollageChoices>, count = 1) {
  const collage: Collage = collageFrom({ ...startingChoices, layout: rows, background: white, corners: 0, photoStyle: {}, ...choices }, count);
  return { collage, tiles: placeLayout(photosOf(count), collage) };
}
/** Both ways around must say the same. */
function differs(one: Partial<CollageChoices>, other: Partial<CollageChoices>, count?: number): boolean {
  const [before, after] = [placed(one, count), placed(other, count)];
  expect(looksDifferent(after, before)).toBe(looksDifferent(before, after));
  return looksDifferent(before, after);
}

it("a shadow only counts where it shows", () => {
  expect(differs({}, { photoStyle: { shadow } })).toBe(true);
  expect(differs({ background: black }, { background: black, photoStyle: { shadow } })).toBe(false);
  const pile = { background: black, layout: { kind: "scatter" } } as const;
  expect(differs(pile, { ...pile, photoStyle: { shadow } }, 12), "on other photos").toBe(true);
  const filled = { margin: 0, gap: 0 };
  expect(differs(filled, { ...filled, photoStyle: { shadow } }, 6), "no background in sight").toBe(false);
});

it("corners count when they get clearly rounder, in shapes that have some", () => {
  expect(differs({ corners: 18 }, { corners: 22 })).toBe(false);
  expect(differs({}, { corners: 80 })).toBe(true);
  expect(differs({}, { corners: 22 }, 12)).toBe(true);
  for (const kind of ["honeycomb", "circles"] as const) expect(differs({ layout: { kind } }, { layout: { kind }, corners: 80 }, 7), kind).toBe(false);
});

it("frames, backgrounds, places and other photos count", () => {
  const gold = { frame: { kind: "border", width: 6, color: [0.84, 0.7, 0.44, 1] } } as const;
  const thin = { frame: { kind: "border", width: 3, color: [1, 1, 1, 1] } } as const;
  expect(differs({}, { photoStyle: gold })).toBe(true);
  expect(differs({ background: black }, { background: black, photoStyle: thin })).toBe(true);
  expect(differs({}, { photoStyle: thin }), "thin and white on white").toBe(false);
  expect(differs({}, { photoStyle: { frame: { kind: "paper", width: 14 } } })).toBe(true);
  expect(differs({}, { background: black })).toBe(true);
  expect(differs({ gap: 5 }, { gap: 30 }, 6)).toBe(true);
  expect(differs({}, { layout: { kind: "scatter" } }, 6)).toBe(true);
  const one = placed({}, 3);
  expect(looksDifferent(one, { ...one, tiles: { ...one.tiles, photoIds: ["1", "0", "2"] } })).toBe(true);
  expect(differs({}, {}, 0)).toBe(false);
});

it("from every preset, some other one changes the frames, corners or shadows, on black too", () => {
  for (const count of [1, 3, 12, 200])
    for (const layout of [rows, { kind: "honeycomb" }, { kind: "circles" }] as const)
      for (const background of [black, white]) {
        const styled = collagePresets.map((preset) => {
          const { corners, photoStyle } = lookOf(preset, { ids: [], colors: [] });
          return placed({ layout, background, corners, photoStyle }, count);
        });
        for (const [i, one] of styled.entries()) expect(styled.some((other) => looksDifferent(one, other)), `${collagePresets[i]!.name}, ${count} photos, ${layout.kind}`).toBe(true);
      }
});

it("a background only counts where it shows", () => {
  const filled = { margin: 0, gap: 0 };
  for (const count of [1, 6]) {
    expect(differs(filled, { ...filled, background: black }, count), `${count} photos`).toBe(false);
    expect(differs({ ...filled, corners: 5 }, { ...filled, corners: 5, background: black }, count), "corners that are hardly round").toBe(false);
    expect(differs({ ...filled, corners: 90 }, { ...filled, corners: 90, background: black }, count), "round corners").toBe(true);
  }
  expect(differs({ margin: 0, gap: 3 }, { margin: 0, gap: 3, background: black }, 6), "thin lines").toBe(true);
  for (const kind of ["honeycomb", "circles"] as const) expect(differs({ ...filled, layout: { kind } }, { ...filled, layout: { kind }, background: black }, 7), kind).toBe(true);
  const [before, after] = [placed(filled), placed({ ...filled, background: black })];
  expect(looksDifferent(before, after, (id) => id === "0"), "behind a see-through photo").toBe(true);
});

it("a background shows beside photos that are on top of each other or partly outside", () => {
  const at = (background: typeof black | typeof white, placements: number[], angles = [0, 0]) => {
    const { collage, tiles } = placed({ background, margin: 0, gap: 0 }, 2);
    const { width, height } = collage.canvas;
    return { collage, tiles: { ...tiles, placements: Float32Array.from(placements, (part, i) => part * (i % 2 ? height : width)), angles: Float32Array.from(angles) } };
  };
  const shows = (placements: number[], angles?: number[]) => looksDifferent(at(white, placements, angles), at(black, placements, angles));
  expect(shows([0, 0, 0.8, 1, 0.1, 0, 0.8, 1]), "one on the other").toBe(true);
  expect(shows([-0.5, 0, 1, 1, 0, 0, 0.5, 1]), "partly outside").toBe(true);
  expect(shows([0, 0, 1, 1, 0, 0, 1, 1], [10, 0])).toBe(false);
  expect(shows([0, 0, 1, 1, 0, 0, 0.1, 0.1], [10, 0]), "turned").toBe(true);
});
