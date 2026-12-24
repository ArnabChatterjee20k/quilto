import type { CollageChoices } from "./collage-choices.ts";
import { clearedIfEmpty, withoutPhotos } from "./collage-choices.ts";
import type { Editing } from "./editing.ts";
import type { PhotoLibrary } from "./photo-library.ts";

const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
const numbers = new Intl.NumberFormat("en");
/** For the first look at a file's size and date the page waits for the disk, up to some seconds for 1,000 files. */
const COMPARE_BUDGET_MS = 4;
/** What the person can change about a single photo. */
const ABOUT_PHOTOS = ["photoIds", "lockedPhotoIds", "enlargedPhotoId", "crops", "ownAdjustments", "arrangement"] as const;

/** Tells after an import which photos were in the collage already, and can take the new ones out again. */
export interface PhotosAddedTwice {
  /** Call it before the collage has them. */
  noteAdding(newIds: readonly string[]): void;
  /** Call it after an import. `said` was announced about it. */
  noteImported(said: string): void;
  noteChange(before: CollageChoices, pickedId: string | undefined): void;
  hide(): void;
}

export function createPhotosAddedTwice(
  editing: Editing, library: Pick<PhotoLibrary, "has" | "fileOf" | "likenessOf">, arrangementKept: () => CollageChoices["arrangement"],
  onTakenOut: () => void, keepFocus: (change: () => void) => void, announce: (text: string) => void,
): PhotosAddedTwice {
  const note = element("added-twice");
  const takeOutButton = element("take-out");
  /** Photos of imports that nothing was said about yet, with the ones that were there before them. */
  let added = new Map<string, readonly string[]>();
  /** What the message is about. */
  let twiceIds: readonly string[] = [];
  /** The person did something with these, so they are meant to stay. */
  const touchedIds = new Set<string>();

  const hide = () => keepFocus(() => {
    note.hidden = true;
    twiceIds = [];
  });

  /** Undefined when more photos were added meanwhile. */
  async function findTwice(): Promise<string[] | undefined> {
    const lookedAt = added;
    const goOn = () => new Promise((resolve) => setTimeout(resolve));
    await goOn(); // The import's last frame is busy enough.
    if (added !== lookedAt) return undefined;
    const byName = new Map<string, string[]>();
    for (const id of editing.choices.photoIds) {
      const { name } = library.fileOf(id);
      byName.set(name, [...(byName.get(name) ?? []), id]);
    }
    const found: string[] = [];
    let started = performance.now();
    for (const [id, idsBefore] of lookedAt) {
      if (!library.has(id)) continue;
      const sameName = byName.get(library.fileOf(id).name) ?? [];
      if (sameName.length < 2) continue;
      const wereThere = new Set(idsBefore);
      for (const other of sameName) {
        if (!wereThere.has(other) || !library.has(other) || !library.has(id)) continue;
        const isSame = library.likenessOf(id) === library.likenessOf(other);
        if (performance.now() - started > COMPARE_BUDGET_MS) {
          await goOn();
          if (added !== lookedAt) return undefined;
          started = performance.now();
        }
        if (!isSame) continue;
        found.push(id);
        break;
      }
    }
    return found;
  }

  function show(foundIds: readonly string[], said: string): void {
    const shown = new Set(editing.choices.photoIds);
    twiceIds = foundIds.filter((id) => shown.has(id));
    const count = twiceIds.length;
    if (count === 0) return;
    const names = twiceIds.map((id) => library.fileOf(id).name);
    const total = [...added.keys()].filter((id) => shown.has(id)).length;
    const text = count === total
      ? count === 1 ? `${names[0]} was already in the collage` : `${count === 2 ? "Both" : `All ${numbers.format(count)}`} photos were already in the collage`
      : count === 1 ? `1 of these photos was already in the collage: ${names[0]}` : `${numbers.format(count)} of these photos were already in the collage`;
    element("added-twice-text").textContent = text;
    const list = element("added-twice-names");
    list.hidden = count === 1;
    list.removeAttribute("open");
    list.querySelector("ul")!.replaceChildren(...names.map((name) => {
      const item = document.createElement("li");
      item.textContent = name;
      return item;
    }));
    takeOutButton.textContent = count === 1 ? "Take it out" : "Take them out";
    takeOutButton.hidden = twiceIds.some((id) => touchedIds.has(id));
    note.hidden = false;
    announce(said ? `${said}. ${text}` : text);
  }

  takeOutButton.addEventListener("click", () => {
    const [ids, photos] = [twiceIds, twiceIds.length === 1 ? "1 photo" : `${numbers.format(twiceIds.length)} photos`];
    hide();
    editing.change(`Take out ${photos}`, clearedIfEmpty(withoutPhotos({ ...editing.choices, arrangement: arrangementKept() }, new Set(ids))));
    announce(`${photos} taken out`);
    onTakenOut();
  });
  element("dismiss-added-twice").addEventListener("click", hide);

  return {
    noteAdding(newIds) {
      hide();
      const { photoIds } = editing.choices;
      added = new Map([...added, ...newIds.map((id) => [id, photoIds] as const)]);
    },
    noteImported(said) {
      const lookedAt = added;
      if (added.size > 0) void findTwice().then((found) => {
        if (!found || added !== lookedAt) return;
        show(found, said);
        added = new Map();
        touchedIds.clear();
      });
    },
    noteChange(before, pickedId) {
      const { choices } = editing;
      if (pickedId !== undefined && ABOUT_PHOTOS.some((key) => choices[key] !== before[key])) touchedIds.add(pickedId);
      if (twiceIds.length === 0) return;
      const shown = choices.photoIds === before.photoIds ? undefined : new Set(choices.photoIds);
      const leftCount = shown ? twiceIds.filter((id) => shown.has(id)).length : twiceIds.length;
      if (leftCount === 0) hide();
      else if (leftCount < twiceIds.length || (pickedId !== undefined && touchedIds.has(pickedId) && twiceIds.includes(pickedId))) keepFocus(() => (takeOutButton.hidden = true));
    },
    hide,
  };
}
