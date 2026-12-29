import { surfaceColors } from "./background.ts";
import type { Background, Color, PatternBackground, SurfaceName } from "./background.ts";
import type { ChosenPattern } from "./pattern-on-top.ts";
import { gradientPresets, meshPresets } from "./background-presets.ts";
import type { BackgroundGroup } from "./background-presets.ts";
import type { Layout, PrintsPutDown } from "./collage.ts";
import { photoGradient, photoMesh } from "./photo-colors.ts";
import type { PhotoColor } from "./photo-colors.ts";
import type { PhotoStyle } from "./photo-style.ts";
import type { StickerDrawingId } from "./sticker-drawing.ts";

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
  /** On that background. */
  readonly patternOnTop?: ChosenPattern | null | undefined;
}

/** Backgrounds that Shuffle treats alike. */
export type Backdrop = BackgroundGroup | "Pattern" | "Wood" | "From photos";

/** To find one among many. In the order they are shown. */
export const presetGroups = ["Occasions", "On a surface", "Calm", "Colorful", "Dark", "Handmade"] as const;
export type PresetGroup = (typeof presetGroups)[number];

/** `gap`, `margin` and `corners` are for up to 24 photos. `spacesOf` has them for more. */
export interface CollagePreset extends Omit<CollageLook, "background" | "spacesFrom" | "cornersFrom"> {
  readonly id: string;
  readonly name: string;
  readonly group: PresetGroup;
  /** Some are made from the photos. */
  readonly background: Background | PhotoBackdrop;
  /** The backgrounds that Shuffle may put behind this arrangement. None when hardly any background shows. */
  readonly suits: readonly Backdrop[];
  /** Small things that lie beside the photos. They become stickers. */
  readonly things?: readonly PresetThing[];
}

export interface PresetThing {
  readonly drawing: StickerDrawingId;
  /** Without it, the drawing's own. */
  readonly color?: Color;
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
  /** Whether the canvas is clearly wider than high. */
  readonly isWide?: boolean;
}

const rows: Layout = { kind: "justified", rows: "auto" };
const columns: Layout = { kind: "masonry", columns: "auto" };
const grid: Layout = { kind: "grid", columns: "auto" };
const scatter: Layout = { kind: "scatter" };
/** Whole photos, put down one by one. */
const prints = (putDown: PrintsPutDown | true): Layout => ({ kind: "scatter", prints: putDown });
const oneLarge = (at: "corner" | "center", size?: number): Layout => ({ kind: "feature", at, ...(size !== undefined && { size }) });
const mosaic = (seed: number): Layout => ({ kind: "mosaic", seed });

/** Backgrounds only the presets use, next to the ones in background-presets.ts. */
export const presetPatterns = {
  picnic: pattern("checks", 48, 1, 0, "#edb9ad", "#fbf3e9"),
  deckchair: pattern("lines", 62, 0.5, 90, "#b5d0d3", "#f5f1e7"),
  dots: pattern("dots", 30, 0.3, 45, "#d8b99a", "#f6ede1"),
  harlequin: pattern("checks", 56, 1, 45, "#e7b04a", "#2f5a60"),
  shell: pattern("lines", 36, 0.5, 90, "#f0cfc2", "#fbeee8"),
  carousel: pattern("lines", 110, 0.5, 90, "#f3b9b4", "#fdf3e7"),
  airmail: pattern("lines", 58, 0.4, 135, "#c8493f", "#33598c"),
  midnight: pattern("dots", 44, 0.12, 18, "#f0cf7a", "#1a2148"),
};

/** The top of a table. Quieter than the patterns, so it also goes with gaps and turned photos. */
export const planks = pattern("lines", 95, 0.03, 90, "#5b3d29", "#8d6547", 0.45);

const border = (width: number, hex: string): PhotoStyle["frame"] => ({ kind: "border", width, color: colorFromHex(hex) });
const shadow = (strength: number, softness: number, distance: number): PhotoStyle["shadow"] => ({ strength, softness, distance });

/**
 * In the order they were made. `presetsInOrder` has them as they are shown. Kept collages have their ids.
 */
