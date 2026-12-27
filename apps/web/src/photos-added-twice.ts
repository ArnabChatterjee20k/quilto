import type { Tile } from "@quilto/engine";
import type { CollageChoices } from "./collage-choices.ts";
import { clearedIfEmpty, withoutPhotos } from "./collage-choices.ts";
import type { Editing } from "./editing.ts";
import { markOf } from "./file-mark.ts";
import { isWholeSecond, likenessOf, pairedBySecond } from "./missing-originals.ts";
import type { PhotoLibrary } from "./photo-library.ts";

const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
const numbers = new Intl.NumberFormat("en");
/** For the first look at a file's size and date the page waits for the disk, up to some seconds for 1,000 files. */
const COMPARE_BUDGET_MS = 4;
/** So many files are read at once when their dates don't tell enough. */
const READ_AT_ONCE = 8;
/** The choices that say which copies can go. */
const DECIDING = ["photoIds", "lockedPhotoIds", "largePhotoIds", "crops", "ownAdjustments", "captions", "arrangement", "background"] as const;

/** Tells after an import which photos were in the collage already, and can take the new ones out again. */
export interface PhotosAddedTwice {
  /** `idsBefore` were in the collage before these. */
  noteAdding(newIds: readonly string[], idsBefore: readonly string[]): void;
  /** Call it after an import. `said` was announced about it. */
  noteImported(said: string): void;
  noteChange(before: CollageChoices, pickedId: string | undefined): void;
}

/** Where a photo was before the person first moved it. */
export interface PlaceBefore {
  readonly photoIds: readonly string[];
  readonly tile: Tile | undefined;
}

const tileOf = ({ arrangement }: CollageChoices, photoId: string) => arrangement?.tiles.find((tile) => tile.photoId === photoId);

/**
 * The copies that can go: an older one of the same photo stays in the collage, and the person did nothing with the copy itself.
 * `olderIds` has the older ones for each copy, in the order in which the copies were added.
 */
export function copiesToTakeOut(choices: CollageChoices, olderIds: ReadonlyMap<string, readonly string[]>, places: ReadonlyMap<string, PlaceBefore> = new Map()): readonly string[] {
  const staying = new Set(choices.photoIds);
  const { background, crops, ownAdjustments, captions } = choices;
  const chosen = new Set([...choices.lockedPhotoIds, ...choices.largePhotoIds, ...(background.kind === "photo" ? [background.photoId] : [])]);
  const wasMoved = (id: string) => {
    const place = places.get(id);
    return place !== undefined && (place.photoIds !== choices.photoIds || place.tile !== tileOf(choices, id));
  };
  const going: string[] = [];
  for (const [id, older] of olderIds) {
    if (!staying.has(id) || chosen.has(id) || crops[id] || ownAdjustments[id] || captions[id] || wasMoved(id) || !older.some((other) => staying.has(other))) continue;
    staying.delete(id);
    going.push(id);
  }
  return going;
}

