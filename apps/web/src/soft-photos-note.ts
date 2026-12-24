import type { PictureScale } from "./exporting.ts";

const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
const numbers = new Intl.NumberFormat("en");

/** Leads through the photos that are too small for the print, one after the other, also while the person changes them. */
export interface SoftPhotosNote {
  /** Picks the first one. The print is the one of this choice in Export. */
  start(choice: PictureScale): void;
  /** Call it when photos have another place, size or part to show. */
  follow(): void;
}

/** `find` gives the photos that are too small now, in the collage's order. */
export function createSoftPhotosNote(find: (choice: PictureScale) => readonly string[], pick: (photoId: string) => void, keepFocus: (change: () => void) => void): SoftPhotosNote {
  const note = element("soft-photos");
  const nextButton = element("next-soft-photo");
  let choice: PictureScale | undefined;
  let photoIds: readonly string[] = [];
  let shownId: string | undefined;
  let nextId: string | undefined;

  /** The first one that is still too small, from this place on and around. */
  function nextFrom(index: number, among: readonly string[]): string | undefined {
    const still = new Set(among);
    return [...photoIds.slice(index), ...photoIds.slice(0, index)].find((id) => still.has(id));
  }

  function showNext(): void {
    const id = nextId!;
    shownId = id;
    nextId = nextFrom(photoIds.indexOf(id) + 1, photoIds);
    showNote();
    pick(id);
  }

  function showNote(): void {
    const isLast = nextId === undefined || nextId === shownId;
    if (!isLast) nextButton.textContent = `Next small photo, ${numbers.format(photoIds.indexOf(nextId!) + 1)} of ${numbers.format(photoIds.length)}`;
    if (note.hidden !== isLast) keepFocus(() => (note.hidden = isLast));
  }

  function end(): void {
    choice = undefined;
    nextId = undefined;
    showNote();
  }

  nextButton.addEventListener("click", showNext);
  element("dismiss-soft-photos").addEventListener("click", end);

  return {
    start(chosen) {
      choice = chosen;
      photoIds = find(chosen);
      nextId = photoIds[0];
      if (nextId === undefined) end();
      else showNext();
    },
    follow() {
      if (choice === undefined) return;
      const found = find(choice);
      nextId = nextFrom(photoIds.indexOf(nextId!), found);
      photoIds = found;
      if (nextId === undefined) end();
      else showNote();
    },
  };
}
