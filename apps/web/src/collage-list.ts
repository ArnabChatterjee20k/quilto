import type { OtherCollage } from "./keeping-worker.ts";

/** In `localStorage`, once the person has read where earlier collages are. */
const KNOWS_LIST = "knows-collage-list";

const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
const numbers = new Intl.NumberFormat("en");
const dayOf = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long" });
const dayAndYearOf = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric" });
const timeOf = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });

const COPY = " (copy)";

/** What pressing something in the list does. */
export interface CollageListActions {
  open(id: string): void;
  delete(collage: OtherCollage): void;
  copy(id: string, name: string): void;
  bringBack(id: string): void;
}

export interface CollageList {
  /** Holds a place for this many until the first `show`, so that nothing moves then. */
  expect(count: number): void;
  show(collages: readonly OtherCollage[]): void;
}

/** The kept collages on the start screen, without the one of this tab. */
export function createCollageList(actions: CollageListActions, announce: (text: string) => void): CollageList {
  const section = element("kept-collages");
  const list = section.querySelector("ul")!;
  let shown = "";
  let pictureUrls: string[] = [];

  function itemFor(collage: OtherCollage, canCopy: boolean): HTMLLIElement {
    const { id, isOpen, isDeleted, isCopying, isCopy, firstPhotos, picture } = collage;
    const { name, line } = describe(collage, new Date());
    const item = document.createElement("li");
    item.dataset.id = id;
    const canOpen = !isOpen && !isDeleted && !isCopying;
    const main = document.createElement(canOpen ? "button" : "div");
    main.className = "kept-collage";
    const pictures = document.createElement("span");
    pictures.className = picture ? "collage-picture" : "first-photos";
    pictures.append(...(picture ? [picture] : firstPhotos).map((photo) => {
      const image = new Image();
      image.alt = "";
      image.src = URL.createObjectURL(photo);
      pictureUrls.push(image.src);
      return image;
    }));
    const text = document.createElement("span");
    text.append(textIn("strong", name), textIn("span", isDeleted ? "Deleted" : isCopying ? "Copying…" : isOpen ? "Open in another tab" : line));
    if (isCopy) text.firstElementChild!.replaceChildren(textIn("span", name.slice(0, -COPY.length)), COPY); // Also when the name is cut off.
    text.lastElementChild!.className = "note";
    main.append(pictures, text);
    item.append(main);
    const copy = () => {
      const made = button("Make a copy", `Make a copy of ${name}, ${line}`, () => {
        if (!canCopy) return;
        announce(`Copying ${name}`);
        actions.copy(id, name);
      });
      if (!canCopy) made.ariaDisabled = "true"; // It can still have the focus.
      return made;
    };
    const buttons = document.createElement("div");
    if (canOpen) {
      (main as HTMLButtonElement).type = "button";
      main.addEventListener("click", () => actions.open(id));
      buttons.append(copy(), button("Delete", `Delete ${name}, ${line}`, () => {
        actions.delete(collage);
        announce(`${name} was deleted. Undo is there for 10 seconds.`);
      }));
      item.append(buttons);
    } else if (isCopying) {
      buttons.append(copy());
      item.append(buttons);
    } else if (isDeleted) item.append(button("Undo", `Undo deleting ${name}, ${line}`, () => {
      actions.bringBack(id);
      announce(`${name} is back`);
    }));
    return item;
  }

  function expect(count: number): void {
    if (shown || count === 0) return;
    section.hidden = false;
    explainOnce();
    list.replaceChildren(...Array.from({ length: count }, () => {
      const item = document.createElement("li");
      item.className = "coming";
      item.ariaHidden = "true";
      return item;
    }));
  }

  function show(collages: readonly OtherCollage[]): void {
    const now = JSON.stringify([new Date().toDateString(), ...collages.map(({ firstPhotos: _, picture, ...rest }) => ({ ...rest, hasPicture: picture !== undefined }))]);
    if (now === shown) return; // Nobody should lose a button that is about to be pressed.
    shown = now;
    const focused = document.activeElement;
    const pressed = focused?.textContent;
    const focusedId = focused?.closest<HTMLElement>("#kept-collages li")?.dataset.id;
    for (const url of pictureUrls) URL.revokeObjectURL(url);
    pictureUrls = [];
    list.replaceChildren(...collages.map((collage) => itemFor(collage, !collages.some(({ isCopying }) => isCopying))));
    section.hidden = collages.length === 0;
    if (collages.length > 0) explainOnce();
    if (focusedId === undefined) return;
    const sameItem = [...list.children].find((item) => (item as HTMLElement).dataset.id === focusedId);
    const buttons = [...(sameItem?.querySelectorAll("button") ?? [])];
    // Or the last button, because Delete and Undo take each other's place.
    (buttons.find(({ textContent }) => textContent === pressed) ?? buttons.at(-1) ?? document.querySelector<HTMLElement>("#empty .choices button")!).focus({ preventScroll: true });
  }

  return { expect, show };
}

function explainOnce(): void {
  try {
    if (localStorage.getItem(KNOWS_LIST)) return;
    localStorage.setItem(KNOWS_LIST, "yes");
  } catch {} // Turned off. Then it is said each time.
  element("kept-collages-hint").hidden = false;
}

/** It has no name of its own: its title or largest text, or else the day it was last changed. */
export function describe({ words, isCopy, photoCount, pageCount, changedAt }: Pick<OtherCollage, "words" | "isCopy" | "photoCount" | "pageCount" | "changedAt">, now: Date): { name: string; line: string } {
  const ownWords = words?.trim().replace(/\s+/g, " ");
  const photos = `${photoCount === 1 ? "1 photo" : `${numbers.format(photoCount)} photos`}${pageCount > 1 ? `, ${pageCount} pages` : ""}`;
  const copy = isCopy ? COPY : "";
  if (changedAt === 0) return { name: (ownWords || "Date unknown") + copy, line: ownWords ? `${photos}, date unknown` : photos };
  const changed = new Date(changedAt);
  const day = (changed.getFullYear() === now.getFullYear() ? dayOf : dayAndYearOf).format(changed);
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  const when = changed.toDateString() === now.toDateString() ? "today " : changed.toDateString() === yesterday.toDateString() ? "yesterday " : ownWords ? `${day}, ` : "";
  return { name: (ownWords || day) + copy, line: `${photos}, ${when}${timeOf.format(changed)}` };
}

function button(text: string, label: string, onClick: () => void): HTMLButtonElement {
  const made = textIn("button", text);
  made.type = "button";
  made.className = "quiet accent";
  made.ariaLabel = label;
  made.addEventListener("click", onClick);
  return made;
}

function textIn<K extends "strong" | "span" | "button">(tag: K, text: string): HTMLElementTagNameMap[K] {
  const made = document.createElement(tag);
  made.textContent = text;
  return made;
}
