import type { Background } from "./background.ts";
import type { FaceBox } from "./collage.ts";
import { presetsInOrder } from "./collage-presets.ts";
import type { CollagePreset } from "./collage-presets.ts";
import { oklabFromSrgb } from "./oklab.ts";
import type { Oklab } from "./oklab.ts";
import type { PhotoColor } from "./photo-colors.ts";
import { usualPageCount } from "./spread-over-pages.ts";

/** What is known about one photo, in collage order. */
export interface PhotoFacts {
  readonly width: number;
  readonly height: number;
  /** Unset when nobody has looked for them. Then the others speak for this one. */
  readonly faces?: readonly FaceBox[];
  /** By the camera's clock, in milliseconds. A file's own date doesn't count, because copying changes it. */
  readonly takenAt?: number;
}

/** Why a preset fits. Each says only what was found in the photos, so it is always true. */
export type SuggestionReason =
  | { readonly kind: "faces" | "groups" | "dark" | "bright" | "own-colors" | "alike-color" | "upright" | "wide" | "mixed-shapes" | "same-shape" | "count" | "first-large" }
  | { readonly kind: "day"; readonly from: number; readonly isEvening: boolean }
  | { readonly kind: "days"; readonly from: number; readonly to: number; readonly days: number }
  | { readonly kind: "months"; readonly from: number; readonly to: number };

export interface SuggestedPreset {
  readonly presetId: string;
  readonly reason: SuggestionReason;
  /** What else is true of it, the best first, for when the first isn't true any more. */
  readonly otherReasons: readonly SuggestionReason[];
}

/** Occasions nobody can see in faces, colors and dates are never suggested: a wrong guess about somebody's life hurts more than none helps. */
const occasionReasons: Readonly<Record<string, readonly SuggestionReason["kind"][]>> = {
  travel: ["days"], "year-in-review": ["months"], "best-friends": ["groups"], party: ["groups"],
};
/** So many photos carry a layout well. Outside, it is still possible, but hardly the best. */
const goodCounts: Readonly<Record<string, readonly [least: number, most: number]>> = {
  justified: [1, 500], masonry: [4, 500], grid: [2, 1000], mosaic: [5, 200], feature: [4, 40], scatter: [4, 45], honeycomb: [10, 400], circles: [7, 300],
  strips: [8, 60], heart: [25, 600], letters: [40, 1000], shape: [25, 600],
};
/** They can as well be a family, so it is never said first. */
const notFirst = "best-friends";
const DAY = 86_400_000;
/** Marked below 4 of 5 when all were looked at with real photos for the third time (#1256). One that gets better leaves this list. */
const notYetGood = new Set(["edge-to-edge", "picnic", "deckchair", "photo-booth", "checkerboard", "bright-star", "gold-initials", "new-year", "pastel-name"]);
/** So many are shown first, and so many come in place of others. */
export const SUGGESTED_AT_ONCE = 6;
/** Better a reason twice than fewer to choose from. */
const SAME_REASON = 0.7;

/**
 * Presets that fit these photos, the best first, and each with another reason where there are enough. They differ in layout and background, so
 * that they are a real choice: from the first six, and from those of the same six after them. More of them never change the ones before. `isGood` leaves out others, as a rule those that were marked low. Pure and quick, so it can run after every import.
 */
export function suggestPresets(photos: readonly PhotoFacts[], colors: readonly PhotoColor[], { count = SUGGESTED_AT_ONCE, first = [], chosenId, isLookedAt = true, isGood = (id) => !notYetGood.has(id) }: {
  readonly count?: number;
  /** Shown already, so they stay the first ones. */
  readonly first?: readonly SuggestedPreset[];
  /** The collage has it already, so it isn't among the first six. */
  readonly chosenId?: string | null;
  /** False while nobody knows of faces and colors. Then none is suggested that would often cut faces, or that is made from the colors. */
  readonly isLookedAt?: boolean;
  readonly isGood?: (presetId: string) => boolean;
} = {}): SuggestedPreset[] {
  if (photos.length === 0) return [];
  const known = factsOf(photos, colors);
  const candidates = presetsInOrder.filter(({ id, background }) => isGood(id) && (isLookedAt || typeof background !== "string")).flatMap((preset, place) => {
    const general = generalFit(preset, isLookedAt ? known : { ...known, withFaces: 0.5, withGroups: 0.5 });
    // Among equals, the one that is shown earlier.
    return reasonsFor(preset, known).map(({ reason, fit }) => ({ preset, reason, fit: fit + general - place * 0.001 }));
  });

  const chosen = first.flatMap(({ presetId, reason }) => presetsInOrder.filter(({ id }) => id === presetId).map((preset) => ({ preset, reason, fit: 0 })));
  while (chosen.length < count) {
    let best: (typeof candidates)[number] | undefined;
    let bestFit = -Infinity;
    const beside = [...chosen.slice(0, SUGGESTED_AT_ONCE), ...chosen.slice(Math.max(SUGGESTED_AT_ONCE, chosen.length - (chosen.length % SUGGESTED_AT_ONCE)))];
    for (const candidate of candidates) {
      if (chosen.some(({ preset }) => preset === candidate.preset) || (chosen.length === 0 && candidate.preset.id === notFirst) || (chosen.length < SUGGESTED_AT_ONCE && candidate.preset.id === chosenId)) continue;
      const fit = candidate.fit - beside.reduce((sum, { preset, reason }) => sum + alikeness(preset, candidate.preset) + (reason.kind === candidate.reason.kind ? SAME_REASON : 0), 0);
      if (fit > bestFit) [best, bestFit] = [candidate, fit];
    }
    if (!best) break;
    chosen.push(best);
  }
  return [...first, ...chosen.slice(first.length).map(({ preset, reason }) => {
    const others = candidates.filter((candidate) => candidate.preset === preset && candidate.reason !== reason).sort((one, other) => other.fit - one.fit);
    return { presetId: preset.id, reason, otherReasons: others.map(({ reason }) => reason) };
  })];
}

