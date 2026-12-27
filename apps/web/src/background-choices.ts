import { backgroundLimits, glowPresets, gradientPresets, meshPresets, photoGradient, photoMesh, suggestedPresetIds, surfaceColors } from "@quilto/engine";
import type { Background, BackgroundGroup, CanvasSize, Color, GlowForm, PatternBackground, PatternShape, PhotoColor, SurfaceName, Thumbnail } from "@quilto/engine";
import { colorName } from "./color-name.ts";

/** The kinds of background to choose from, as the panel groups them. */
export type BackgroundTab = "color" | "gradient" | "glow" | "photo-colors" | "pattern" | "surface" | "photo" | "image" | "none";

export interface BackgroundChoice {
  readonly name: string;
  readonly background: Background;
}

const presets = [...gradientPresets, ...meshPresets];

export const suggestedChoices: readonly BackgroundChoice[] = suggestedPresetIds.map((id) => presets.find((preset) => preset.id === id)!);

/** The gradients and meshes, group by group. */
export const gradientChoices: readonly (readonly [BackgroundGroup, readonly BackgroundChoice[]])[] =
  [...new Set(presets.map(({ group }) => group))].map((name) => [name, presets.filter(({ group }) => group === name)]);

export const glowChoices: readonly BackgroundChoice[] = glowPresets;
const glowOf = (form: GlowForm) => glowPresets.find(({ background }) => background.form === form)!;

