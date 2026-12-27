import { canSpreadByDate, pageCountLimits, usualPageCount } from "@quilto/engine";
import { photoCountText } from "./photo-list.ts";
import { photoIdsOfAllPages } from "./collage-choices.ts";
import { setText } from "./set-text.ts";
import type { CollageChoices } from "./collage-choices.ts";
import type { Editing } from "./editing.ts";
import { pagesToFill, spreadByDate, withoutPage, withPagesFilled } from "./page-changes.ts";
import { choicesOfPage, openPageIndex, pageCount } from "./pages.ts";
import type { PhotoDates } from "./photo-dates.ts";
import { onOpenOrClose } from "./section-opening.ts";

/** From here on, photos are small on one page. */
export const MANY_PHOTOS = 40;

/** Several pages, as a choice in Size, and as a line below the collage when it has many photos. */
export interface PageSpreading {
  /** Call it after every change, and when dates or photos have come. */
  show(choices: CollageChoices): void;
  /** Photos were added. Says that they are small on one page, if they are. */
  offer(): void;
  /** Over as many pages as usual. */
  spread(): void;
  /** Until the person has dismissed it, also while the line is hidden for a layout in which small photos are the point. */
  readonly isOffering: boolean;
  /** What the line says, or nothing. */
  readonly offered: string | undefined;
}

