import { sortText } from "./sorting-out.ts";
import type { SortGroup } from "./sorting-out.ts";

const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;

export interface PhotosToSort {
  sortOut(): readonly SortGroup[];
  /** Another object after photos came or went. */
  readonly photoIds: readonly string[];
  look(groups: readonly SortGroup[]): void;
  /** Whether faces are still to be looked for in one of them. They say which photo is the best. */
  areFacesToCome(photoIds: readonly string[]): boolean;
  findFacesSooner(photoIds: readonly string[]): void;
}

/** Finding faces can take long, or never end. The line comes after so long anyway. */
const LONGEST_WAIT_MS = 15_000;

/** One quiet line after photos were added, when some of them are alike, blurry or very dark. */
export interface SortingNote {
  /** These were just added. Nothing is said about them yet. */
  add(photoIds: readonly string[]): void;
  /** Call it once photos are compared. The line can wait for faces then. */
  ask(): void;
  /** Call it when faces were looked for in a photo. */
  noteFaces(): void;
  /** Call it in each frame. The line says what is true now, or goes. */
  follow(): void;
  /** The person has seen them. Only photos that come later bring the line back. */
  answer(): void;
  /** It is in sight or about to come. Another note that was there first can cover it. */
  readonly goesFirst: boolean;
}

/** `onShown` runs after it came or went. */
export function createSortingNote(photos: PhotosToSort, onShown: () => void, keepFocus: (change: () => void) => void, announce: (text: string) => void): SortingNote {
  const note = element("sorting-note"), text = element("sorting-note-text");
  /** Added in this visit, and not answered. Kept photos that were opened again aren't among them. */
  const added = new Set<string>();
  let shown: readonly SortGroup[] = [];
  let shownFor: object | undefined;
  let faceWait: ReturnType<typeof setTimeout> | undefined;
  /** The photos that it waits for. */
  let awaitedIds: readonly string[] = [];

  const groupsToShow = () => (added.size === 0 ? [] : photos.sortOut().filter(({ photoIds }) => photoIds.some((id) => added.has(id))));

  function tell(): void {
    const wasAwaited = faceWait !== undefined;
    clearTimeout(faceWait);
    faceWait = undefined;
    const before = note.hidden ? "" : text.textContent;
    show();
    if (!note.hidden && text.textContent !== before) announce(text.textContent!);
    if (wasAwaited && note.hidden) onShown(); // Nothing goes first any more.
  }

  function show(): void {
    shownFor = photos.photoIds;
    shown = groupsToShow();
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
      awaitedIds = groupsToShow().flatMap(({ kind, photoIds }) => (kind === "alike" ? photoIds : []));
      if (!photos.areFacesToCome(awaitedIds)) return tell();
      photos.findFacesSooner(awaitedIds);
      faceWait ??= setTimeout(tell, LONGEST_WAIT_MS);
    },
    noteFaces() {
      if (faceWait !== undefined && !photos.areFacesToCome(awaitedIds)) tell();
    },
    follow() {
      if (!note.hidden && shownFor !== photos.photoIds) show();
    },
    answer,
    get goesFirst() {
      return faceWait !== undefined || note.checkVisibility();
    },
  };
}
