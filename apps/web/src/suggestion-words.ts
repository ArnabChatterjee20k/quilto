import type { SuggestionReason } from "@quilto/engine";

const words = {
  faces: "Many faces", groups: "Groups of people", dark: "Dark photos", bright: "Light colors", "own-colors": "Your photos’ colors", "alike-color": "Goes with your colors",
  upright: "Upright photos", wide: "Wide photos", "mixed-shapes": "Upright and wide photos", "same-shape": "All one shape", "first-large": "Your first photo large",
} as const;

/** Why a preset is suggested, in a few words. Dates are read by the camera's clock, which has no time zone. */
export function wordsFor(reason: SuggestionReason, photoCount: number): string {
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
  return words[reason.kind];
}

const month = (time: number, length: "long" | "short" = "long") => new Date(time).toLocaleDateString("en", { month: length });
