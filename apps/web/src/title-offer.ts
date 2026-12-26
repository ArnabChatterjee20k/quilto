import type { CollageText } from "@quilto/engine";
import type { CollageChoices } from "./collage-choices.ts";
import type { PhotoDate } from "./date-worker.ts";
import { createPhotoDates } from "./photo-dates.ts";
import type { PhotoLibrary } from "./photo-library.ts";

export type OfferedTitle = Pick<CollageText, "words" | "font">;

/** Titles that say what a preset is for. Without words, it is the year of the photos. */
export const presetTitles: Readonly<Record<string, Pick<OfferedTitle, "font"> & Partial<OfferedTitle>>> = {
  birthday: { words: "Happy birthday", font: "pacifico" },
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

/** The title that a preset offered, while its words are still the same. `year` is the one that would be offered now. */
export function unchangedTitle(texts: readonly CollageText[], year: () => number | undefined): CollageText | undefined {
  return texts.find(({ words, titleAt }) => (titleAt || texts.length === 1) && (Object.values(presetTitles).some((title) => title.words === words) || (/^\d{4}$/.test(words) && words === `${year()}`)));
}

/** What the button does, each as one undo step. */
export interface TitleCommands {
  add(title: OfferedTitle): void;
  /** For the text with this id. */
  change(textId: string, title: Partial<OfferedTitle>): void;
}

/** The second press of a double click is not for what comes under the pointer. */
const DOUBLE_CLICK_MS = 500;

function ignorePresses(element: HTMLElement): void {
  element.inert = true;
  setTimeout(() => (element.inert = false), DOUBLE_CLICK_MS);
}

interface Offer {
  readonly title: OfferedTitle;
  /** The text that gets the words, or none for a new title. */
  readonly instead?: CollageText;
}

/**
 * A button beside the presets that adds a title for an occasion, or changes one that another preset offered. Trying presets never does so by itself.
 * `show` is for every change, and says whether the button has come or got other words. `onCome` runs when it comes later.
 */
export function createTitleOffer(library: PhotoLibrary, commands: TitleCommands, onCome: () => void): { show(choices: CollageChoices): boolean } {
  const button = document.querySelector<HTMLButtonElement>("#offered-title")!;
  const strip = document.querySelector<HTMLElement>("#preset-strip")!;
  const canvas = document.querySelector<HTMLElement>("#collage")!;
  const [verb, words] = [button.querySelector("span")!, button.querySelector("b")!];
  const dates = createPhotoDates(library.fileOf, () => {
    if (shown && show(shown)) onCome();
  });
  let shown: CollageChoices | undefined;
  let askedFor: readonly string[] | undefined;

  function yearOf(photoIds: readonly string[]): number | undefined {
    if (library.isImporting) {
      dates.stop(); // The import needs the files, too, and its photos can be of another year.
      askedFor = undefined;
      return undefined;
    }
    if (askedFor !== photoIds) dates.find((askedFor = photoIds));
    return dates.isReading ? undefined : yearOfMost(photoIds.map(dates.of));
  }

  function offerFor({ presetId, photoIds, texts }: CollageChoices): Offer | undefined {
    const preset = presetTitles[presetId ?? ""];
    if (!preset || photoIds.length === 0) return undefined;
    const instead = unchangedTitle(texts, () => yearOf(photoIds));
    if (texts.length > 0 && !instead) return undefined;
    const offered = preset.words ?? yearOf(photoIds)?.toString();
    return offered === undefined || offered === instead?.words ? undefined : { title: { ...preset, words: offered }, ...(instead && { instead }) };
  }

  function show(choices: CollageChoices): boolean {
    shown = choices;
    const offer = offerFor(choices);
    const [before, wasHidden] = [button.textContent, button.hidden];
    if (offer) {
      verb.textContent = offer.instead ? "Change title to " : "Add title: ";
      words.textContent = offer.instead ? `“${offer.title.words}”` : offer.title.words;
    }
    if (!offer && document.activeElement === button) canvas.focus({ preventScroll: true });
    if (offer && wasHidden) ignorePresses(button);
    button.hidden = !offer;
    return offer !== undefined && (wasHidden || button.textContent !== before);
  }

  button.addEventListener("click", () => {
    const offer = shown && offerFor(shown);
    if (!offer) return;
    const { title, instead } = offer;
    ignorePresses(strip);
    if (instead) {
      // A font of the person's own stays.
      const before = Object.values(presetTitles).find(({ words }) => words === instead.words) ?? presetTitles["year-in-review"]!;
      commands.change(instead.id, instead.font === before.font ? title : { words: title.words });
    } else commands.add(title);
    canvas.focus({ preventScroll: true }); // The button is gone, and typing changes the words.
  });
  return { show };
}