/** The patterns, group by group. Like the other lengths the person chooses, `spacing` is in thousandths of the canvas width. */
export const patternGroups: readonly (readonly [string, readonly BackgroundChoice[]])[] = [
  ["Dots and shapes", [
    pattern("Oat dots", "dots", 30, 0.3, 45, "#d8b99a", "#f6ede1"),
    pattern("Mint dots", "dots", 44, 0.5, 0, "#bfe0d0", "#eef8f2"),
    pattern("Star dots", "dots", 36, 0.16, 30, "#e9d9a6", "#1c2540"),
    pattern("Lemon dots", "dots", 52, 0.3, 45, "#fbe3a8", "#cfe5dd"),
    pattern("Berry dots", "dots", 52, 0.62, 45, "#c9415f", "#f4b8b4"),
    pattern("Party dots", "dots", 64, 0.36, 30, "#ffd65c", "#f0587c"),
    pattern("Cloud dots", "dots", 40, 0.14, 45, "#ffffff", "#bcd8ec"),
    pattern("Snow", "dots", 46, 0.1, 27, "#dfe9d8", "#17483a"),
    pattern("Midnight dots", "dots", 44, 0.12, 18, "#f0cf7a", "#1a2148"),
    pattern("Festive dots", "dots", 74, 0.17, 24, "#ffd166", "#24635f"),
    pattern("Little hearts", "hearts", 46, 0.42, 0, "#e58a97", "#fdeeee"),
    pattern("Red hearts", "hearts", 64, 0.6, 0, "#f6d5cf", "#c23f4c"),
    pattern("Little stars", "stars", 48, 0.42, 0, "#e7b95a", "#fbf6ea"),
    pattern("Night stars", "stars", 56, 0.34, 15, "#f3e2a4", "#22305a"),
    pattern("Confetti", "confetti", 32, 0.5, 0, "#e4607a", "#fff8ee"),
    pattern("Midnight confetti", "confetti", 40, 0.35, 0, "#f3c969", "#131a45"),
    pattern("Gold confetti", "confetti", 26, 0.42, 0, "#e9c56c", "#26233a"),
    pattern("Lavender hearts", "hearts", 58, 0.34, 0, "#ffffff", "#d3bdf5"),
    pattern("Festive lights", "lights", 56, 0.5, 0, "#ffc45c", "#35125a"),
    pattern("Paw prints", "paws", 76, 0.5, 0, "#dba872", "#f9ead3"),
    pattern("Comic dots", "dots", 26, 0.5, 45, "#f59a23", "#ffd93d"),
    pattern("Golden lattice", "lattice", 92, 0.03, 0, "#d9b45f", "#0b3b36"),
    pattern("Red blossoms", "blossoms", 62, 0.5, 0, "#e2983f", "#b51d26"),
    pattern("Postmarks", "postmarks", 190, 0.86, 0, "#6b4f8f", "#dfe8dc"),
    pattern("Mirror ball", "mirrors", 30, 0.92, 0, "#f7b6ff", "#3a0f5c"),
  ]],
  ["Stripes and waves", [
    pattern("Shell stripes", "lines", 36, 0.5, 90, "#f0cfc2", "#fbeee8"),
    pattern("Deckchair", "lines", 60, 0.5, 90, "#b5d0d3", "#f5f1e7"),
    pattern("Candy stripes", "lines", 70, 0.5, 45, "#e9707b", "#fff4e6"),
    pattern("Red curtain", "lines", 44, 0.5, 90, "#a63831", "#bd483f"),
    pattern("Awning stripes", "lines", 110, 0.5, 90, "#f3b9b4", "#fdf3e7"),
    pattern("Team stripes", "lines", 150, 0.5, 90, "#1c5fd0", "#134aa8"),
    pattern("Navy ribbon", "lines", 130, 0.5, 45, "#1d2f5c", "#16244a"),
    pattern("Airmail", "lines", 58, 0.4, 135, "#c8493f", "#33598c"),
    pattern("Pencil lines", "lines", 24, 0.06, 0, "#a9bccb", "#fbfaf6"),
    pattern("Ruled paper", "lines", 30, 0.06, 0, "#a9c3da", "#fbfaf3"),
    pattern("Dusk slant", "lines", 40, 0.4, 135, "#4a3d6b", "#352b50"),
    pattern("Wood", "lines", 95, 0.03, 90, "#5b3d29", "#8d6547"),
    pattern("Waves", "waves", 60, 0.42, 0, "#8fc3cf", "#e6f3f3"),
    pattern("Soft waves", "waves", 84, 0.4, 0, "#c9e0e4", "#dcecee"),
    pattern("Deep water", "waves", 44, 0.12, 0, "#6fa3c2", "#1f3d58"),
    pattern("Zigzag", "zigzag", 56, 0.5, 0, "#f2c56b", "#fdf5e2"),
    pattern("Rosy zigzag", "zigzag", 36, 0.3, 90, "#d98f8f", "#f8e4df"),
    pattern("Fish scales", "scales", 64, 0.16, 0, "#e9f3ec", "#5f9f93"),
    pattern("Sandy scales", "scales", 48, 0.2, 0, "#e3cfae", "#faf4e8"),
  ]],
  ["Checks", [
    pattern("Pistachio checks", "checks", 40, 1, 0, "#cfdcb9", "#edf2e2"),
    pattern("Picnic", "checks", 48, 1, 0, "#edb9ad", "#fbf3e9"),
    pattern("Harlequin", "checks", 56, 1, 45, "#e7b04a", "#2f5a60"),
    pattern("Slate tiles", "checks", 44, 0.86, 45, "#4b5560", "#39424c"),
    pattern("Checkerboard", "checks", 62, 1, 0, "#17171a", "#f7f2e8"),
    pattern("Gingham", "gingham", 40, 0.5, 0, "#d8514f", "#fdf8f1"),
    pattern("Blue gingham", "gingham", 30, 0.5, 45, "#6d93bd", "#f6f9fb"),
    pattern("Graph paper", "grid", 24, 0.05, 0, "#b4cadd", "#fbfcfa"),
    pattern("Map", "grid", 60, 0.05, 0, "#a9c7c4", "#e3efe9"),
    pattern("Window panes", "grid", 90, 0.08, 0, "#ffffff", "#b9cfc4"),
  ]],
  ["Paper and fabric", [
    pattern("Natural linen", "linen", 22, 0.75, 0, "#c3ab87", "#efe6d6"),
    pattern("Blue linen", "linen", 18, 0.75, 0, "#46607f", "#8099b3"),
    pattern("Sage linen", "linen", 30, 0.8, 0, "#8f9c8c", "#c5cdbf"),
    pattern("Watercolor paper", "paper", 60, 0.55, 0, "#d9d1c0", "#fcfaf4"),
    pattern("Honey paper", "paper", 60, 0.55, 0, "#c08f5a", "#e2bf90"),
    pattern("Kraft paper", "paper", 50, 0.7, 0, "#a37d54", "#cda97c"),
    pattern("Cork", "paper", 13, 1, 0, "#8a5a30", "#cf9f68"),
  ]],
];
export const patternChoices: readonly BackgroundChoice[] = patternGroups.flatMap(([, choices]) => choices);