export const collagePresets: readonly CollagePreset[] = [
  preset("gallery", "Gallery", "Calm", rows, 14, 56, 0, solid("#ffffff"), ["Neutral", "Dark", "From photos"]),
  preset("snapshots", "Snapshots", "Handmade", scatter, 14, 40, 0, planks, ["Wood", "Neutral", "Dark"], {
    shadow: { strength: 0.45, softness: 24, distance: 6 }, frame: { kind: "paper", width: 14 },
  }),
  preset("classic", "Classic", "Calm", grid, 8, 0, 0, solid("#ffffff"), ["Neutral", "Dark"]),
  preset("daydream", "Daydream", "Colorful", mosaic(11), 16, 76, 22, "photo-blur", ["Soft", "Vivid", "From photos"], {
    shadow: { strength: 0.4, softness: 40, distance: 8 },
  }),
  preset("spotlight", "Spotlight", "Dark", oneLarge("corner"), 14, 44, 0, solid("#22252b", 0.2), ["Dark", "From photos"], {
    frame: { kind: "border", width: 3, color: colorFromHex("#ffffff") },
  }),
  preset("blush", "Blush", "Calm", columns, 16, 44, 26, builtIn("blush"), ["Soft", "From photos"]),
  preset("edge-to-edge", "Edge to edge", "Dark", mosaic(3), 3, 0, 0, solid("#000000"), []),
  preset("prints", "Prints", "Handmade", rows, 28, 70, 0, solid("#e9e4da", 0.25), ["Neutral", "Soft", "Wood"], {
    shadow: { strength: 0.35, softness: 36, distance: 9 }, frame: { kind: "print", width: 12 },
  }),
  preset("centerpiece", "Centerpiece", "Colorful", oneLarge("center"), 14, 50, 18, "photo-mesh", ["Soft", "Vivid", "From photos"], {
    shadow: { strength: 0.4, softness: 40, distance: 10 },
  }),
  preset("sunshine", "Sunshine", "Colorful", mosaic(5), 26, 40, 0, solid("#ffd447"), ["Vivid", "Warm"]),
  preset("aurora", "Aurora", "Dark", mosaic(7), 12, 52, 16, builtIn("aurora"), ["Dark", "Cool"]),
  preset("photo-pile", "Photo pile", "Handmade", scatter, 14, 0, 0, solid("#2b2724", 0.2), [], {
    shadow: { strength: 0.6, softness: 30, distance: 6 }, frame: { kind: "print", width: 8 },
  }),
  preset("beehive", "Beehive", "Calm", { kind: "honeycomb", isCentered: true }, 12, 40, 0, solid("#f3dfae", 0.2), ["Neutral", "Dark", "Soft", "From photos"]),
  preset("pebbles", "Pebbles", "Calm", mosaic(9), 18, 48, 80, builtIn("sea-glass"), ["Soft", "Cool"], {
    shadow: { strength: 0.3, softness: 24, distance: 8 },
  }),
  preset("exhibition", "Exhibition", "Dark", columns, 34, 76, 0, solid("#6b2433", 0.2), ["Neutral", "Dark"], {
    shadow: { strength: 0.5, softness: 28, distance: 9 }, frame: { kind: "border", width: 6, color: colorFromHex("#d6b271") },
  }),
  preset("backdrop", "Backdrop", "Colorful", mosaic(6), 10, 88, 0, "photo-blur", ["From photos", "Dark"], {
    shadow: { strength: 0.45, softness: 40, distance: 8 }, frame: { kind: "border", width: 3, color: colorFromHex("#ffffff") },
  }),
  preset("darkroom", "Darkroom", "Dark", columns, 22, 62, 0, builtIn("ember", 0.3), ["Dark"], { frame: { kind: "print", width: 9 }, shadow: shadow(0.6, 30, 8) }),
  preset("picnic", "Picnic", "Colorful", mosaic(2), 3, 84, 0, presetPatterns.picnic, ["Pattern"]),
  preset("deckchair", "Deckchair", "Colorful", oneLarge("corner"), 3, 108, 0, presetPatterns.deckchair, ["Pattern", "Vivid", "Warm"]),

  preset("birthday", "Birthday", "Occasions", oneLarge("corner", -60), 16, 60, 26, pattern("dots", 64, 0.36, 30, "#ffd65c", "#f0587c"), ["Vivid", "Soft"], { frame: border(5, "#ffffff"), shadow: shadow(0.3, 22, 6) }),
  preset("wedding", "Wedding", "Occasions", columns, 16, 106, 0, builtIn("linen"), ["Neutral"], { frame: border(2, "#b99a5f") }),
  preset("travel", "Travel", "Occasions", rows, 0, 82, 0, presetPatterns.airmail, ["Pattern", "Cool", "Neutral"], { frame: { kind: "paper", width: 8 } }),
  preset("baby", "Baby", "Occasions", { kind: "circles", isCentered: true }, 14, 46, 0, pattern("dots", 40, 0.14, 45, "#ffffff", "#bcd8ec"), ["Soft", "Neutral"]),
  preset("holidays", "Holidays", "Occasions", mosaic(4), 16, 72, 8, pattern("dots", 46, 0.1, 27, "#dfe9d8", "#17483a"), ["Dark", "Cool"], { frame: border(4, "#e3cf9b"), shadow: shadow(0.45, 24, 6) }),
  preset("year-in-review", "Year in review", "Occasions", grid, 12, 60, 0, presetPatterns.midnight, ["Dark"], { frame: border(3, "#e8c878") }),
  preset("garden", "Garden", "Occasions", columns, 26, 60, 60, builtIn("pistachio"), ["Soft", "Neutral"], { shadow: shadow(0.25, 26, 8) }),
  preset("love", "Love", "Occasions", oneLarge("corner", 35), 20, 56, 44, builtIn("petals"), ["Soft"], { frame: border(5, "#ffffff"), shadow: shadow(0.22, 26, 7) }),
  preset("sweetheart", "Sweetheart", "Occasions", { kind: "shape", form: "heart", isTall: true }, 8, 36, 0, solid("#f6d5d3", 0.15), ["Soft"], { frame: border(3, "#ffffff") }),
  preset("big-number", "Big number", "Occasions", { kind: "shape", form: "letters", isTall: true, isNeat: true }, 8, 44, 0, pattern("dots", 74, 0.17, 24, "#ffd166", "#24635f"), ["Vivid", "Soft"], { frame: border(3, "#ffffff") }),
  preset("big-letter", "Big letter", "Colorful", { kind: "shape", form: "letters", example: "A", isTall: true, isNeat: true }, 8, 52, 0, solid("#d8502f", 0.15), ["Vivid", "Warm"]),
  preset("neon-number", "Neon number", "Dark", letters("25"), 14, 40, 0, solid("#0b0614", 0.1), ["Dark"], { frame: { kind: "border", width: 2, edge: 12, color: colorFromHex("#ff4fd0") } }),
  preset("paper-number", "Paper number", "Handmade", letters("30"), 14, 72, 0, pattern("paper", 60, 0.55, 0, "#c08f5a", "#e2bf90"), ["Neutral", "Warm"], { frame: { kind: "border", width: 3, edge: 9, color: colorFromHex("#fffdf8") } }),
  preset("gold-initials", "Gold initials", "Occasions", letters("A&B"), 8, 76, 0, builtIn("linen"), ["Neutral"], { frame: { kind: "double", width: 12, color: colorFromHex("#a87a2a") } }),
  preset("monogram", "Monogram", "Calm", letters("M"), 0, 46, 0, solid("#ffffff"), ["Neutral"], { frame: { kind: "border", width: 2, edge: 6, color: colorFromHex("#161616") } }),
  preset("pastel-name", "Pastel name", "Calm", letters("LUNA"), 10, 40, 0, pattern("dots", 52, 0.3, 45, "#fbe3a8", "#cfe5dd"), ["Soft"]),
  preset("new-year", "New Year", "Occasions", letters(comingYear()), 6, 50, 0, pattern("confetti", 40, 0.35, 0, "#f3c969", "#131a45"), ["Dark"], { frame: { kind: "border", width: 3, edge: 8, color: colorFromHex("#ffd64f") } }),
  preset("this-way", "This way", "Handmade", { kind: "shape", form: "arrow", byDate: "due" }, 8, 50, 0, pattern("grid", 60, 0.05, 0, "#a9c7c4", "#e3efe9"), ["Neutral", "Cool"], { frame: border(4, "#1f5f66") }),
  preset("bright-star", "Bright star", "Colorful", { kind: "shape", form: "star" }, 8, 46, 0, solid("#ffc400"), ["Vivid"], { frame: { kind: "border", width: 3, edge: 8, color: colorFromHex("#ffffff") } }),
  preset("party", "Party", "Occasions", { kind: "honeycomb", isCentered: true }, 24, 50, 0, pattern("confetti", 32, 0.5, 0, "#e4607a", "#fff8ee"), ["Vivid", "Soft"], { frame: border(7, "#f7c948") }),
  preset("our-day", "Our day", "Occasions", rows, 22, 74, 0, pattern("linen", 22, 0.75, 0, "#c3ab87", "#efe6d6"), ["Neutral", "Soft"], { frame: { kind: "double", width: 10, color: colorFromHex("#8f6d33") } }),
  preset("love-notes", "Love notes", "Occasions", mosaic(6), 20, 54, 0, pattern("hearts", 64, 0.6, 0, "#f6d5cf", "#c23f4c"), ["Soft", "Neutral"], { frame: { kind: "torn", width: 12 }, shadow: shadow(0.35, 14, 4) }),

  preset("contact-sheet", "Contact sheet", "Handmade", grid, 0, 44, 0, solid("#eceae4"), ["Neutral"], { frame: border(8, "#121212") }),
  preset("magazine", "Magazine", "Calm", oneLarge("corner", 35), 10, 0, 0, solid("#ffffff"), []),
  preset("quiet", "Quiet", "Calm", grid, 26, 74, 0, solid("#cfd5cd"), ["Neutral", "Soft"]),
  preset("scrapbook", "Scrapbook", "Handmade", mosaic(8), 20, 46, 0, solid("#b88d5f", 0.6), ["Wood", "Neutral"], { frame: { kind: "print", width: 8 }, shadow: shadow(0.45, 14, 5) }),
  preset("neon", "Neon", "Dark", { kind: "honeycomb", isCentered: true }, 20, 44, 0, builtIn("night-out"), ["Dark"], { frame: border(5, "#ff3ea5") }),
  preset("sherbet", "Sherbet", "Colorful", grid, 20, 48, 80, builtIn("sorbet"), ["Soft", "Warm"]),
  preset("chalkboard", "Chalkboard", "Dark", mosaic(13), 26, 62, 10, solid("#2f3f39", 0.5), ["Dark"], { frame: border(5, "#e9ece4") }),
  preset("carousel", "Carousel", "Colorful", grid, 0, 84, 0, presetPatterns.carousel, ["Pattern"], { frame: border(4, "#ffffff") }),
  preset("pop", "Pop", "Colorful", mosaic(12), 18, 26, 30, solid("#2f55e8"), ["Vivid"]),
  preset("theatre", "Theatre", "Dark", oneLarge("center", -60), 14, 96, 0, builtIn("velvet"), ["Dark"], { frame: border(3, "#d6b271"), shadow: shadow(0.6, 40, 10) }),
  preset("afterglow", "Afterglow", "Colorful", { kind: "circles", isCentered: true }, 14, 46, 0, "photo-mesh", ["From photos", "Soft"], { shadow: shadow(0.35, 34, 9) }),
  preset("notebook", "Notebook", "Handmade", scatter, 14, 62, 0, pattern("lines", 30, 0.06, 0, "#a9c3da", "#fbfaf3"), ["Neutral", "Wood"], { frame: { kind: "print", width: 10 }, shadow: shadow(0.35, 16, 5) }),
  preset("citrus", "Citrus", "Colorful", oneLarge("corner", -60), 26, 50, 80, builtIn("honey"), ["Warm", "Vivid"]),
  preset("taped-up", "Taped up", "Handmade", rows, 34, 60, 0, pattern("paper", 50, 0.7, 0, "#a37d54", "#cda97c"), ["Neutral", "Wood", "Soft"], { frame: { kind: "tape", width: 11, color: colorFromHex("#e8b84a") }, shadow: shadow(0.35, 14, 4) }),
  preset("matinee", "Matinee", "Colorful", mosaic(4), 14, 40, 0, solid("#d99a2b", 0.2), ["Warm", "Vivid"], { frame: { kind: "film", width: 17 } }),
  preset("postage", "Postage", "Handmade", columns, 22, 52, 0, pattern("linen", 18, 0.75, 0, "#46607f", "#8099b3"), ["Cool", "Neutral"], { frame: { kind: "stamp", width: 13 }, shadow: shadow(0.35, 12, 3) }),
  preset("seaside", "Seaside", "Calm", rows, 22, 56, 26, pattern("waves", 84, 0.4, 0, "#c9e0e4", "#dcecee"), ["Soft", "Cool"], { frame: border(6, "#ffffff") }),
  preset("starry-night", "Starry night", "Dark", columns, 16, 56, 0, pattern("stars", 56, 0.34, 15, "#f3e2a4", "#22305a"), ["Dark"], { frame: { kind: "double", width: 8, color: colorFromHex("#f3e2a4") } }),
  preset("living-room", "Living room", "Calm", mosaic(8), 34, 78, 0, solid("#c9d3cc", 0.2), ["Neutral", "Soft"], { frame: { kind: "framed", width: 18, color: colorFromHex("#4a3426") }, shadow: shadow(0.4, 20, 7) }),
  preset("sunday-lunch", "Sunday lunch", "Colorful", grid, 24, 64, 0, pattern("gingham", 40, 0.5, 0, "#d8514f", "#fdf8f1"), ["Warm", "Neutral"], { frame: { kind: "print", width: 9 }, shadow: shadow(0.35, 16, 5) }),

  preset("diwali", "Diwali", "Occasions", { kind: "circles", isCentered: true }, 22, 50, 0, pattern("lights", 56, 0.5, 0, "#ffc45c", "#35125a"), ["Dark"], { frame: { kind: "double", width: 12, color: colorFromHex("#ffcf6b") }, shadow: shadow(0.5, 30, 6) }),
  preset("festival-of-colors", "Festival of colors", "Occasions", mosaic(10), 22, 64, 34, builtIn("color-powder", 0.5), ["Vivid"], { frame: border(8, "#ffffff"), shadow: shadow(0.25, 26, 6) }),
  preset("best-friends", "Best friends", "Occasions", mosaic(14), 28, 44, 0, pattern("hearts", 58, 0.34, 0, "#ffffff", "#d3bdf5"), ["Soft", "Vivid"], { frame: { kind: "tape", width: 11, color: colorFromHex("#ff7f9f") }, shadow: shadow(0.25, 16, 4) }),
  preset("my-pet", "My pet", "Occasions", columns, 30, 62, 28, pattern("paws", 76, 0.5, 0, "#dba872", "#f9ead3"), ["Warm", "Neutral"], { frame: border(7, "#ffffff"), shadow: shadow(0.25, 18, 5) }),
  preset("photo-booth", "Photo booth", "Handmade", { kind: "grid", columns: "auto", strips: "rows" }, 44, 44, 0, pattern("lines", 44, 0.5, 90, "#a63831", "#bd483f", 0.2), ["Warm", "Vivid"], { frame: { kind: "print", width: 11 }, shadow: shadow(0.4, 22, 6) }),
  preset("film-strip", "Film strip", "Handmade", { kind: "grid", columns: "auto", strips: "reels" }, 34, 40, 0, solid("#e8e2d6", 0.25), ["Neutral"], { frame: { kind: "film", width: 24 }, shadow: shadow(0.35, 18, 5) }),
  preset("corkboard", "Corkboard", "Handmade", scatter, 14, 72, 0, pattern("paper", 13, 1, 0, "#8a5a30", "#cf9f68"), ["Wood", "Neutral"], { frame: { kind: "tape", width: 12, color: colorFromHex("#7fb7c4") }, shadow: shadow(0.45, 12, 5) }),
  preset("comic", "Comic", "Colorful", mosaic(15), 18, 34, 0, pattern("dots", 26, 0.5, 45, "#f59a23", "#ffd93d"), ["Vivid"], { frame: border(9, "#15131a"), shadow: shadow(0.9, 0, 7) }),
  preset("museum-wall", "Museum wall", "Calm", rows, 32, 58, 0, builtIn("paper", 0.2), ["Neutral"], { frame: { kind: "framed", width: 40, color: colorFromHex("#1d1b1a") }, shadow: shadow(0.4, 24, 9) }),
  preset("velvet", "Velvet", "Dark", oneLarge("corner"), 22, 66, 0, builtIn("emerald", 0.35), ["Dark"], { frame: { kind: "double", width: 13, color: colorFromHex("#e2bd6e") }, shadow: shadow(0.55, 34, 9) }),

  preset("eid", "Eid", "Occasions", mosaic(9), 26, 74, 38, pattern("lattice", 92, 0.03, 0, "#d9b45f", "#0b3b36"), ["Dark"], { frame: border(5, "#e6c67a"), shadow: shadow(0.55, 28, 7) }),
  preset("lunar-new-year", "Lunar New Year", "Occasions", columns, 20, 74, 0, pattern("blossoms", 62, 0.5, 0, "#e2983f", "#b51d26"), ["Warm", "Vivid"], { frame: border(8, "#f6d58e"), shadow: shadow(0.45, 22, 6) }),
  preset("graduation", "Graduation", "Occasions", oneLarge("corner"), 26, 72, 0, pattern("lines", 130, 0.5, 45, "#1d2f5c", "#16244a"), ["Dark"], { frame: { kind: "framed", width: 22, color: colorFromHex("#d3ae5e") }, shadow: shadow(0.55, 26, 8) }),
  preset("anniversary", "Anniversary", "Occasions", oneLarge("corner", -60), 24, 74, 10, builtIn("champagne", 0.2), ["Neutral", "Warm"], { frame: border(3, "#c19a4b"), shadow: shadow(0.22, 26, 6) }, { pattern: "sparkles", colors: ["#d2ae5c"], strength: 0.7, size: 0.4, angle: 0 }),
  preset("team", "Team", "Occasions", grid, 22, 54, 10, pattern("lines", 150, 0.5, 90, "#1c5fd0", "#134aa8"), ["Vivid", "Cool"], { frame: border(9, "#ffffff"), shadow: shadow(0.45, 0, 7) }),
  preset("fridge-door", "Fridge door", "Handmade", scatter, 14, 60, 0, solid("#a8d5ca", 0.08), ["Soft", "Cool"], { frame: { kind: "magnet", width: 11 }, shadow: shadow(0.4, 16, 5) }),
  preset("passport", "Passport", "Handmade", mosaic(3), 20, 74, 0, pattern("postmarks", 190, 0.86, 0, "#6b4f8f", "#dfe8dc"), ["Neutral", "Cool"], { frame: { kind: "stamp", width: 12 }, shadow: shadow(0.3, 12, 3) }),
  preset("checkerboard", "Checkerboard", "Colorful", rows, 0, 62, 0, pattern("checks", 62, 1, 0, "#17171a", "#f7f2e8"), ["Vivid"], { frame: border(8, "#f7f2e8") }),
  preset("disco", "Disco", "Dark", { kind: "circles", isCentered: true }, 9, 50, 0, pattern("mirrors", 30, 0.92, 0, "#f7b6ff", "#3a0f5c"), ["Dark", "Vivid"], { frame: border(6, "#ffffff"), shadow: shadow(0.6, 26, 5) }),
  preset("linen-cloth", "Linen", "Calm", columns, 18, 46, 8, pattern("linen", 30, 0.8, 0, "#8f9c8c", "#c5cdbf"), ["Neutral", "Soft"], { frame: border(6, "#fbfaf5"), shadow: shadow(0.22, 18, 4) }),

  onSurface("wooden-desk", "Wooden desk", "oak", "heap", 0, ["Wood", "Neutral"], [thing("pencil"), thing("coffee-ring")]),
  onSurface("dark-walnut", "Dark walnut", "walnut", "heap", 90, ["Wood", "Dark"], [thing("pressed-leaves"), thing("paper-tape", "#d9c39a")]),
  onSurface("white-marble", "White marble", "marble", "stuck in", 0, ["Neutral", "Soft"], [thing("pressed-leaves", "#7f9a86")], 0.42),
  onSurface("journal-page", "Journal page", "notebook", "stuck in", 0, ["Neutral"], [thing("paper-tape"), thing("pencil", "#5f8fa8")]),
  onSurface("wrapping-paper", "Wrapping paper", "kraft", true, 0, ["Wood", "Neutral"], [thing("pressed-leaves", "#6f8a68"), thing("paper-tape", "#86a79b")]),
  onSurface("bed-linen", "Bed linen", "linen", "strewn", 0, ["Soft", "Neutral"], [], 0.4),
  onSurface("bare-concrete", "Bare concrete", "concrete", true, 0, ["Neutral", "Dark"], [thing("paper-tape", "#3d4044")]),
  onSurface("beach-sand", "Beach sand", "sand", "strewn", 0, ["Warm", "Neutral"]),
  onSurface("in-the-grass", "In the grass", "grass", "strewn", 0, ["Neutral"], [], 0.6),
  onSurface("blue-denim", "Blue denim", "denim", "heap", 0, ["Cool", "Dark"], [thing("paper-clip", "#d9a441")]),
  onSurface("terrazzo-floor", "Terrazzo", "terrazzo", true, 0, ["Neutral", "Soft"], [thing("paper-clip", "#c95f4a")], 0.42),
  onSurface("cutting-mat", "Cutting mat", "mat", "stuck in", 0, ["Cool", "Dark"], [thing("pencil", "#d2543f"), thing("paper-tape", "#efe3c8")]),
];