/** What else can be made of photos, besides a collage with a preset. */
export type Idea = { readonly kind: "photomosaic" | "video" } | { readonly kind: "pages"; readonly count: number } | { readonly kind: "year"; readonly year: number };
/** Fewer photos form a picture that nobody can make out. */
const PHOTOS_FOR_PHOTOMOSAIC = 100;
/** They still fit on one page, but as an album they are larger. */
const PHOTOS_FOR_PAGES = 20;
const MOST_IDEAS = 2;

/** At most two, and only what fits these photos. */
export function ideasFor(photos: readonly PhotoFacts[]): readonly Idea[] {
  const [year, when] = [yearOf(photos), whenTaken(photos)];
  return ([
    photos.length >= PHOTOS_FOR_PAGES && { kind: "pages", count: usualPageCount(photos.length) },
    photos.length >= PHOTOS_FOR_PHOTOMOSAIC && { kind: "photomosaic" },
    year !== undefined && when?.kind === "months" && photos.length >= goodCounts["letters"]![0] && { kind: "year", year },
    (when?.kind === "days" || (year !== undefined && when?.kind === "months")) && { kind: "video" },
  ] satisfies (Idea | false)[]).filter((idea): idea is Exclude<typeof idea, false> => idea !== false).slice(0, MOST_IDEAS);
}

/** The one in which all were taken, as far as that is known of most. */
function yearOf(photos: readonly PhotoFacts[]): number | undefined {
  const years = photos.flatMap(({ takenAt }) => (takenAt === undefined ? [] : new Date(takenAt).getFullYear()));
  return years.length >= 3 && isOfMost(years.length, photos.length) && new Set(years).size === 1 ? years[0] : undefined;
}
const isOfMost = (known: number, all: number) => known >= all * 0.7;

interface Facts {
  readonly count: number;
  /** Shares of the photos. */
  readonly withFaces: number;
  readonly withGroups: number;
  readonly upright: number;
  readonly wide: number;
  /** How different the photos' shapes are: 0 when all have one. */
  readonly spread: number;
  readonly when: Extract<SuggestionReason, { kind: "day" | "days" | "months" }> | undefined;
  /** Of all colors, 0 to 1. */
  readonly lightness: number;
  readonly dark: number;
  /** The color most of the colorful parts have. */
  readonly hue: Oklab | undefined;
}

function factsOf(photos: readonly PhotoFacts[], colors: readonly PhotoColor[]): Facts {
  const share = (is: (photo: PhotoFacts) => boolean) => photos.filter(is).length / photos.length;
  const searched = photos.flatMap(({ faces }) => faces ?? []).length > 0 ? photos.filter(({ faces }) => faces) : photos;
  const shareOfSearched = (least: number) => searched.filter(({ faces }) => (faces?.length ?? 0) >= least).length / searched.length;
  const shapes = photos.map(({ width, height }) => Math.log(width / height)).sort((one, other) => one - other);
  const labs = colors.map(({ color: [red, green, blue], share }) => ({ lab: oklabFromSrgb(red, green, blue), share }));
  let a = 0, b = 0, colorful = 0;
  for (const { lab, share } of labs) [a, b, colorful] = [a + lab[1] * share, b + lab[2] * share, colorful + Math.hypot(lab[1], lab[2]) * share];
  const together = Math.hypot(a, b);
  return {
    count: photos.length,
    withFaces: shareOfSearched(1),
    withGroups: shareOfSearched(2),
    upright: share(({ width, height }) => height > width * 1.05),
    wide: share(({ width, height }) => width > height * 1.05),
    spread: shapes[Math.floor((shapes.length - 1) * 0.9)]! - shapes[Math.floor((shapes.length - 1) * 0.1)]!,
    when: whenTaken(photos),
    lightness: labs.length === 0 ? 0.6 : labs.reduce((sum, { lab, share }) => sum + lab[0] * share, 0), // As with most photos.
    dark: labs.reduce((sum, { lab, share }) => sum + (lab[0] < 0.42 ? share : 0), 0),
    // Red and green photos have no color in common.
    hue: together > 0.025 && together > colorful * 0.6 ? [0, a / together, b / together] : undefined,
  };
}

