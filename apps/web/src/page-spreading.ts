import { canSpreadByDate, usualPageCount } from "@quilto/engine";
import { photoCountText } from "./photo-list.ts";
import { photoIdsOfAllPages } from "./collage-choices.ts";
import { setText } from "./set-text.ts";
import type { CollageChoices } from "./collage-choices.ts";
import type { Editing } from "./editing.ts";
import { arePagesArranged, canHaveMorePages, pagesToFill, spreadByDate, withOnePage, withoutPage, withPageLess, withPageMore, withPagesFilled, withSeveralPages } from "./page-changes.ts";
import { choicesOfPage, openPageIndex, pageCount, pagesOf } from "./pages.ts";
import type { KeptPlaces } from "./kept-collage.ts";
import type { PhotoDates } from "./photo-dates.ts";
import { onOpenOrClose } from "./section-opening.ts";

/** From here on, photos are small on one page. */
export const MANY_PHOTOS = 40;

/** One page or several, as a switch, and as a line below the collage when it has many photos. */
export interface PageSpreading {
  /** Call it after every change, and when dates or photos have come. */
  show(choices: CollageChoices): void;
  /** Photos were added. Says that they are small on one page, if they are. */
  offer(): void;
  /** On several pages: those that were there, or as many as usual. */
  spread(): void;
  /** Counted from 0. Its photos go to the pages beside it. */
  removePage(index: number): void;
  /** Until the person has dismissed it, also while the line is hidden for a layout in which small photos are the point. */
  readonly isOffering: boolean;
  /** What the line says, or nothing. */
  readonly offered: string | undefined;
}

const SORT = "Sort pages";
const pagesText = (count: number) => (count === 1 ? "One page" : `${count} pages`);

