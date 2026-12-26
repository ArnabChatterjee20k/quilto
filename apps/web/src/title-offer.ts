import type { CollageText } from "@quilto/engine";
import { shapeIn } from "./collage-choices.ts";
import type { CollageChoices } from "./collage-choices.ts";
import { createPhotoDates } from "./photo-dates.ts";
import type { PhotoLibrary } from "./photo-library.ts";
import { presetTitles, unchangedTitle, yearOfMost } from "./preset-titles.ts";
import type { OfferedTitle } from "./preset-titles.ts";
import { ignoreSecondTap } from "./second-tap.ts";

/** What the button does, each as one undo step. */
export interface TitleCommands {
  add(title: OfferedTitle): void;
  /** For the text with this id. */
  change(textId: string, title: Partial<OfferedTitle>): void;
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

  function offerFor(choices: CollageChoices): Offer | undefined {
    if (shapeIn(choices)?.form === "letters") return undefined; // The button for them is in the same place.
    const { presetId, photoIds, texts } = choices;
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
    if (offer && wasHidden) ignoreSecondTap(); // It can come under the pointer.
    button.hidden = !offer;
    return offer !== undefined && (wasHidden || button.textContent !== before);
  }

  button.addEventListener("click", () => {
    const offer = shown && offerFor(shown);
    if (!offer) return;
    const { title, instead } = offer;
    ignoreSecondTap(); // A preset comes under the pointer.
    if (instead) {
      // A font of the person's own stays.
      const before = Object.values(presetTitles).find(({ words }) => words === instead.words) ?? presetTitles["year-in-review"]!;
      commands.change(instead.id, instead.font === before.font ? title : { words: title.words });
    } else commands.add(title);
    canvas.focus({ preventScroll: true }); // The button is gone, and typing changes the words.
  });
  return { show };
}