/**
 * The first dozen are as different as can be, and louder ones come later. Neighbours have another layout and another
 * background, also when only one group shows, where the best come first as well. A new preset gets its place here on purpose.
 */
const order = [
  "gallery", "living-room", "wooden-desk", "spotlight", "our-day", "paper-number", "afterglow", "journal-page", "sweetheart", "snapshots", "postage", "pastel-name",
  "year-in-review", "taped-up", "beach-sand", "daydream", "big-number", "blush", "anniversary", "diwali", "big-letter", "wrapping-paper", "beehive", "classic",
  "lunar-new-year", "centerpiece", "comic", "seaside", "dark-walnut", "edge-to-edge", "quiet", "linen-cloth", "this-way", "festival-of-colors", "theatre", "passport",
  "white-marble", "neon-number", "wedding", "sunday-lunch", "new-year", "starry-night", "blue-denim", "photo-booth", "fridge-door", "magazine", "love-notes", "prints",
  "bright-star", "cutting-mat", "garden", "team", "corkboard", "holidays", "love", "aurora", "disco", "bed-linen", "gold-initials", "travel",
  "film-strip", "scrapbook", "neon", "checkerboard", "terrazzo-floor", "exhibition", "pebbles", "monogram", "velvet", "notebook", "graduation", "sunshine",
  "in-the-grass", "baby", "chalkboard", "museum-wall", "eid", "sherbet", "bare-concrete", "darkroom", "birthday", "backdrop", "contact-sheet",
  "best-friends", "citrus", "picnic", "party", "my-pet", "deckchair", "matinee", "carousel", "pop",
];
/** As they are shown. Photo pile isn't: it was Snapshots with cut edges. Kept collages still have it. */
export const presetsInOrder: readonly CollagePreset[] = order.map((id) => collagePresets.find((preset) => preset.id === id)!);