/** `onSpread` runs after all photos have another place. */
export function createPageSpreading(editing: Editing, choicesNow: () => CollageChoices, dates: PhotoDates, isImporting: () => boolean, keepFocus: (change: () => void) => void, onSpread: () => void, placesNow: () => KeptPlaces | undefined, onRemoved: (text: string) => void, announce: (text: string) => void): PageSpreading {
  const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
  const section = element<HTMLDetailsElement>("pages-section");
  const switcher = element<HTMLElementTagNameMap["ui-segmented-control"]>("pages-switch");
  const number = element("page-number");
  const plan = element("page-plan");
  const [fewerButton, moreButton, sortButton] = ["fewer-pages", "more-pages", "sort-pages"].map((id) => element<HTMLButtonElement>(id)) as [HTMLButtonElement, HTMLButtonElement, HTMLButtonElement];
  const showButtons = document.querySelectorAll(".shows-pages");
  const note = element("pages-note");
  const fillButton = element<HTMLButtonElement>("fill-pages");
  /** The photos come first, and what there is to say about them, so that there is one message at a time. The line keeps its room, or the collage would move. */
  const firstMessages = [element("skipped"), element("added-twice")];
  const seesMessages = new MutationObserver(() => show(editing.choices));
  for (const message of firstMessages) seesMessages.observe(message, { attributeFilter: ["hidden"] });
  let hasAnswered = false;
  let isOffering = false;
  /** Waits for the dates. */
  let isSpreading = false;
  /** Before that, nobody has to wait for the dates of all photos. */
  let isInSight = false;
  new IntersectionObserver((entries) => {
    isInSight = entries.at(-1)!.isIntersecting;
    if (isInSight) show(editing.choices);
  }).observe(section);

  const takenAt = (photoId: string) => {
    const date = dates.of(photoId);
    return date && !date.isOfFile ? date.at : undefined; // Copying changes the dates of files.
  };
  const photosNow = () => photoIdsOfAllPages(editing.choices);
  function show(choices: CollageChoices): void {
    const photoCount = photosNow().length;
    showOffer(choices, photoCount);
    const toFill = pagesToFill(choices);
    if (toFill > 0) setText(fillButton, `Spread photos over ${toFill === pageCount(choices) ? "all " : ""}${toFill} pages`);
    if (fillButton.hidden !== (toFill === 0)) keepFocus(() => (fillButton.hidden = toFill === 0));
    setText(element("pages-summary"), pagesText(pageCount(choices)));
    for (const button of showButtons) setText(button, pagesText(pageCount(choices)));
    if (!section.open) return;
    // Before pages are switched on, nothing says anything about dates.
    const pages = pageCount(choices);
    if (isInSight && pages > 1) dates.find(photosNow());
    switcher.disabled = photoCount === 0; // Before its value, which it doesn't take while it is disabled.
    if (switcher.value !== (pages > 1 ? "several" : "one")) switcher.value = pages > 1 ? "several" : "one";
    const isArranged = pages > 1 && !dates.isReading && arePagesArranged(choices, takenAt);
    const isByDate = canSpreadByDate(photosNow().map(takenAt));
    setText(element("page-count").firstElementChild!, `${pages}`);
    setText(plan, `${photoCountText(photoCount)}, ${dates.isReading ? "reading their dates…" : isArranged ? "arranged by you" : isByDate ? "by date" : "in the order they had"}`);
    keepFocus(() => {
      element("pages-hint").hidden = pages > 1;
      number.hidden = plan.hidden = pages === 1;
      sortButton.hidden = !isArranged || photoCount < 2;
      fewerButton.disabled = pages < 3;
      moreButton.disabled = pages > 1 && !canHaveMorePages(choices);
    });
    setText(sortButton, isByDate ? "Sort by date again" : "Share out photos again");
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
    onSpread();
    announce(count === pageCount(editing.choices) ? `The photos are on all ${count} pages now` : `The photos are on ${count} pages now. The pages that you arranged by hand stay as they were.`);
  }

  /** The pages that were there, or as many as usual. */
  async function switchToSeveral(): Promise<void> {
    if (isSpreading || editing.choices.pages) return;
    const isBack = editing.choices.aside !== null;
    if (editing.choices.photoIds.length > 1) await findDates();
    if (editing.choices.pages || photosNow().length === 0) return show(editing.choices); // Something else was done meanwhile.
    editing.change("Several pages", withSeveralPages(choicesNow(), usualPageCount(photosNow().length), takenAt, placesNow()));
    if (!isBack) onSpread();
    announce(`${pagesText(pageCount(editing.choices))} now. Page 1 is open.`);
  }

  function switchToOne(): void {
    const isBack = editing.choices.aside !== null;
    editing.change("One page", withOnePage(choicesNow(), placesNow()));
    if (!isBack) onSpread();
    announce("One page now, with all photos");
  }

  async function changeNumber(label: string, change: (choices: CollageChoices) => CollageChoices): Promise<void> {
    if (isSpreading) return;
    await findDates();
    const { choices } = editing;
    if (!choices.pages) return;
    const before = pagesOf(choices).map(({ photoIds }) => photoIds);
    const next = change(choicesNow());
    if (pageCount(next) === before.length && label !== SORT) return;
    editing.change(label, next);
    if (!before.includes(editing.choices.photoIds)) onSpread(); // The open page has other photos.
    announce(`${pagesText(pageCount(editing.choices))} now`);
  }

  switcher.addEventListener("valuechange", ({ detail }) => {
    if ((detail.value === "several") === (editing.choices.pages !== null)) return;
    if (detail.value === "several") void switchToSeveral();
    else switchToOne();
  });
  onOpenOrClose(section, () => section.open && show(editing.choices));
  fillButton.addEventListener("click", () => void fill());
  moreButton.addEventListener("click", () => void changeNumber("More pages", (choices) => withPageMore(choices, takenAt)));
  fewerButton.addEventListener("click", () => void changeNumber("Fewer pages", (choices) => withPageLess(choices, takenAt)));
  sortButton.addEventListener("click", () => void changeNumber(SORT, (choices) => spreadByDate(choices, pageCount(choices), takenAt)));
  element("spread-many").addEventListener("click", () => void switchToSeveral());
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
    spread: () => void switchToSeveral(),
    removePage(index) {
      const count = choicesOfPage(editing.choices, index).photoIds.length;
      const pages = pageCount(editing.choices);
      if (pages === 1) return;
      const isOpen = index === openPageIndex(editing.choices);
      const heirs = [index > 0, index < pages - 1 && (index === 0 || count > 1)].flatMap((isHeir, i) => (isHeir ? [index + i] : [])); // Those behind it move up.
      editing.change("Remove page", withoutPage(choicesNow(), index, takenAt));
      if (isOpen) onSpread();
      const where = pages === 2 ? "the page that is left" : heirs.length > 1 ? `pages ${heirs.join(" and ")}` : `page ${heirs[0]}`;
      const text = `Page ${index + 1} is gone.${count === 0 ? "" : ` Its ${count === 1 ? "photo is" : `${photoCountText(count)} are`} on ${where} now.`}`;
      onRemoved(text);
      announce(text);
    },
    get isOffering() {
      return isOffering && !hasAnswered && photosNow().length >= MANY_PHOTOS;
    },
    get offered() {
      return note.hidden || note.hasAttribute("data-waits") ? undefined : `${note.firstElementChild!.textContent} You can spread them over ${usualPageCount(photosNow().length)} pages`;
    },
  };
}