/** `onSpread` runs after all photos have another place. */
export function createPageSpreading(editing: Editing, choicesNow: () => CollageChoices, dates: PhotoDates, isImporting: () => boolean, keepFocus: (change: () => void) => void, onSpread: () => void, announce: (text: string) => void): PageSpreading {
  const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
  const section = element<HTMLDetailsElement>("size-section");
  const part = element("pages");
  const slider = element<HTMLElementTagNameMap["ui-slider"]>("page-count");
  const plan = element("page-plan");
  const spreadButton = element<HTMLButtonElement>("spread-photos");
  const joinButton = element<HTMLButtonElement>("join-pages");
  const removeButton = element<HTMLButtonElement>("remove-page");
  const note = element("pages-note");
  const fillButton = element<HTMLButtonElement>("fill-pages");
  /** The photos come first, and what there is to say about them, so that there is one message at a time. The line keeps its room, or the collage would move. */
  const firstMessages = [element("skipped"), element("added-twice")];
  const seesMessages = new MutationObserver(() => show(editing.choices));
  for (const message of firstMessages) seesMessages.observe(message, { attributeFilter: ["hidden"] });
  /** Until the person chooses another number, it is the usual one. */
  let chosen: number | undefined;
  let hasAnswered = false;
  let isOffering = false;
  /** Waits for the dates. */
  let isSpreading = false;
  /** Before that, nobody has to wait for the dates of all photos. */
  let isInSight = false;
  new IntersectionObserver((entries) => {
    isInSight = entries.at(-1)!.isIntersecting;
    if (isInSight) show(editing.choices);
  }).observe(part);

  const takenAt = (photoId: string) => {
    const date = dates.of(photoId);
    return date && !date.isOfFile ? date.at : undefined; // Copying changes the dates of files.
  };
  const photosNow = () => photoIdsOfAllPages(editing.choices);
  const countNow = () => Math.min(photosNow().length, chosen ?? (pageCount(editing.choices) > 1 ? pageCount(editing.choices) : usualPageCount(photosNow().length)));

  function show(choices: CollageChoices): void {
    const photoCount = photosNow().length;
    showOffer(choices, photoCount);
    const toFill = pagesToFill(choices);
    if (toFill > 0) setText(fillButton, `Spread photos over ${toFill === pageCount(choices) ? "all " : ""}${toFill} pages`);
    if (fillButton.hidden !== (toFill === 0)) keepFocus(() => (fillButton.hidden = toFill === 0));
    if (!section.open) return;
    if (isInSight) dates.find(photosNow());
    const pages = pageCount(choices);
    part.hidden = photoCount < 2 && pages === 1;
    const [most, count] = [Math.min(pageCountLimits.max, photoCount), countNow()];
    slider.hidden = spreadButton.hidden = plan.hidden = photoCount < 2;
    if (slider.max !== most) slider.max = most;
    if (slider.value !== count) slider.value = count;
    const isByDate = canSpreadByDate(photosNow().map(takenAt));
    const hasOwn = Array.from({ length: pages }, (_, i) => choicesOfPage(choices, i)).some(({ texts, stickers }) => texts.length + stickers.length > 0);
    setText(plan, `${photoCountText(photoCount)}, ${count} pages ${dates.isReading ? "by date, reading dates…" : isByDate ? "by date" : "in the order they have now"}${pages > 1 ? `. All get the layout of this page${hasOwn ? ", and texts and stickers stay where they are" : ""}` : ""}`);
    setText(spreadButton, pages > 1 ? "Spread again" : `Spread over ${count} pages`);
    keepFocus(() => (joinButton.hidden = removeButton.hidden = pages === 1));
  }

  function showOffer({ layout, isFreeform, pages }: CollageChoices, photoCount: number): void {
    // In these, many small photos are the point.
    const isHelpful = isOffering && !hasAnswered && !pages && photoCount >= MANY_PHOTOS && !isFreeform && layout.kind !== "photomosaic" && layout.kind !== "shape";
    if (isHelpful) {
      setText(element("pages-note-text").firstElementChild!, `${photoCountText(photoCount)} are small`);
      setText(element("spread-many"), `Spread over ${usualPageCount(photoCount)} pages`);
    }
    const isWaiting = isImporting() || firstMessages.some(({ hidden }) => !hidden);
    if (note.hasAttribute("data-waits") !== isWaiting) keepFocus(() => note.toggleAttribute("data-waits", isWaiting));
    if (note.hidden === !isHelpful) return;
    keepFocus(() => {
      note.hidden = !isHelpful;
      document.body.toggleAttribute("data-offers-pages", isHelpful);
    });
  }

  async function findDates(): Promise<void> {
    isSpreading = true;
    dates.find(photosNow());
    if (dates.isReading) announce("Reading when the photos were taken");
    while (dates.isReading) await new Promise((resolve) => setTimeout(resolve, 50));
    isSpreading = false;
  }

  /** Fills the open page, which is empty. */
  async function fill(): Promise<void> {
    if (isSpreading) return;
    await findDates();
    const count = pagesToFill(editing.choices);
    if (count === 0) return; // Another page was opened meanwhile, or the photos were removed.
    editing.change("Spread over pages", withPagesFilled(choicesNow(), takenAt));
    chosen = undefined;
    onSpread();
    announce(count === pageCount(editing.choices) ? `The photos are on all ${count} pages now` : `The photos are on ${count} pages now. The pages that you arranged by hand stay as they were.`);
  }

  async function spread(count: number): Promise<void> {
    if (isSpreading) return;
    if (count > 1) {
      await findDates();
      if (photosNow().length < 2) return; // They were removed meanwhile.
    }
    editing.change(count > 1 ? "Spread over pages" : "All on one page", spreadByDate(choicesNow(), count, takenAt));
    chosen = undefined;
    onSpread();
    announce(count > 1 ? `The photos are on ${pageCount(editing.choices)} pages now. Page 1 is open.` : "All photos are on one page now");
  }

  slider.addEventListener("valuechange", ({ detail }) => {
    chosen = Number(detail.value);
    show(editing.choices);
  });
  onOpenOrClose(section, () => section.open && show(editing.choices));
  slider.disabled = spreadButton.disabled = false;
  spreadButton.addEventListener("click", () => void spread(countNow()));
  fillButton.addEventListener("click", () => void fill());
  joinButton.addEventListener("click", () => void spread(1));
  removeButton.addEventListener("click", () => {
    const { photoIds } = editing.choices;
    editing.change("Remove page", withoutPage(choicesNow(), openPageIndex(editing.choices)));
    onSpread();
    announce(photoIds.length > 0 ? "The page is gone. Its photos are on the page beside it." : "The page is gone");
  });
  element("spread-many").addEventListener("click", () => void spread(usualPageCount(photosNow().length)));
  element("dismiss-pages-note").addEventListener("click", () => {
    hasAnswered = true;
    show(editing.choices);
  });

  return {
    show,
    offer() {
      isOffering = true;
      show(editing.choices);
    },
    spread: () => void spread(usualPageCount(photosNow().length)),
    get isOffering() {
      return isOffering && !hasAnswered && photosNow().length >= MANY_PHOTOS;
    },
    get offered() {
      return note.hidden || note.hasAttribute("data-waits") ? undefined : `${note.firstElementChild!.textContent} You can spread them over ${usualPageCount(photosNow().length)} pages`;
    },
  };
}
