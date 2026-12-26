import { sortText } from "./sorting-out.ts";
import type { SortGroup } from "./sorting-out.ts";

const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;

export interface PhotosToSort {
  sortOut(): readonly SortGroup[];
  /** Another object after photos came or went. */
  readonly photoIds: readonly string[];
  look(groups: readonly SortGroup[]): void;
}

/** One quiet line after photos were added, when some of them are alike, blurry or very dark. */
export interface SortingNote {
  /** These were just added. Nothing is said about them yet. */
  add(photoIds: readonly string[]): void;
  /** Call it once photos are compared. */
  ask(): void;
  /** Call it in each frame. The line says what is true now, or goes. */
  follow(): void;
  /** The person has seen them. Only photos that come later bring the line back. */
  answer(): void;
  /** Another note that was there first covers it. */
  readonly isInSight: boolean;
}

/** `onShown` runs after it came or went. */
export function createSortingNote(photos: PhotosToSort, onShown: () => void, keepFocus: (change: () => void) => void, announce: (text: string) => void): SortingNote {
  const note = element("sorting-note"), text = element("sorting-note-text");
  /** Added in this visit, and not answered. Kept photos that were opened again aren't among them. */
  const added = new Set<string>();
  let shown: readonly SortGroup[] = [];
  let shownFor: object | undefined;

  function show(): void {
    shownFor = photos.photoIds;
    shown = added.size === 0 ? [] : photos.sortOut().filter(({ photoIds }) => photoIds.some((id) => added.has(id)));
    if (shown.length > 0) text.textContent = sortText(shown);
    if (note.hidden === (shown.length === 0)) return;
    keepFocus(() => (note.hidden = shown.length === 0));
    onShown();
  }

  function answer(): void {
    added.clear();
    show();
  }

  element("look-through").addEventListener("click", () => {
    show(); // Faces that were found since then can make another one the best.
    const groups = shown;
    answer();
    photos.look(groups);
  });
  element("dismiss-sorting-note").addEventListener("click", answer);

  return {
    add(photoIds) {
      for (const id of photoIds) added.add(id);
    },
    ask() {
      const before = note.hidden ? "" : text.textContent;
      show();
      if (!note.hidden && text.textContent !== before) announce(text.textContent!);
    },
    follow() {
      if (!note.hidden && shownFor !== photos.photoIds) show();
    },
    answer,
    get isInSight() {
      return note.checkVisibility();
    },
  };
}