/** Another one of their kind is better, so they show only in their group, in For you and in the collages that have them. */
const onlyInGroup: readonly string[] = [
  "quiet", "pastel-name", "picnic", "deckchair", "backdrop", "sherbet", "checkerboard", "matinee", "starry-night", "gold-initials",
  "dark-walnut", "wrapping-paper", "bed-linen", "bare-concrete", "in-the-grass", "blue-denim", "terrazzo-floor", "cutting-mat",
];
/** Those under All, as they are shown there. */
export const presetsInAll: readonly CollagePreset[] = presetsInOrder.filter(({ id }) => !onlyInGroup.includes(id));

/** Under Occasions, what people need most often comes first, then the festivals. */
const occasions = [
  "birthday", "sweetheart", "love", "love-notes", "wedding", "anniversary", "our-day", "baby", "graduation",
  "festival-of-colors", "diwali", "holidays", "lunar-new-year", "eid", "new-year",
  "best-friends", "party", "travel", "my-pet", "big-number", "year-in-review", "garden", "team", "gold-initials",
];
/** The presets of a group, as they are shown there. */
export function presetsIn(group: PresetGroup): readonly CollagePreset[] {
  const those = presetsInOrder.filter((preset) => preset.group === group);
  return group === "Occasions" ? those.toSorted((one, other) => occasions.indexOf(one.id) - occasions.indexOf(other.id)) : those;
}

