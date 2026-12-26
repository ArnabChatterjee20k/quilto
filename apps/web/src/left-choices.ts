import type { KeptCollage } from "./kept-collage.ts";
import { formatFor, NEWEST_FORMAT, withFontsForOlder } from "./kept-collage.ts";

/** Each collage has its own, because several tabs can go at once. */
const PREFIX = "left-choices-";

/** The choices of a collage that weren't stored when its page went. What comes from the browser's storage can have any shape. */
export interface LeftChoices extends Pick<KeptCollage, "choices" | "photoNames" | "places" | "changedAt"> {
  readonly collageId: string;
  /** Every photo and image that this page had in this very collage. What it never had can't have been removed. */
  readonly had: readonly string[];
}

/** `localStorage` takes this at once, also while the page goes. */
export function noteLeftChoices(collageId: string, { choices, photoNames, places, had }: Omit<LeftChoices, "collageId" | "changedAt">): void {
  try {
    localStorage.setItem(PREFIX + collageId, JSON.stringify({ format: formatFor(choices), changedAt: Date.now(), choices: withFontsForOlder(choices), photoNames, places, had }));
  } catch {} // Turned off or full. Then the collage opens as it was before this change.
}

export function forgetLeftChoices(collageId: string): void {
  try {
    localStorage.removeItem(PREFIX + collageId);
  } catch {}
}

export function leftChoices(): LeftChoices[] {
  try {
    return Object.keys(localStorage).filter((key) => key.startsWith(PREFIX)).flatMap((key) => {
      const collageId = key.slice(PREFIX.length);
      try {
        const { format, changedAt, choices, photoNames, places, had } = JSON.parse(localStorage.getItem(key)!) as LeftChoices & { format: number };
        // A newer Quilto may read what this one can't.
        return format > NEWEST_FORMAT ? [] : [{ collageId, changedAt, choices, photoNames, places, had: Array.isArray(had) ? had : [] }];
      } catch {
        forgetLeftChoices(collageId);
        return [];
      }
    });
  } catch {
    return [];
  }
}
