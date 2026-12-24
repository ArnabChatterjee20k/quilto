import type { Background, Color, PatternBackground } from "./background.ts";
import { gradientPresets, meshPresets } from "./background-presets.ts";
import type { BackgroundGroup } from "./background-presets.ts";
import type { Layout } from "./collage.ts";
import { photoGradient, photoMesh } from "./photo-colors.ts";
import type { PhotoColor } from "./photo-colors.ts";
import type { PhotoStyle } from "./photo-style.ts";

/** Everything a preset decides. Lengths, also a pattern's spacing and those of shadows and frames, are in thousandths of the canvas width. */
export interface CollageLook {
  readonly layout: Layout;
  readonly gap: number;
  readonly margin: number;
  readonly corners: number;
  /** The arrangement whose own gap and margin these are, by id. Null when the person chose them. `arrangementOf` finds it. */
  readonly spacesFrom: string | null;
  /** The same for the corners. */
  readonly cornersFrom: string | null;
  readonly photoStyle: PhotoStyle;
  readonly background: Background;
}

/** Backgrounds that Shuffle treats alike. */
export type Backdrop = BackgroundGroup | "Pattern" | "Wood" | "From photos";

/** `gap`, `margin` and `corners` are for up to 24 photos. `spacesOf` has them for more. */
export interface CollagePreset extends Omit<CollageLook, "background" | "spacesFrom" | "cornersFrom"> {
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
  /** How many there will be, when some are still being read. */
  readonly count?: number;
  readonly colors: readonly PhotoColor[];
}

const rows: Layout = { kind: "justified", rows: "auto" };
const columns: Layout = { kind: "masonry", columns: "auto" };
const grid: Layout = { kind: "grid", columns: "auto" };
const scatter: Layout = { kind: "scatter" };
const oneLarge = (at: "corner" | "center"): Layout => ({ kind: "feature", at });
const mosaic = (seed: number): Layout => ({ kind: "mosaic", seed });

/** Backgrounds only the presets use, next to the ones in background-presets.ts. */
export const presetPatterns = {
  picnic: pattern("checks", 48, 1, 0, "#edb9ad", "#fbf3e9"),
  deckchair: pattern("lines", 62, 0.5, 90, "#b5d0d3", "#f5f1e7"),
  dots: pattern("dots", 30, 0.3, 45, "#d8b99a", "#f6ede1"),
  harlequin: pattern("checks", 56, 1, 45, "#e7b04a", "#2f5a60"),
  shell: pattern("lines", 36, 0.5, 90, "#f0cfc2", "#fbeee8"),
};

/** The top of a table. Quieter than the patterns, so it also goes with gaps and turned photos. */
export const planks = pattern("lines", 95, 0.03, 90, "#5b3d29", "#8d6547", 0.45);

/**
 * In the order they are shown: the first few already differ in every way.
 */
export const collagePresets: readonly CollagePreset[] = [
  preset("gallery", "Gallery", rows, 14, 56, 0, solid("#ffffff"), ["Neutral", "Dark", "From photos"]),
  preset("snapshots", "Snapshots", scatter, 14, 40, 0, planks, ["Wood", "Neutral", "Dark"], {
    shadow: { strength: 0.45, softness: 24, distance: 6 }, frame: { kind: "paper", width: 14 },
  }),
  preset("classic", "Classic", grid, 8, 0, 0, solid("#ffffff"), ["Neutral", "Dark"]),
  preset("daydream", "Daydream", mosaic(11), 16, 76, 22, "photo-blur", ["Soft", "Vivid", "From photos"], {
    shadow: { strength: 0.4, softness: 40, distance: 8 },
  }),
  preset("spotlight", "Spotlight", oneLarge("corner"), 14, 44, 0, solid("#22252b", 0.2), ["Dark", "From photos"], {
    frame: { kind: "border", width: 3, color: colorFromHex("#ffffff") },
  }),
  preset("blush", "Blush", columns, 16, 44, 26, builtIn("blush"), ["Soft", "From photos"]),
  preset("edge-to-edge", "Edge to edge", mosaic(3), 0, 0, 0, solid("#000000"), []),
  preset("prints", "Prints", rows, 28, 70, 0, solid("#e9e4da", 0.25), ["Neutral", "Soft", "Wood"], {
    shadow: { strength: 0.35, softness: 36, distance: 9 }, frame: { kind: "print", width: 12 },
  }),
  preset("centerpiece", "Centerpiece", oneLarge("center"), 14, 50, 18, "photo-mesh", ["Soft", "Vivid", "From photos"], {
    shadow: { strength: 0.4, softness: 40, distance: 10 },
  }),
  preset("sunshine", "Sunshine", mosaic(5), 26, 40, 0, solid("#ffd447"), ["Vivid", "Warm"]),
  preset("aurora", "Aurora", mosaic(7), 12, 52, 16, builtIn("aurora"), ["Dark", "Cool"]),
  preset("photo-pile", "Photo pile", scatter, 14, 0, 0, solid("#2b2724", 0.2), [], {
    shadow: { strength: 0.6, softness: 30, distance: 6 }, frame: { kind: "print", width: 8 },
  }),
  preset("beehive", "Beehive", { kind: "honeycomb" }, 12, 40, 0, solid("#f3dfae", 0.2), ["Neutral", "Dark", "Soft", "From photos"]),
  preset("pebbles", "Pebbles", mosaic(9), 18, 48, 80, builtIn("sea-glass"), ["Soft", "Cool"], {
    shadow: { strength: 0.3, softness: 24, distance: 8 },
  }),
  preset("exhibition", "Exhibition", columns, 34, 76, 0, solid("#6b2433", 0.2), ["Neutral", "Dark"], {
    shadow: { strength: 0.5, softness: 28, distance: 9 }, frame: { kind: "border", width: 6, color: colorFromHex("#d6b271") },
  }),
  preset("backdrop", "Backdrop", mosaic(6), 10, 88, 0, "photo-blur", ["From photos", "Dark"], {
    shadow: { strength: 0.45, softness: 40, distance: 8 }, frame: { kind: "border", width: 3, color: colorFromHex("#ffffff") },
  }),
  preset("darkroom", "Darkroom", columns, 5, 22, 0, solid("#1b1b1c", 0.2), ["Dark"]),
  preset("picnic", "Picnic", mosaic(2), 0, 84, 0, presetPatterns.picnic, ["Pattern"]),
  preset("deckchair", "Deckchair", oneLarge("corner"), 0, 108, 0, presetPatterns.deckchair, ["Pattern", "Vivid", "Warm"]),
];