/** Only when it is known of most photos, and only what holds for nearly all of those. */
function whenTaken(photos: readonly PhotoFacts[]): Facts["when"] {
  const times = photos.flatMap(({ takenAt }) => takenAt ?? []).sort((one, other) => one - other);
  if (times.length < 3 || !isOfMost(times.length, photos.length)) return undefined;
  // A party goes on after midnight.
  const dayOf = (time: number) => new Date(time - DAY / 6).toDateString();
  const days = new Set(times.map(dayOf)).size;
  const [from, to] = [times[0]!, times.at(-1)!];
  if (days === 1) return { kind: "day", from, isEvening: new Date(from).getHours() >= 17 };
  const span = (to - from) / DAY;
  if (span <= 24 && days <= 22) return { kind: "days", from, to, days };
  const months = new Set(times.map((time) => new Date(time).getFullYear() * 12 + new Date(time).getMonth())).size;
  return months >= 4 ? { kind: "months", from, to } : undefined;
}

interface Backdrop {
  /** Undefined when it is made from the photos. */
  readonly lab: Oklab | undefined;
  readonly chroma: number;
}

/** Each is asked for hundreds of times. */
const backdrops = new Map<CollagePreset["background"], Backdrop>();
/** The background at a glance: the middle of its colors. */
function backdropOf(background: CollagePreset["background"]): Backdrop {
  if (!backdrops.has(background)) backdrops.set(background, findBackdrop(background));
  return backdrops.get(background)!;
}
function findBackdrop(background: CollagePreset["background"]): Backdrop {
  if (typeof background === "string") return { lab: undefined, chroma: 0.05 };
  const parts = colorsIn(background);
  const lab: [number, number, number] = [0, 0, 0];
  const all = parts.reduce((sum, [, weight]) => sum + weight, 0);
  for (const [[red, green, blue], weight] of parts) oklabFromSrgb(red, green, blue).forEach((value, i) => (lab[i]! += value * weight / all));
  return { lab, chroma: Math.hypot(lab[1], lab[2]) };
}
function colorsIn(background: Background): (readonly [color: readonly [number, number, number, ...number[]], weight: number])[] {
  switch (background.kind) {
    case "solid": case "surface": return [[background.color, 1]];
    case "pattern": return [[background.color, 0.7], [background.shapeColor, 0.3]];
    case "mesh": return background.points.map(({ color }) => [color, 1]);
    case "linear-gradient": case "radial-gradient": return background.stops.map(({ color }) => [color, 1]);
    default: return [[[0.5, 0.5, 0.5, 1], 1]];
  }
}

/** Each form of a shape needs many photos to be seen. */
const goodCountOf = (preset: CollagePreset) => goodCounts[formOf(preset)] ?? goodCounts[preset.layout.kind];
const formOf = ({ layout }: CollagePreset) => layout.kind === "shape" ? layout.form : layout.kind === "grid" && layout.strips ? "strips" : layout.kind;
const cutsRound = (form: string) => form === "circles" || form === "honeycomb";
/** The photos keep their own shapes, or nearly. */
const keepsShapes = (form: string) => form === "justified" || form === "masonry";

/** What counts for every reason: the number of photos, the background next to them, and people that aren't cut. */
function generalFit(preset: CollagePreset, { count, withFaces, withGroups, lightness, spread, hue }: Facts): number {
  const form = formOf(preset);
  const [least, most] = goodCountOf(preset) ?? [1, 1000];
  let fit = count < least ? -1.5 * (least / count - 1) - 0.5 : count > most ? -Math.log2(count / most) - 0.3 : 0;
  // Wide frames and gaps leave little of many photos.
  if (count > 45) fit -= (Math.max(0, preset.gap - 18) + ("width" in (preset.photoStyle.frame ?? {}) ? Math.max(0, preset.photoStyle.frame!.width - 8) : 0)) * 0.012 * Math.log2(count / 45 + 1);
  if (cutsRound(form)) fit -= withGroups * 6;
  if (preset.layout.kind === "shape") fit -= withFaces * 4; // Its edges cut whoever is there.
  if (form === "scatter") fit -= withGroups * 0.5;
  if (form === "grid" || form === "strips") fit -= Math.min(0.6, spread * 0.35) + withGroups * 0.3;
  if (keepsShapes(form)) fit += withFaces * 0.15;

  const { lab, chroma } = backdropOf(preset.background);
  if (!lab) return fit + 0.2;
  // Loud ones go with colors they share, and are too much next to others.
  fit += Math.min(1, chroma / 0.07) * (hue && chroma > 0 ? ((lab[1] * hue[1] + lab[2] * hue[2]) / chroma) * 0.45 - 0.15 : -0.25);
  // Photos shine on a background that is darker, or much lighter, but dark ones look lost on white.
  if (lightness < 0.5) fit -= Math.max(0, lab[0] - 0.5) * 5 + Math.max(0, chroma - 0.12) * 5;
  else fit -= Math.max(0, 0.12 - Math.abs(lab[0] - lightness)) * 2;
  return fit;
}

