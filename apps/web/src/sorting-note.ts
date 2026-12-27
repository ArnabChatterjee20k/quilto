import { sortText } from "./sorting-out.ts";
import type { SortGroup } from "./sorting-out.ts";
import { isShown } from "./shown.ts";

const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;

export interface PhotosToSort {
  sortOut(): readonly SortGroup[];
  /** Another one after photos of any page came, went or were moved, or the person did something with one. */
  readonly state: string;
  look(groups: readonly SortGroup[]): void;
  /** Whether the person did something with it, so that it stays. */
  isChosen(photoId: string): boolean;
  /** Whether faces are still to be looked for in one of them. They say which photo is the best. */
  areFacesToCome(photoIds: readonly string[]): boolean;
  findFacesSooner(photoIds: readonly string[]): void;
  /** Something was said a moment ago, or is still in sight or underway. This line is never as urgent. */
  readonly isSaying: boolean;
}

/** Finding faces can take long, or never end. The line comes after so long anyway. */
const LONGEST_WAIT_MS = 15_000;
const ASK_AGAIN_MS = 1000;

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
  let shownFor: string | undefined;
  let faceWait: ReturnType<typeof setTimeout> | undefined;
  /** It has something to say once nothing else is said. */
  let turnWait: ReturnType<typeof setTimeout> | undefined;
  /** The photos that it waits for. */
  let awaitedIds: readonly string[] = [];
  /** The line came before their faces were known, and can count others then. */
  let isEarly = false;

  const groupsToShow = () => (added.size === 0 ? [] : photos.sortOut().filter(({ photoIds }) => photoIds.some((id) => added.has(id))));

  /** With 1,000 photos, finding the groups takes 20 ms, so those that were just found are used. */
  function tell(found?: readonly SortGroup[]): void {
    const hadToWait = turnWait !== undefined, wasAwaited = faceWait !== undefined || hadToWait;
    clearTimeout(faceWait);
    clearTimeout(turnWait);
    faceWait = turnWait = undefined;
    if (note.hidden && photos.isSaying && (hadToWait || (found ?? groupsToShow()).length > 0)) {
      turnWait = setTimeout(() => tell(), ASK_AGAIN_MS);
      return;
    }
    const before = note.hidden ? "" : text.textContent;
    show(found);
    if (!note.hidden && text.textContent !== before) announce(text.textContent!);
    if (wasAwaited && note.hidden) onShown(); // Nothing goes first any more.
  }

  function show(found: readonly SortGroup[] = groupsToShow()): void {
    shownFor = photos.state;
    shown = found;
    if (shown.length > 0) text.textContent = sortText(shown, photos.isChosen);
    if (note.hidden === (shown.length === 0)) return;
    keepFocus(() => (note.hidden = shown.length === 0));
    onShown();
  }

  function answer(): void {
    added.clear();
    show();
  }

  function ask(): void {
    const found = groupsToShow();
    awaitedIds = found.flatMap(({ kind, photoIds }) => (kind === "alike" ? photoIds : []));
    isEarly = photos.areFacesToCome(awaitedIds);
    if (!isEarly) return tell(found);
    photos.findFacesSooner(awaitedIds);
    faceWait ??= setTimeout(() => tell(), LONGEST_WAIT_MS);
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
    ask,
    noteFaces() {
      if (!isEarly || photos.areFacesToCome(awaitedIds)) return;
      isEarly = false;
      if (faceWait !== undefined) ask(); // With other people, the groups can be others.
      else if (!note.hidden) show();
    },
    follow() {
      if (!note.hidden && shownFor !== photos.state) show();
    },
    answer,
    get goesFirst() {
      return faceWait !== undefined || turnWait !== undefined || isShown(note);
    },
  };
}