function preset(id: string, name: string, layout: Layout, gap: number, margin: number, corners: number, background: CollagePreset["background"], suits: readonly Backdrop[], photoStyle: PhotoStyle = {}): CollagePreset {
  return { id, name, layout, gap, margin, corners, background, suits, photoStyle };
}

function builtIn(id: string, grain = 0): Background {
  const { background } = [...gradientPresets, ...meshPresets].find((candidate) => candidate.id === id)!;
  return grain === 0 ? background : ({ ...background, grain } as Background);
}

function solid(hex: string, grain = 0): Background {
  return { kind: "solid", color: colorFromHex(hex), grain };
}

function pattern(shape: PatternBackground["shape"], spacing: number, size: number, angle: number, shapeHex: string, hex: string, grain = 0): Background {
  return { kind: "pattern", shape, spacing, size, angle, shapeColor: colorFromHex(shapeHex), color: colorFromHex(hex), grain };
}

/** Blurred so far that its shapes don't compete with the photos in front. */
export function blurredPhoto(photoId: string): Background {
  return { kind: "photo", photoId, blur: 0.6, color: colorFromHex("#6b6b6b"), grain: 0 };
}

function colorFromHex(hex: string): Color {
  const channel = (start: number) => parseInt(hex.slice(start, start + 2), 16) / 255;
  return [channel(1), channel(3), channel(5), 1];
}

export function lookOf(preset: Omit<CollagePreset, "name">, photos: PhotosToSuit): CollageLook {
  const { id, layout, photoStyle, background } = preset;
  return { layout, ...spacesOf(preset, photos.count ?? photos.ids.length), spacesFrom: id, cornersFrom: id, photoStyle, background: backgroundOf(background, photos) };
}

/** With up to this many photos, a preset has its own spaces. */
const FEW = 24;
/** From this many on, it leaves no more of the canvas empty than `MOST_EMPTY`. */
const MANY = 40;
const MOST_EMPTY = 0.24;

/**
 * Wide spaces give a few large photos calm, but around many small ones they look unfinished. Gaps also shrink along with
 * the photos' sides. Corners don't here: that happens when they are drawn, however they were chosen.
 */
export function spacesOf(preset: Pick<CollagePreset, "layout" | "gap" | "margin" | "corners">, photoCount: number): Pick<CollageLook, "gap" | "margin" | "corners"> {
  if (photoCount <= FEW) return { gap: preset.gap, margin: preset.margin, corners: preset.corners };
  let tightest = 1;
  if (emptyShare(preset, 1) > MOST_EMPTY) {
    let [fits, step] = [0, 0.5];
    for (; step > 0.001; step /= 2) if (emptyShare(preset, fits + step) <= MOST_EMPTY) fits += step;
    tightest = fits;
  }
  const tighter = tightest ** Math.min(1, Math.log(photoCount / FEW) / Math.log(MANY / FEW));
  return {
    gap: preset.gap === 0 ? 0 : Math.max(1, Math.round(preset.gap * tighter * Math.sqrt(FEW / photoCount))),
    margin: Math.round(preset.margin * tighter),
    corners: Math.round(preset.corners * tighter),
  };
}

/** About how much of a 3:2 canvas shows no photo when all spaces are `times` as wide. The same for every number of photos from 24 on. */
function emptyShare({ layout, gap, margin, corners }: Pick<CollagePreset, "layout" | "gap" | "margin" | "corners">, times: number): number {
  const inside = (1000 - margin * times * 2) * (1000 / 1.5 - margin * times * 2);
  const cell = Math.sqrt(inside / FEW);
  // Photos in Scatter overlap, so there is no space between them.
  const photo = cell - (layout.kind === "scatter" ? 0 : gap * times);
  const cutOff = (4 - Math.PI) * Math.min(corners * times, photo / 2) ** 2;
  // Hexagons and circles leave hollows along the edge.
  const hollows = layout.kind === "honeycomb" || layout.kind === "circles" ? 0.08 : 0;
  return 1 - (FEW * (photo ** 2 - cutOff)) / (1_000_000 / 1.5) + hollows;
}

function backgroundOf(background: CollagePreset["background"], { ids, colors }: PhotosToSuit): Background {
  switch (background) {
    case "photo-mesh": return photoMesh(colors);
    case "photo-blur": return ids[0] === undefined ? photoGradient(colors) : blurredPhoto(ids[0]);
    default: return background;
  }
}