/** At size 100 %, the canvas is this many centimeters of the real thing wide. */
const SURFACE_WIDTH = 20;
/** Of 100 %, in thousandths of the canvas width. */
export const USUAL_CENTIMETER = 1000 / SURFACE_WIDTH;

/** The surfaces, group by group. `centimeter` is in thousandths of the canvas width. */
export const surfaceGroups: readonly (readonly [string, readonly BackgroundChoice[]])[] = [
  ["Wood and stone", [
    surface("Light oak", "oak"),
    surface("Dark walnut", "walnut"),
    surface("Whitewashed boards", "whitewashed"),
    surface("Herringbone floor", "herringbone"),
    surface("White marble", "marble"),
    surface("Black marble", "black-marble"),
    surface("Concrete", "concrete"),
    surface("Terrazzo", "terrazzo"),
  ]],
  ["Fabric", [
    surface("Blue denim", "denim"),
    surface("Canvas", "canvas"),
    surface("Red velvet", "velvet"),
    surface("Satin", "satin"),
    surface("Knitted wool", "knit"),
    surface("Bed linen", "linen"),
    surface("Felt", "felt"),
    surface("Tartan", "tartan"),
  ]],
  ["Paper and outdoors", [
    surface("Notebook page", "notebook"),
    surface("Crumpled paper", "kraft"),
    surface("Cutting mat", "mat"),
    surface("Sand", "sand"),
    surface("Grass", "grass"),
  ]],
];
export const surfaceChoices: readonly BackgroundChoice[] = surfaceGroups.flatMap(([, choices]) => choices);
const choiceOfSurface = (name: SurfaceName): BackgroundChoice => surfaceChoices.find(({ background }) => "surface" in background && background.surface === name)!;

/** Lets an unblurred photo behind sharp ones never be the first thing a person sees. */
export const startingBlur = 0.35;

/** Backgrounds made from the photos' main colors: none for photos without anything visible. */
export function photoColorChoices(colors: readonly PhotoColor[]): BackgroundChoice[] {
  if (colors.length === 0) return [];
  return [
    { name: "Gradient from your photos", background: photoGradient(colors) },
    { name: "Color mix from your photos", background: photoMesh(colors) },
    ...colors.map(({ color }, i) => ({ name: `Color ${i + 1} from your photos`, background: solid(hexOf(color)) })),
  ];
}

/** Where the panel shows a background. A gradient that isn't built in was made from photos. */
export function tabOf(background: Background): BackgroundTab {
  switch (background.kind) {
    case "solid": return "color";
    case "transparent": return "none";
    case "linear-gradient":
    case "radial-gradient":
    case "mesh": return presets.some((preset) => isSameChoice(preset.background, background)) ? "gradient" : "photo-colors";
    default: return background.kind;
  }
}

/** Whether two backgrounds differ only in what the sliders set. */
export function isSameChoice(one: Background, other: Background): boolean {
  return one === other || chosenPart(one) === chosenPart(other);
}