/** What people get ready for: from July on, the next year. */
export function comingYear(now = new Date()): string {
  return String(now.getFullYear() + (now.getMonth() >= 6 ? 1 : 0));
}

function letters(example: string): Layout {
  return { kind: "shape", form: "letters", example, isTall: true, isNeat: true };
}

function preset(id: string, name: string, group: PresetGroup, layout: Layout, gap: number, margin: number, corners: number, background: CollagePreset["background"], suits: readonly Backdrop[], photoStyle: PhotoStyle = {}, patternOnTop?: ChosenPattern): CollagePreset {
  return { id, name, group, layout, gap, margin, corners, background, suits, photoStyle, ...(patternOnTop && { patternOnTop }) };
}

function thing(drawing: StickerDrawingId, hex?: string): PresetThing {
  return { drawing, ...(hex !== undefined && { color: colorFromHex(hex) }) };
}

/** Prints that somebody put down there. The canvas is 20 cm wide. */
function onSurface(id: string, name: string, surface: SurfaceName, putDown: PrintsPutDown | true, angle: number, suits: readonly Backdrop[], things: readonly PresetThing[] = [], strength = 0.5): CollagePreset {
  const background: Background = { kind: "surface", surface, centimeter: 50, angle, color: surfaceColors[surface], grain: 0 };
  const photoStyle: PhotoStyle = { frame: { kind: "print", width: 13 }, shadow: { strength, softness: 48, distance: 12, lying: true } };
  return { ...preset(id, name, "On a surface", prints(putDown), 14, 34, 0, background, suits, photoStyle), ...(things.length > 0 && { things }) };
}

