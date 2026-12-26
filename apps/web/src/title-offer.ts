import type { CollageText } from "@quilto/engine";
import { INK, WHITE } from "./background-choices.ts";
import type { CollageChoices } from "./collage-choices.ts";
import type { PhotoDate } from "./date-worker.ts";
import { createPhotoDates } from "./photo-dates.ts";
import type { PhotoLibrary } from "./photo-library.ts";
import { SHADOW_OPACITY } from "./text-drawing.ts";

/** With colors only where those that suit the background by themselves are hard to read. */
export type OfferedTitle = Pick<CollageText, "words" | "font"> & Partial<Pick<CollageText, "color" | "backing">>;

/** Titles that say what a preset is for. Without words, it is the year of the photos. */
export const presetTitles: Readonly<Record<string, Pick<OfferedTitle, "font"> & Partial<OfferedTitle>>> = {
  birthday: { words: "Happy birthday", font: "pacifico", color: WHITE, backing: { kind: "shadow", color: [INK[0], INK[1], INK[2], SHADOW_OPACITY] } }, // On large dots.
  wedding: { words: "Our wedding", font: "cormorant-garamond" },
  travel: { words: "Travel", font: "courier-prime" },
  baby: { words: "Hello, baby", font: "shantell-sans" },
  holidays: { words: "Happy holidays", font: "fraunces" },
  "year-in-review": { font: "oswald" },
  garden: { words: "In the garden", font: "cormorant-garamond" },
  love: { words: "With love", font: "caveat" },
};

/** The year in which most photos were taken, and the later one of two. The dates of files don't count, because copying changes them. */
export function yearOfMost(dates: readonly (PhotoDate | null | undefined)[]): number | undefined {
  const counts = new Map<number, number>();
  for (const date of dates) {
    if (!date || date.isOfFile) continue;
    const year = new Date(date.at).getFullYear();
    counts.set(year, (counts.get(year) ?? 0) + 1);
  }
  return [...counts].sort(([year, count], [otherYear, otherCount]) => otherCount - count || otherYear - year)[0]?.[0];
}

/** A button beside the presets that adds a title for an occasion. Trying presets never adds one by itself. `show` is for every change, and says whether the button has come. `onCome` runs when it comes later. */
export function createTitleOffer(library: PhotoLibrary, add: (title: OfferedTitle) => void, onCome: () => void): { show(choices: CollageChoices): boolean } {
  const button = document.querySelector<HTMLButtonElement>("#offered-title")!;
  const words = button.querySelector("b")!;
  const dates = createPhotoDates(library.fileOf, () => {
    if (shown && show(shown)) onCome();
  });
  let shown: CollageChoices | undefined;
  let askedFor: readonly string[] | undefined;

  function titleFor({ presetId, photoIds, texts }: CollageChoices): OfferedTitle | undefined {
    const title = presetTitles[presetId ?? ""];
    if (!title || texts.length > 0 || photoIds.length === 0) return undefined;
    if (title.words) return { ...title, words: title.words };
    if (library.isImporting) return undefined; // Photos that are still to come can be of another year.
    if (askedFor !== photoIds) dates.find((askedFor = photoIds));
    if (dates.isReading) return undefined;
    const year = yearOfMost(photoIds.map(dates.of));
    return year === undefined ? undefined : { ...title, words: `${year}` };
  }

  function show(choices: CollageChoices): boolean {
    shown = choices;
    const title = titleFor(choices);
    if (title) {
      if (words.textContent !== title.words) words.textContent = title.words;
    }
    const hasCome = title !== undefined && button.hidden;
    button.hidden = !title;
    return hasCome;
  }

  button.addEventListener("click", () => {
    const title = shown && titleFor(shown);
    if (!title) return;
    add(title);
    document.querySelector<HTMLElement>("#collage")!.focus({ preventScroll: true }); // The button is gone, and typing changes the words.
  });
  return { show };
}