function chosenPart(background: Background): string {
  switch (background.kind) {
    case "linear-gradient": return JSON.stringify(["linear", background.stops]);
    case "radial-gradient": return JSON.stringify(["radial", background.x, background.y, background.stops]);
    case "mesh": return JSON.stringify(["mesh", background.points]);
    case "glow": return JSON.stringify([background.form, background.color, background.first, background.second]);
    case "pattern": return JSON.stringify([background.shape, background.shapeColor, background.color]);
    case "surface": return JSON.stringify([background.surface, background.color.map((channel) => Math.round(channel * 255))]);
    case "image": return `image ${background.imageId}`;
    case "photo": return `photo ${background.photoId}`;
    case "solid": return `solid ${hexOf(background.color)}`;
    case "transparent": return "transparent";
  }
}

/** The chosen background with the grain that is in use. A picture in place of one of the same kind also keeps its blur, fit and color. */
export function withAdjustmentsOf(current: Background, chosen: Background): Background {
  if (chosen.kind === "transparent") return chosen;
  const grain = current.kind === "transparent" ? 0 : current.grain;
  if (current.kind === "image" && chosen.kind === "image") return { ...current, imageId: chosen.imageId };
  if (current.kind === "photo" && chosen.kind === "photo") return { ...current, photoId: chosen.photoId };
  return { ...chosen, grain };
}

/** The background as it is before anybody moves a slider. A pattern or glow in colors of the person's own is compared with the first of its shape. */
export function unadjusted(background: Background): Background {
  switch (background.kind) {
    case "transparent": return background;
    case "photo": return { ...background, blur: startingBlur, grain: 0 };
    case "image": return { ...background, blur: 0, grain: 0 };
    case "glow": return glowOf(background.form).background;
    case "pattern": return (patternChoices.find((choice) => isSameChoice(choice.background, background)) ?? patternChoices.find(({ background: other }) => "shape" in other && other.shape === background.shape)!).background;
    case "surface": return choiceOfSurface(background.surface).background;
    default: return { ...(presets.find((preset) => isSameChoice(preset.background, background))?.background ?? background), grain: 0 } as Background;
  }
}

/** The value next to the closed section's title. */
export function nameOf(background: Background, nameOfColor: (hex: string) => string | undefined): string {
  switch (background.kind) {
    case "solid": return nameOfColor(hexOf(background.color)) ?? colorName(background.color);
    case "transparent": return "Transparent";
    case "image": return "Other image";
    case "photo": return background.blur > 0 ? "Your photo, blurred" : "Your photo";
    case "glow": return glowOf(background.form).name;
    case "pattern":
      return patternChoices.find((choice) => isSameChoice(choice.background, background))?.name
        ?? shapeNames[background.shape];
    case "surface": return choiceOfSurface(background.surface).name;
    default: return presets.find((preset) => isSameChoice(preset.background, background))?.name ?? "Photo colors";
  }
}

const shapeNames: Readonly<Record<PatternShape, string>> = {
  dots: "Dots", lines: "Lines", checks: "Checks", grid: "Grid", waves: "Waves", zigzag: "Zigzag", gingham: "Gingham", hearts: "Hearts", stars: "Stars", scales: "Scales", confetti: "Confetti", linen: "Linen", paper: "Paper", lights: "Lights", paws: "Paws", lattice: "Stars and crosses", blossoms: "Blossoms", postmarks: "Postmarks", mirrors: "Mirrors",
};

/** The background with its lengths in canvas pixels, for the engine and the renderer. Its lists stay the same ones. */
export function inCanvasPixels(background: Background, canvas: CanvasSize): Background {
  if (background.kind === "surface") return { ...background, centimeter: Math.max(backgroundLimits.minCentimeter, (background.centimeter * canvas.width) / 1000) };
  if (background.kind !== "pattern") return background;
  return { ...background, spacing: Math.max(backgroundLimits.minSpacing, (background.spacing * canvas.width) / 1000) };
}