/** Every reason that is true for these photos and to which this preset is an answer. */
function reasonsFor(preset: CollagePreset, facts: Facts): { reason: SuggestionReason; fit: number }[] {
  const form = formOf(preset);
  const found: { reason: SuggestionReason; fit: number }[] = [];
  const add = (reason: SuggestionReason, fit: number) => found.push({ reason, fit });
  const { lab, chroma } = backdropOf(preset.background);
  const { count, withFaces, withGroups, upright, wide, spread, when, dark, lightness, hue } = facts;
  const isHandmade = preset.group === "Handmade";

  // The words speak of several photos, so there have to be some.
  if (withGroups >= 0.3 && withGroups * count >= 2 && !cutsRound(form)) add({ kind: "groups" }, 0.75 + withGroups * 0.5 + (preset.id === "best-friends" || preset.id === "party" ? 0.8 : 0));
  else if (withFaces >= 0.5 && withFaces * count >= 3 && (cutsRound(form) || form === "feature" || form === "strips")) add({ kind: "faces" }, 0.8 + withFaces * 0.4);
  if (when?.kind === "days") add(when, 0.75 + (preset.id === "travel" ? 0.6 : isHandmade ? 0.35 : 0));
  if (when?.kind === "day") add(when, 0.6 + (isHandmade ? 0.3 : 0));
  if (when?.kind === "months") add(when, 0.75 + (preset.id === "year-in-review" ? 0.7 : form === "grid" ? 0.2 : 0));
  if (count >= 2 && dark > 0.5 && lab && lab[0] < 0.42) add({ kind: "dark" }, 0.7 + dark * 0.6);
  if (lightness > 0.68 && dark < 0.15 && lab && lab[0] > 0.85 && chroma < 0.05) add({ kind: "bright" }, 0.8);
  if (!lab) add({ kind: "own-colors" }, 0.85);
  if (hue && lab && chroma > 0.03 && (lab[1] * hue[1] + lab[2] * hue[2]) / chroma > 0.85) add({ kind: "alike-color" }, 0.9);
  if (count >= 2 && upright > 0.75 && form === "masonry") add({ kind: "upright" }, 0.9);
  if (count >= 4 && spread > 0.45 && Math.min(upright, wide) >= 0.2 && keepsShapes(form)) add({ kind: "mixed-shapes" }, 0.75);
  if (spread < 0.1 && count >= 4 && (form === "grid" || form === "strips")) add({ kind: "same-shape" }, 0.8);
  if (count >= 2 && wide > 0.75 && form === "justified") add({ kind: "wide" }, 0.8);
  const [least, most] = goodCountOf(preset) ?? [1, 0];
  if (count >= least && count <= most) add({ kind: "count" }, 0.5 + (count >= 60 && ["honeycomb", "circles", "grid"].includes(form) ? 0.2 : 0));
  if (count >= 4 && count <= 60 && form === "feature") add({ kind: "first-large" }, 0.6);

  const needed = occasionReasons[preset.id];
  if (form === "letters") return []; // Which letters is up to the person.
  if (preset.group !== "Occasions") return found;
  return needed ? found.filter(({ reason }) => needed.includes(reason.kind)) : [];
}

/** What two presets have in common, as a price for showing both. */
function alikeness(one: CollagePreset, other: CollagePreset): number {
  const [from, to] = [backdropOf(one.background), backdropOf(other.background)];
  const apart = from.lab && to.lab ? Math.hypot(from.lab[0] - to.lab[0], from.lab[1] - to.lab[1], from.lab[2] - to.lab[2]) : from.lab || to.lab ? 1 : 0;
  return (formOf(one) === formOf(other) ? 0.8 : 0)
    + Math.max(0, 1 - apart / 0.25) * 0.6
    + (one.group === other.group ? 0.12 : 0)
    + (one.photoStyle.frame?.kind === other.photoStyle.frame?.kind ? 0.12 : 0);
}
