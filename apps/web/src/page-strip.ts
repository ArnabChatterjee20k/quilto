import { isSame } from "@quilto/engine";
import { pageAmongOf } from "./background-across.ts";
import { edgesOf, hasOthers, hangsOver, hasEdges } from "./page-edges.ts";
import { writeOnButton } from "./button-words.ts";
import { photoCountText } from "./photo-list.ts";
import { setText } from "./set-text.ts";
import type { CollageChoices } from "./collage-choices.ts";
import type { Editing } from "./editing.ts";
import { withPageMoved, withPhotoOnPage, withPhotoOver } from "./page-changes.ts";
import { choicesOfPage, MOST_PAGES, openPageIndex, pageCount } from "./pages.ts";

/** The undo step. */
export const KEEP_ON_PAGE = "Keep photo on its page";
/** So long without a change before a picture is drawn again. */
const PAUSE_MS = 400;
/** A finger that stays so long takes the page along. Before that, it scrolls the strip. */
const HOLD_MS = 350;
/** More are kept only when there are more pages. */
const MOST_PICTURES = 60;
/** So near to the edge of the strip, a page that is carried scrolls it, by so many pixels each millisecond. */
const EDGE = 36;
const EDGE_SPEED = 0.4;
/** With a mouse, a page moves along after so many pixels. */
const DRAG_DISTANCE = 5;

/** The pages as small pictures below the collage, with two pages or more. */
export interface PageStrip {
  /** Call it after every change, and when photos have come. */
  show(choices: CollageChoices): void;
  /** Photos look different, though nothing was chosen: faces were found, or photos were matched. */
  noteLooks(): void;
  /** The picked photo can move to another page. */
  showPicked(photoId: string | undefined): void;
}

interface ShownPictures {
  /** The page as a small file. Undefined when it can't be drawn now. */
  draw(page: CollageChoices): Promise<Blob | undefined>;
  /** Whether the photos of this page are there. */
  isReady(page: CollageChoices): boolean;
  /** What a page looks like by, beside what was chosen for it: the same objects until that is different. */
  looksOf(page: CollageChoices): readonly unknown[];
  /** How much of each page the photo takes when it goes over to the next one. */
  shareOf(photoId: string): number;
  /** The page of the photo whose face would be cut if this one goes on. */
  pageOfCutFace(photoId: string): number | undefined;
  /** The pages after which an edge cuts a face, from 1. */
  pagesBeforeCutFaces(): readonly number[];
  /** Width by height. */
  readonly shape: number;
  readonly isInUse: boolean;
}

/** Everything in it counts, so that nothing is forgotten. What is the same object is the same, only `usuals` are made anew for each page. */
const isSamePage = (one: CollageChoices, other: CollageChoices) => (Object.keys(one) as (keyof CollageChoices)[]).every((key) => key === "edges" || key === "pageAmong" || key === "fromBeside" || one[key] === other[key] || (key === "usuals" && isSame(one[key], other[key])))
  && isSame(edgesOf(one), edgesOf(other)) && isSame(pageAmongOf(one), pageAmongOf(other)) && isSame(one.fromBeside, other.fromBeside);