function builtIn(id: string, grain = 0): Background {
  const { background } = [...gradientPresets, ...meshPresets].find((candidate) => candidate.id === id)!;
  return grain === 0 ? background : ({ ...background, grain } as Background);
}

export function solid(hex: string, grain = 0): Background {
  return { kind: "solid", color: colorFromHex(hex), grain };
}

export function pattern(shape: PatternBackground["shape"], spacing: number, size: number, angle: number, shapeHex: string, hex: string, grain = 0): Background {
  return { kind: "pattern", shape, spacing, size, angle, shapeColor: colorFromHex(shapeHex), color: colorFromHex(hex), grain };
}

/** Blurred so far that its shapes don't compete with the photos in front. */
export function blurredPhoto(photoId: string): Background {
  return { kind: "photo", photoId, blur: 0.6, color: colorFromHex("#6b6b6b"), grain: 0 };
}

export function colorFromHex(hex: string): Color {
  const channel = (start: number) => parseInt(hex.slice(start, start + 2), 16) / 255;
  return [channel(1), channel(3), channel(5), 1];
}

/** "50" would cut fewer photos into thin pieces. In a 7 all stay nearly whole. */
const MANY_FOR_50 = 24;
/** On a wide canvas one 7 is small, and two have room for so many. */
const FEWEST_FOR_77 = 8;

export function lookOf(preset: Omit<CollagePreset, "name" | "group">, photos: PhotosToSuit): CollageLook {
  const { id, photoStyle, background, patternOnTop } = preset, count = photos.count ?? photos.ids.length;
  const layout = id === "big-number" && count > 0 && count < MANY_FOR_50 ? { ...preset.layout, example: photos.isWide && count >= FEWEST_FOR_77 ? "77" : "7" } as Layout : preset.layout;
  return { layout, ...spacesOf(preset, count), spacesFrom: id, cornersFrom: id, photoStyle, background: backgroundOf(background, photos), patternOnTop };
}

/** Looks like a line. Between many small photos there is none. */
const THIN_GAP = 3;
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
    gap: Math.max(preset.gap <= THIN_GAP ? 0 : 1, Math.round(preset.gap * tighter * Math.sqrt(FEW / photoCount))),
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
