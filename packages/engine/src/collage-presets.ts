import type { Background, Color, PatternBackground } from "./background.ts";
import { gradientPresets, meshPresets } from "./background-presets.ts";
import type { BackgroundGroup } from "./background-presets.ts";
import type { Layout } from "./collage.ts";
import { photoGradient, photoMesh } from "./photo-colors.ts";
import type { PhotoColor } from "./photo-colors.ts";

/** Everything a preset decides. Lengths, also a pattern's spacing, are in thousandths of the canvas width. */
export interface CollageLook {
  readonly layout: Layout;
  readonly gap: number;
  readonly margin: number;
  readonly corners: number;
  readonly background: Background;
}

/** Backgrounds that Shuffle treats alike. */
export type Backdrop = BackgroundGroup | "Pattern" | "From photos";

/** `gap` and `corners` are for up to 24 photos. `lookOf` makes the gap smaller along with the photos. */
export interface CollagePreset extends Omit<CollageLook, "background"> {
  readonly id: string;
  readonly name: string;
  /** Some are made from the photos. */
  readonly background: Background | PhotoBackdrop;
  /** The backgrounds that Shuffle may put behind this arrangement. None when hardly any background shows. */
  readonly suits: readonly Backdrop[];
}

/** Mixed from the photos' main colors, or the first photo itself, blurred. */
export type PhotoBackdrop = "photo-mesh" | "photo-blur";

/** The photos a look is made for. */
export interface PhotosToSuit {
  /** In collage order. */
  readonly ids: readonly string[];
  readonly colors: readonly PhotoColor[];
}

const rows: Layout = { kind: "justified", rows: "auto" };
const columns: Layout = { kind: "masonry", columns: "auto" };
const grid: Layout = { kind: "grid", columns: "auto" };
const mosaic = (seed: number): Layout => ({ kind: "mosaic", seed });

/** Backgrounds only the presets use, next to the ones in background-presets.ts. */
export const presetPatterns = {
  picnic: pattern("checks", 48, 1, 0, "#d9604c", "#fbf1e4"),
  deckchair: pattern("lines", 62, 0.5, 90, "#3f7f93", "#f3efe4"),
  dots: pattern("dots", 30, 0.3, 45, "#d8b99a", "#f6ede1"),
  harlequin: pattern("checks", 56, 1, 45, "#e7b04a", "#2f5a60"),
  shell: pattern("lines", 36, 0.5, 90, "#f0cfc2", "#fbeee8"),
};

/**
 * In the order they are shown: the first few already differ in every way. No grids, because their equal cells cut heads off
 * when upright and wide photos mix.
 */
export const collagePresets: readonly CollagePreset[] = [
  preset("gallery", "Gallery", rows, 14, 56, 0, solid("#ffffff"), ["Neutral", "Dark", "From photos"]),
  preset("daydream", "Daydream", mosaic(11), 16, 76, 22, "photo-blur", ["Soft", "Vivid", "From photos"]),
  preset("edge-to-edge", "Edge to edge", mosaic(3), 0, 0, 0, solid("#000000"), []),
  preset("blush", "Blush", columns, 16, 44, 26, builtIn("blush"), ["Soft", "From photos"]),
  preset("darkroom", "Darkroom", rows, 5, 22, 0, solid("#1b1b1c", 0.2), ["Dark"]),
  preset("picnic", "Picnic", mosaic(2), 0, 84, 0, presetPatterns.picnic, ["Pattern"]),
  preset("color-mix", "Color mix", mosaic(9), 6, 100, 12, "photo-mesh", ["Soft", "Warm", "Cool", "Vivid", "From photos"]),
  preset("sunshine", "Sunshine", mosaic(5), 26, 40, 0, solid("#ffd447"), ["Vivid", "Warm"]),
  preset("pebbles", "Pebbles", rows, 18, 48, 80, builtIn("sea-glass"), ["Soft", "Cool"]),
  preset("aurora", "Aurora", mosaic(7), 12, 52, 16, builtIn("aurora"), ["Dark", "Cool"]),
  preset("matted", "Matted", rows, 6, 130, 0, builtIn("linen", 0.25), ["Neutral", "Soft"]),
  preset("deckchair", "Deckchair", rows, 0, 112, 0, presetPatterns.deckchair, ["Pattern", "Vivid", "Warm"]),
  preset("backdrop", "Backdrop", mosaic(6), 0, 120, 0, "photo-blur", ["From photos", "Dark"]),
  preset("carnival", "Carnival", mosaic(4), 10, 30, 44, builtIn("carnival"), ["Vivid", "Warm"]),
  preset("exhibition", "Exhibition", columns, 24, 80, 0, solid("#6b2433", 0.2), ["Neutral", "Dark"]),
  preset("paper-dots", "Paper dots", mosaic(8), 28, 64, 24, presetPatterns.dots, ["Soft"]),
];

function preset(id: string, name: string, layout: Layout, gap: number, margin: number, corners: number, background: CollagePreset["background"], suits: readonly Backdrop[]): CollagePreset {
  return { id, name, layout, gap, margin, corners, background, suits };
}

function builtIn(id: string, grain = 0): Background {
  const { background } = [...gradientPresets, ...meshPresets].find((candidate) => candidate.id === id)!;
  return grain === 0 ? background : ({ ...background, grain } as Background);
}

function solid(hex: string, grain = 0): Background {
  return { kind: "solid", color: colorFromHex(hex), grain };
}

function pattern(shape: PatternBackground["shape"], spacing: number, size: number, angle: number, shapeHex: string, hex: string): Background {
  return { kind: "pattern", shape, spacing, size, angle, shapeColor: colorFromHex(shapeHex), color: colorFromHex(hex), grain: 0 };
}

/** Blurred so far that its shapes don't compete with the photos in front. */
export function blurredPhoto(photoId: string): Background {
  return { kind: "photo", photoId, blur: 0.6, color: colorFromHex("#6b6b6b"), grain: 0 };
}

function colorFromHex(hex: string): Color {
  const channel = (start: number) => parseInt(hex.slice(start, start + 2), 16) / 255;
  return [channel(1), channel(3), channel(5), 1];
}

/**
 * Photos get smaller as there are more of them, so from 24 on, gaps shrink along with their sides. Corners don't here:
 * they shrink when they are drawn, however they were chosen.
 */
export function lookOf(preset: Omit<CollagePreset, "id" | "name">, photos: PhotosToSuit): CollageLook {
  const { layout, margin, corners } = preset;
  const smaller = Math.min(1, Math.sqrt(24 / Math.max(1, photos.ids.length)));
  const gap = preset.gap === 0 ? 0 : Math.max(1, Math.round(preset.gap * smaller));
  return { layout, margin, gap, corners, background: backgroundOf(preset.background, photos) };
}

function backgroundOf(background: CollagePreset["background"], { ids, colors }: PhotosToSuit): Background {
  switch (background) {
    case "photo-mesh": return photoMesh(colors);
    case "photo-blur": return ids[0] === undefined ? photoGradient(colors) : blurredPhoto(ids[0]);
    default: return background;
  }
}