/** `choicesNow` has the choices with everything that a page needs when it isn't open any more. */
export function createPageStrip(editing: Editing, choicesNow: () => CollageChoices, pictures: ShownPictures, openPage: (index: number) => void, addPage: () => void, removePage: (index: number) => void, announce: (text: string) => void): PageStrip {
  const strip = document.querySelector<HTMLElement>("#page-strip")!;
  const list = strip.querySelector("ol")!;
  const addButton = strip.querySelector<HTMLButtonElement>("#add-page")!;
  const continueButton = document.querySelector<HTMLButtonElement>("#continue-photo")!;
  const continueHint = document.querySelector<HTMLElement>("#continue-hint")!;
  const moveButton = document.querySelector<HTMLButtonElement>("#move-to-page")!;
  /** Beside the canvas, one below the other. As in style.css. */
  const isUpright = matchMedia("(height <= 520px)");
  /** There the buttons come after the last page and scroll with it. As in style.css. */
  const scrollsAll = matchMedia("(width < 600px), (height <= 520px)");
  const scroller = () => (scrollsAll.matches ? strip : list);
  const removeButton = strip.querySelector<HTMLButtonElement>("#remove-page")!;
  const saveButton = strip.querySelector<HTMLButtonElement>("#save-all-pages")!;
  const chooseHint = strip.querySelector<HTMLElement>("#choose-hint")!;
  const along = ({ clientX, clientY }: PointerEvent) => (isUpright.matches ? clientY : clientX);
  const scrolled = () => (isUpright.matches ? scroller().scrollTop : scroller().scrollLeft);
  new ResizeObserver(() => scrollToOpen()).observe(list); // Also when it shows for the first time, and when the pages are beside or below each other now.
  let picked: string | undefined;
  /** The next page that is pressed gets the picked photo. */
  let isChoosing = false;
  /** By the list of photos, which a page keeps when it opens, closes or moves. The last ones, so that Undo has them at once. */
  const drawn = new Map<readonly string[], { readonly page: CollageChoices; readonly looks: readonly unknown[]; readonly url: string }>();
  let shown: CollageChoices | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let isDrawing = false;
  /** As `pagesBeforeCutFaces` had them the last time that nothing moved. */
  let beforeCuts: readonly number[] = [];
  let drag: { readonly item: HTMLElement; readonly from: number; readonly startAt: number; readonly scrolledAt: number; readonly mostScrolled: number; at: number; to: number; isMoving: boolean; hold?: ReturnType<typeof setTimeout> | undefined } | undefined;
  /** The click that ends a drag opens nothing. */
  let hasJustMoved = false;

  const pagesNow = () => Array.from({ length: pageCount(editing.choices) }, (_, i) => choicesOfPage(editing.choices, i));

  function show(choices: CollageChoices): void {
    const count = pageCount(choices);
    document.body.toggleAttribute("data-pages", count > 1);
    strip.hidden = count === 1;
    showMove();
    if (count === 1) {
      shown = undefined;
      return;
    }
    if (choices !== shown) {
      shown = choices;
      showItems();
      showContinue();
    }
    drawSoon();
  }

  function showItems(): void {
    const pages = pagesNow();
    const open = openPageIndex(editing.choices);
    strip.style.setProperty("--shape", `${pictures.shape}`);
    while (list.children.length > pages.length) list.lastElementChild!.remove();
    while (list.children.length < pages.length) list.append(createItem());
    pages.forEach((page, i) => {
      const button = list.children[i]!.querySelector("button")!;
      const isOpen = i === open;
      const wasOpen = button.ariaCurrent === "page";
      button.ariaCurrent = isOpen ? "page" : null;
      button.tabIndex = isOpen ? 0 : -1;
      const others = [i, i + 1].filter((before) => beforeCuts.includes(before)).map((before) => (before === i ? i : i + 2));
      button.toggleAttribute("data-cuts-face", others.length > 0);
      button.ariaLabel = `Page ${i + 1} of ${pages.length}, ${page.photoIds.length === 0 ? "no photos yet" : photoCountText(page.photoIds.length)}${others.length > 0 ? `, the edge to page ${others.join(" and page ")} cuts a face` : ""}`;
      setText(button.querySelector("span")!, `${i + 1}`);
      showPicture(button, page);
      if (isOpen && !wasOpen) scrollToOpen();
    });
    addButton.disabled = pages.length >= MOST_PAGES;
    setText(removeButton.firstElementChild!, `Remove page ${open + 1}`);
  }

  const scrollToOpen = () => list.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest", inline: "nearest" });

  function createItem(): HTMLElement {
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    const image = new Image();
    image.alt = "";
    image.draggable = false;
    button.append(image, document.createElement("span"));
    item.append(button);
    return item;
  }

  function showPicture(button: HTMLElement, page: CollageChoices): void {
    const image = button.querySelector("img")!;
    const url = drawn.get(page.photoIds)?.url;
    image.hidden = !url;
    if (url && image.src !== url) image.src = url;
  }

  /** A size counts for all pages, so choosing one can cut a face between two that aren't open. */
  function markCutFaces(): void {
    const next = pictures.pagesBeforeCutFaces();
    if (isSame(next, beforeCuts)) return;
    beforeCuts = next;
    showItems();
  }

  function drawSoon(delay = PAUSE_MS): void {
    clearTimeout(timer);
    timer = setTimeout(() => void drawNext(), delay);
  }

  /** By their photos, as in `drawn`. Something of them can't be loaded now. They wait behind the others. */
  const failed = new WeakSet<readonly string[]>();

  /** One at a time. First those without a picture, then the open one, because that is the one that changes. */
  async function drawNext(): Promise<void> {
    if (isDrawing || strip.hidden) return;
    if (!pictures.isInUse && !editing.history.gesture) markCutFaces();
    const pages = pagesNow();
    const isDue = (page: CollageChoices) => {
      const before = drawn.get(page.photoIds);
      return !before || !isSamePage(before.page, page) || pictures.looksOf(page).some((look, i) => look !== before.looks[i]);
    };
    const open = pages[openPageIndex(editing.choices)]!;
    const allDue = [open, ...pages].filter((each) => isDue(each) && pictures.isReady(each));
    const others = allDue.filter(({ photoIds }) => !failed.has(photoIds));
    const due = others.length > 0 ? others : allDue;
    const page = due.find(({ photoIds }) => !drawn.has(photoIds)) ?? due[0];
    if (!page) return;
    if (pictures.isInUse || editing.history.gesture) return drawSoon();
    isDrawing = true;
    const looks = pictures.looksOf(page);
    const picture = await pictures.draw(page).catch(() => undefined);
    isDrawing = false;
    if (!picture) {
      failed.add(page.photoIds);
      return drawSoon(others.length > 1 ? PAUSE_MS : PAUSE_MS * 5);
    }
    failed.delete(page.photoIds);
    const url = URL.createObjectURL(picture);
    const before = drawn.get(page.photoIds);
    drawn.delete(page.photoIds);
    drawn.set(page.photoIds, { page, looks, url });
    const inUse = new Set(pagesNow().map(({ photoIds }) => photoIds));
    for (const [photoIds, old] of drawn) {
      if (drawn.size <= MOST_PICTURES) break;
      if (inUse.has(photoIds)) continue;
      drawn.delete(photoIds);
      URL.revokeObjectURL(old.url);
    }
    pagesNow().forEach((each, i) => each.photoIds === page.photoIds && list.children[i] && showPicture(list.children[i]!.querySelector("button")!, each));
    if (before) URL.revokeObjectURL(before.url);
    drawSoon(0);
  }

  const indexOf = (target: EventTarget | null) => {
    const item = (target as Element).closest?.("li");
    return item ? [...list.children].indexOf(item) : -1;
  };

  function move(from: number, to: number): void {
    if (from === to || to < 0 || to >= pageCount(editing.choices)) return;
    editing.change("Move page", withPageMoved(choicesNow(), from, to));
    announce(`Page ${from + 1} is page ${to + 1} now`);
  }

  list.addEventListener("click", ({ target }) => {
    const index = indexOf(target);
    if (index >= 0 && !hasJustMoved) (isChoosing ? putPhotoOn : openPage)(index);
    hasJustMoved = false;
  });
  addButton.addEventListener("click", addPage);
  removeButton.addEventListener("click", () => removePage(openPageIndex(editing.choices)));
  continueButton.addEventListener("click", () => {
    const { goesOver } = editing.choices;
    const isOver = goesOver?.photoId === picked;
    editing.change(isOver ? KEEP_ON_PAGE : "Continue photo on next page", withPhotoOver(choicesNow(), isOver ? null : { photoId: picked!, share: pictures.shareOf(picked!) }));
    announce(isOver ? "The photo is on its page only" : `The photo goes on on page ${openPageIndex(editing.choices) + 2}`);
    showContinue();
  });

  const reasonOfFace = (page: number | undefined) => page === undefined ? "" : page === openPageIndex(editing.choices) ? "A face would be cut in this photo" : `A face would be cut in the photo that goes on from page ${page + 1}`;

  const showMove = () => (moveButton.hidden = !picked || !editing.choices.pages);

  function showContinue(): void {
    const { choices } = editing;
    const next = choices.pages?.after[0];
    const isPossible = Boolean(picked && next && !isChoosing); // The pages need the room then.
    const reason = !isPossible || !next ? "" : choices.collageFrame ? "Photos don’t go on to the next page with a collage frame"
      : hangsOver(choices, picked!) ? next.isFreeform && next.arrangement ? "" : "Photos go on when the next page is in Freeform too"
      : !hasEdges(choices) ? "Photos go on to the next page with rows, columns and grids" : !hasOthers(choices, picked) ? "Photos go on to the next page when this one has others too" : !hasOthers(next, next.goesOver?.photoId) ? "Photos go on when the next page has some of its own" : !hasEdges(next) ? "Photos go on when the next page has rows, columns or a grid"
      : choices.goesOver?.photoId !== picked ? reasonOfFace(pictures.pageOfCutFace(picked!)) : "";
    continueButton.hidden = !isPossible || reason !== "";
    continueHint.hidden = reason === "";
    setText(continueHint, reason);
    continueButton.ariaPressed = `${choices.goesOver?.photoId === picked}`;
  }

  moveButton.addEventListener("click", () => {
    choose(!isChoosing);
    if (!isChoosing) return;
    announce("Choose the page for this photo");
    if (moveButton.matches(":focus-visible")) list.querySelector<HTMLElement>("[aria-current]")!.focus();
  });

  function choose(isOn: boolean): void {
    isChoosing = isOn;
    strip.toggleAttribute("data-choosing", isOn);
    moveButton.ariaPressed = `${isOn}`;
    showContinue();
    writeOnButton(moveButton, isOn ? "To which page?" : "To another page…");
    chooseHint.hidden = !isOn || strip.contains(moveButton);
  }

  function putPhotoOn(index: number): void {
    const photoId = picked!;
    choose(false);
    if (index === openPageIndex(editing.choices)) return;
    editing.change("Move photo to another page", withPhotoOnPage(choicesNow(), photoId, index));
    announce(`The photo is on page ${index + 1} now`);
  }
  list.addEventListener("keydown", (event) => {
    const index = indexOf(event.target);
    if (index >= 0 && (event.key === "Delete" || event.key === "Backspace") && !isChoosing) {
      event.preventDefault();
      event.stopPropagation();
      removePage(index);
      list.querySelector<HTMLElement>("[aria-current]")?.focus();
      return;
    }
    const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
    if (index < 0 || !step || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    event.stopPropagation();
    const next = Math.min(list.children.length - 1, Math.max(0, index + step));
    if (event.shiftKey) move(index, next);
    list.children[next]!.querySelector("button")!.focus();
  });

  list.addEventListener("pointerdown", (event) => {
    hasJustMoved = false;
    const index = indexOf(event.target);
    if (index < 0 || !event.isPrimary || event.button !== 0) return;
    drag = { item: list.children[index] as HTMLElement, from: index, to: index, startAt: along(event), scrolledAt: scrolled(), mostScrolled: isUpright.matches ? scroller().scrollHeight - scroller().clientHeight : scroller().scrollWidth - scroller().clientWidth, at: along(event), isMoving: false };
    if (event.pointerType !== "mouse") drag.hold = setTimeout(startMoving, HOLD_MS);
  });
  addEventListener("pointermove", (event) => {
    if (!drag || !event.isPrimary) return;
    drag.at = along(event);
    const moved = drag.at - drag.startAt;
    if (!drag.isMoving) {
      if (Math.abs(moved) < DRAG_DISTANCE) return;
      if (event.pointerType !== "mouse") return stopDrag(); // It scrolls.
      startMoving();
    }
    carry(moved);
  });
  addEventListener("pointerup", () => {
    if (!drag) return;
    const { from, to, isMoving } = drag;
    stopDrag();
    if (!isMoving) return;
    hasJustMoved = true;
    setTimeout(() => (hasJustMoved = false)); // There is no click when it ended elsewhere.
    move(from, to);
  });
  addEventListener("pointercancel", stopDrag);
  addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !(drag?.isMoving || isChoosing)) return;
    event.stopPropagation();
    stopDrag();
    choose(false);
  }, { capture: true });
  // Else the browser would take over a finger that carries a page.
  list.addEventListener("touchmove", (event) => drag?.isMoving && event.cancelable && event.preventDefault(), { passive: false });
  list.addEventListener("contextmenu", (event) => event.preventDefault()); // It comes with holding.

  function startMoving(): void {
    drag!.isMoving = true;
    drag!.item.setAttribute("data-carried", "");
    navigator.vibrate?.(10);
    scrollAtEdge(performance.now());
  }

  /** While a page is held at the edge of the strip, those further along come. */
  function scrollAtEdge(before: number): void {
    requestAnimationFrame((now) => {
      if (!drag?.isMoving) return;
      const { left, top, right, bottom } = scroller().getBoundingClientRect();
      const [start, end] = isUpright.matches ? [top, bottom] : [left, right];
      const way = drag.at < start + EDGE ? -1 : drag.at > end - EDGE ? 1 : 0;
      const next = Math.min(drag.mostScrolled, Math.max(0, scrolled() + way * EDGE_SPEED * Math.min(50, now - before)));
      if (way !== 0 && next !== scrolled()) {
        scroller()[isUpright.matches ? "scrollTop" : "scrollLeft"] = next;
        carry(drag.at - drag.startAt);
      }
      scrollAtEdge(now);
    });
  }

  /** The others make room. */
  function carry(byPointer: number): void {
    const items = [...list.children] as HTMLElement[];
    const { from, item } = drag!;
    const start = isUpright.matches ? "offsetTop" : "offsetLeft";
    const step = items[1]![start] - items[0]![start];
    const moved = byPointer + scrolled() - drag!.scrolledAt;
    const shift = (by: number) => (isUpright.matches ? `0 ${by}px` : `${by}px`);
    drag!.to = Math.min(items.length - 1, Math.max(0, from + Math.round(moved / step)));
    items.forEach((other, i) => {
      const gives = i > from && i <= drag!.to ? -1 : i < from && i >= drag!.to ? 1 : 0;
      other.style.translate = other === item ? shift(moved) : gives ? shift(gives * step) : "";
    });
  }

  function stopDrag(): void {
    if (!drag) return;
    clearTimeout(drag.hold);
    drag.item.removeAttribute("data-carried");
    for (const item of list.children) (item as HTMLElement).style.translate = "";
    drag = undefined;
  }

  return {
    show,
    noteLooks() {
      drawSoon();
      showContinue(); // Faces can have been found.
    },
    showPicked(photoId) {
      if (photoId === picked) return;
      picked = photoId;
      choose(false);
      showMove();
      showContinue();
      addButton.hidden = removeButton.hidden = saveButton.hidden = picked !== undefined; // They would be beside those for the photo.
      scrollToOpen(); // There can be less room now.
    },
  };
}