export function createPhotosAddedTwice(
  editing: Editing, library: Pick<PhotoLibrary, "has" | "fileOf" | "traitsOf">, arrangementKept: () => CollageChoices["arrangement"],
  onTakenOut: () => void, keepFocus: (change: () => void) => void, announce: (text: string) => void,
): PhotosAddedTwice {
  const note = element("added-twice");
  const list = element("added-twice-names");
  /** The photos of the last import, with the ones that were there before each. */
  let added = new Map<string, readonly string[]>();
  /** The copies among them, with the older ones. Undefined until that is known. */
  let olderIds: ReadonlyMap<string, readonly string[]> | undefined;
  const places = new Map<string, PlaceBefore>();
  /** What the message is about. */
  let shownIds: readonly string[] = [];

  /** Undefined when more photos were added meanwhile. */
  async function findCopies(): Promise<Map<string, readonly string[]> | undefined> {
    const lookedAt = added;
    const goOn = () => new Promise((resolve) => setTimeout(resolve));
    await goOn(); // The import's last frame is busy enough.
    if (added !== lookedAt) return undefined;
    const byName = new Map<string, string[]>();
    // Also photos that are gone now, because undo can bring them back.
    for (const id of new Set([...[...new Set(lookedAt.values())].flat(), ...lookedAt.keys()])) {
      if (!library.has(id)) continue;
      const { name } = library.fileOf(id);
      const sameName = byName.get(name);
      if (sameName) sameName.push(id);
      else byName.set(name, [id]);
    }
    const found = new Map<string, readonly string[]>();
    /** Added ones without an exact match, older ones with the name of an added one, and older ones that match exactly. */
    const [unmatched, earlier, matched] = [new Set<string>(), new Set<string>(), new Set<string>()];
    let started = performance.now();
    for (const [id, idsBefore] of lookedAt) {
      const sameName = library.has(id) ? byName.get(library.fileOf(id).name)! : [];
      if (sameName.length < 2) continue;
      const wereThere = new Set(idsBefore);
      const older: string[] = [];
      for (const other of sameName) {
        if (!wereThere.has(other) || !library.has(other) || !library.has(id)) continue;
        earlier.add(other);
        if (likenessOf(library.traitsOf(id)) === likenessOf(library.traitsOf(other))) older.push(other);
        if (performance.now() - started <= COMPARE_BUDGET_MS) continue;
        await goOn();
        if (added !== lookedAt) return undefined;
        started = performance.now();
      }
      if (older.length === 0) {
        unmatched.add(id);
        continue;
      }
      found.set(id, older);
      for (const other of older) matched.add(other);
    }
    const traitsOf = (ids: ReadonlySet<string>) => [...ids].filter((id) => library.has(id) && !matched.has(id)).map((id) => [id, library.traitsOf(id)] as const);
    for (const [id, other] of pairedBySecond(traitsOf(unmatched), traitsOf(earlier))) if (lookedAt.get(id)!.includes(other)) found.set(id, [other]);
    await leaveOutOthers(found);
    if (added !== lookedAt) return undefined;
    return new Map([...lookedAt.keys()].flatMap((id) => (found.has(id) ? [[id, found.get(id)!] as const] : [])));
  }

  /** With a date in whole seconds, it can be another photo with the same name and size. Only the bytes tell. */
  async function leaveOutOthers(found: Map<string, readonly string[]>): Promise<void> {
    const lookedAt = added;
    const isExact = (id: string) => !library.has(id) || !isWholeSecond(library.traitsOf(id));
    const unsure = [...found].filter(([id, older]) => !isExact(id) || !older.every(isExact)).values();
    const markOfPhoto = (id: string) => (library.has(id) ? markOf(library.fileOf(id)).catch(() => undefined) : undefined);
    await Promise.all(Array.from({ length: READ_AT_ONCE }, async () => {
      for (const [id, older] of unsure) {
        const mark = await markOfPhoto(id);
        const olderMarks = await Promise.all(older.map(markOfPhoto));
        if (added !== lookedAt) return;
        const same = older.filter((_, i) => mark !== undefined && olderMarks[i] === mark);
        if (same.length > 0) found.set(id, same);
        else found.delete(id);
      }
    }));
  }

  /** The message follows the collage, also through undo. Returns what it says. */
  function update(): string {
    const ids = olderIds ? copiesToTakeOut(editing.choices, olderIds, places) : [];
    const isSame = ids.length === shownIds.length && ids.every((id, i) => id === shownIds[i]);
    shownIds = ids;
    const count = ids.length;
    if (count === 0) {
      if (!note.hidden) keepFocus(() => (note.hidden = true));
      return "";
    }
    const shown = new Set(editing.choices.photoIds);
    const total = [...added.keys()].filter((id) => shown.has(id)).length;
    const name = library.fileOf(ids[0]!).name;
    const text = count === total
      ? count === 1 ? `${name} was already in the collage` : `${count === 2 ? "Both" : `All ${numbers.format(count)}`} photos were already in the collage`
      : count === 1 ? `1 of these photos was already in the collage: ${name}` : `${numbers.format(count)} of these photos were already in the collage`;
    element("added-twice-text").textContent = text;
    if (!isSame) {
      element("take-out").textContent = count === 1 ? "Take it out" : "Take them out";
      keepFocus(() => (list.hidden = count === 1));
      list.querySelector("ul")!.replaceChildren(...ids.map((id) => {
        const item = document.createElement("li");
        item.textContent = library.fileOf(id).name;
        return item;
      }));
    }
    note.hidden = false;
    return text;
  }

  function forget(): void {
    added = new Map();
    olderIds = undefined;
    places.clear();
    update();
  }

  element("take-out").addEventListener("click", () => {
    const ids = shownIds;
    const photos = ids.length === 1 ? "1 photo" : `${numbers.format(ids.length)} photos`;
    editing.change(`Take out ${photos}`, clearedIfEmpty(withoutPhotos({ ...editing.choices, arrangement: arrangementKept() }, new Set(ids))));
    announce(`${photos} taken out`);
    onTakenOut();
  });
  element("dismiss-added-twice").addEventListener("click", forget);

  return {
    noteAdding(newIds, idsBefore) {
      if (olderIds) forget();
      list.removeAttribute("open");
      added = new Map([...added, ...newIds.map((id) => [id, idsBefore] as const)]);
    },
    noteImported(said) {
      if (added.size === 0 || olderIds) return;
      const lookedAt = added;
      void findCopies().then((found) => {
        if (!found || added !== lookedAt) return;
        olderIds = found;
        const text = update();
        if (text) announce(said ? `${said}. ${text}` : text);
      });
    },
    noteChange(before, pickedId) {
      const { choices } = editing;
      const isMoved = choices.photoIds !== before.photoIds || choices.arrangement !== before.arrangement;
      if (isMoved && pickedId !== undefined && added.has(pickedId) && !places.has(pickedId)) places.set(pickedId, { photoIds: before.photoIds, tile: tileOf(before, pickedId) });
      if (olderIds && olderIds.size > 0 && DECIDING.some((key) => choices[key] !== before[key])) update();
    },
  };
}