/** Whether so much of the background is nearly as dark as the page that the collage's edge is hard to see. `pixels` are those of its picture. */
export function blendsWithPage(background: Background, pixels: Thumbnail["pixels"] | undefined, page: Color): boolean {
  if (background.kind === "transparent") return false; // The checkerboard is light.
  const isClose = (color: Color) => contrast(color, page) < CLEAR_CONTRAST;
  if (pixels && "blur" in background) {
    if (background.kind === "image" && background.fit === "contain" && isClose(background.color)) return true;
    let closeCount = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      const [red, green, blue, alpha] = pixels.subarray(i, i + 4) as unknown as Color;
      if (isClose(alpha < 128 ? background.color : [red / 255, green / 255, blue / 255, 1])) closeCount++;
    }
    return closeCount >= pixels.length / 4 / 10;
  }
  const colors: readonly Color[] = "stops" in background ? background.stops.map(({ color }) => color)
    : "points" in background ? background.points.map(({ color }) => color)
      : colorsOf(background);
  return colors.some(isClose);
}

/** Below this contrast ratio, two areas next to each other look like one. */
const CLEAR_CONTRAST = 1.4;

/** Large letters can be told from what is behind them. */
export const READABLE_CONTRAST = 2.5;

export function contrast(one: Color, other: Color): number {
  const [darker, lighter] = [luminance(one), luminance(other)].sort((a, b) => a - b) as [number, number];
  return (lighter + 0.05) / (darker + 0.05);
}

function luminance([red, green, blue]: Color): number {
  const linear = (value: number) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue);
}

export const WHITE: Color = [1, 1, 1, 1];
/** As in a new text. */
export const INK: Color = [0.106, 0.106, 0.11, 1];

/** Shapes of a pattern that cover less of it than this take little from letters. */
export const LITTLE_COVERED = 0.15;
const singleShapes: readonly PatternShape[] = ["dots", "hearts", "stars", "confetti"];
export const coveredPart = ({ shape, size }: Extract<Background, { kind: "pattern" }>): number => (singleShapes.includes(shape) ? size ** 2 : size);

/** Its colors, but not that of shapes which cover little of it. */
export function colorsPastSmallShapes(background: Background): readonly Color[] {
  return background.kind === "pattern" && coveredPart(background) < LITTLE_COVERED ? [background.color] : colorsOf(background);
}

/** White or nearly black, whichever is easier to read on the background. Of a picture, only its color is known here. */
export function clearestOn(background: Background): Color {
  return clearestOnColors(colorsOf(background));
}

export function clearestOnColors(behind: readonly Color[]): Color {
  const least = (color: Color) => Math.min(...behind.map((one) => contrast(color, one)));
  return least(WHITE) > least(INK) ? WHITE : INK;
}

export function colorsOf(background: Background): readonly Color[] {
  switch (background.kind) {
    case "solid":
    case "surface":
    case "photo":
    case "image": return [background.color];
    case "linear-gradient":
    case "radial-gradient": return background.stops.map(({ color }) => color);
    case "mesh": return background.points.map(({ color }) => color);
    case "pattern": return [background.color, background.shapeColor];
    case "glow": return [background.color, background.first, background.second];
    case "transparent": return [[1, 1, 1, 1]];
  }
}

export function solid(hex: string, grain = 0): Background {
  return { kind: "solid", color: colorOf(hex), grain };
}

/** From "#rrggbb". */
export function colorOf(hex: string): Color {
  const channel = (start: number) => parseInt(hex.slice(start, start + 2), 16) / 255;
  return [channel(1), channel(3), channel(5), 1];
}

export function hexOf([red, green, blue]: Color): string {
  return `#${[red, green, blue].map((channel) => Math.round(channel * 255).toString(16).padStart(2, "0")).join("")}`;
}

function pattern(name: string, shape: PatternBackground["shape"], spacing: number, size: number, angle: number, shapeHex: string, hex: string): BackgroundChoice {
  return { name, background: { kind: "pattern", shape, spacing, size, angle, shapeColor: colorOf(shapeHex), color: colorOf(hex), grain: 0 } };
}

function surface(name: string, surface: SurfaceName, angle = 0): BackgroundChoice {
  return { name, background: { kind: "surface", surface, centimeter: USUAL_CENTIMETER, angle, color: surfaceColors[surface], grain: 0 } };
}
