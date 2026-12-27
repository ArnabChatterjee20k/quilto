import { collagePresets } from "@quilto/engine";
import type { SuggestedPreset, SuggestionReason } from "@quilto/engine";

const words = {
  faces: "Close to faces", groups: "Groups of people", dark: "Dark photos", bright: "Light colors", "own-colors": "Your photos’ colors", "alike-color": "Goes with your colors",
  upright: "Upright photos", wide: "Wide photos", "mixed-shapes": "Upright and wide photos", "same-shape": "All one shape", "first-large": "Your first photo large",
} as const;

/** What the look is. True of every photo, so it is there when no reason is left. */
const looks: Readonly<Record<string, string>> = {
  justified: "Rows without cutting much", masonry: "Columns side by side", grid: "A tidy grid", strips: "In strips", mosaic: "Like a patchwork", feature: "One photo large",
  scatter: "Loosely laid out", honeycomb: "In a honeycomb", circles: "In circles", heart: "In the shape of a heart", shape: "In one large shape",
};
const lookWords = new Map(collagePresets.map(({ id, layout }) => [id, looks[layout.kind === "shape" && layout.form === "heart" ? "heart" : layout.kind === "grid" && layout.strips ? "strips" : layout.kind]]));
const groupWords = new Map(collagePresets.map(({ id, group, background }) => [id, typeof background === "string" ? "From your own photos" : { "On a surface": "As if somebody laid them down", Calm: "Quiet colors", Colorful: "Bright and colorful", Dark: "On a dark background", Handmade: "Like made by hand", Occasions: "" }[group]]));
/** From here on, many layouts leave no room to see all of them. */
const MANY_PHOTOS = 40;
/** A line that is there more often says nothing about the one preset. */
const MOST_ALIKE = 2;

/** Why a preset is suggested, in a few words. Dates are read by the camera's clock, which has no time zone. */
export function wordsFor(reason: SuggestionReason, photoCount: number): string {
  if (reason.kind === "count" && photoCount >= MANY_PHOTOS) return `Room for all ${photoCount.toLocaleString("en")}`;
  if (reason.kind === "count") return `Good for ${photoCount === 1 ? "1 photo" : `${photoCount} photos`}`;
  if (reason.kind === "day") return `One ${reason.isEvening ? "evening" : "day"} in ${month(reason.from)}`;
  if (reason.kind === "days") {
    const [from, to] = [month(reason.from), month(reason.to)];
    return `${reason.days} days in ${from === to ? from : `${from} and ${to}`}`;
  }
  if (reason.kind === "months") {
    const years = [reason.from, reason.to].map((time) => new Date(time).getFullYear());
    if (years[0] === years[1]) return `${month(reason.from)} to ${month(reason.to)}`;
    return `${month(reason.from, "short")} ${years[0]} to ${month(reason.to, "short")} ${years[1]}`;
  }
  if (reason.kind === "own-colors" && photoCount === 1) return "Your photo’s colors";
  return words[reason.kind];
}

const ofLayout: readonly SuggestionReason["kind"][] = ["count", "first-large", "mixed-shapes", "same-shape", "upright", "wide"];
const ofBackground: readonly SuggestionReason["kind"][] = ["own-colors", "alike-color", "bright", "dark"];

/** The line of each: the best reason that is true of what a tap gives, and that isn't there twice already. One about the layout isn't true while that stays as it is, nor one about the background. */
export function linesFor(suggested: readonly SuggestedPreset[], { keepLayout, keepBackground, photoIds: { length } }: { readonly keepLayout: boolean; readonly keepBackground: boolean; readonly photoIds: readonly string[] }): string[] {
  const counts = new Map<string, number>();
  return suggested.map(({ presetId, reason, otherReasons }) => {
    const all = [reason, ...otherReasons].filter(({ kind }) => !(keepLayout && ofLayout.includes(kind)) && !(keepBackground && ofBackground.includes(kind))).map((reason) => wordsFor(reason, length));
    if (!keepLayout) all.push(lookWords.get(presetId)!);
    if (!keepBackground && groupWords.get(presetId)) all.push(groupWords.get(presetId)!);
    const line = all.find((line) => (counts.get(line) ?? 0) < MOST_ALIKE) ?? all.at(-1) ?? "";
    counts.set(line, (counts.get(line) ?? 0) + 1);
    return line;
  });
}

const month = (time: number, length: "long" | "short" = "long") => new Date(time).toLocaleDateString("en", { month: length });
