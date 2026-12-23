import type { CollageChoices } from "./collage-choices.ts";
import { withoutPhotos } from "./collage-choices.ts";
import { KEPT_FORMAT, pictureIdsOf, readCollage, readPicture } from "./kept-collage.ts";
import type { KeptCollage, KeptPicture } from "./kept-collage.ts";

export type KeepingRequest =
  /** `lastId` is the collage this tab had before a reload. */
  | { readonly task: "open"; readonly lastId: string | undefined }
  | { readonly task: "keep choices"; readonly choices: CollageChoices; readonly photoNames: readonly string[] }
  /** The page may be gone in a moment. */
  | { readonly task: "finish" }
  | { readonly task: "keep picture"; readonly id: string; readonly picture: KeptPicture; readonly file: File }
  | { readonly task: "remove other collages" };

export type KeepingNews =
  /** Before `opened`, some at a time. */
  | { readonly pictures: readonly OpenedPicture[] }
  | { readonly opened: OpenedCollage }
  /** After `opened`: the small copies, decoded. A broken one is null. */
  | { readonly thumbnails: readonly { readonly id: string; readonly bitmap: ImageBitmap | null }[] }
  | { readonly state: KeepingState };

/** Without a `file`, the original was not kept in time. */
export interface OpenedPicture extends Partial<Omit<KeptPicture, "small">> {
  readonly id: string;
  /** Its thumbnail follows. */
  readonly small: boolean;
  readonly name: string;
  readonly file?: File;
}

export interface OpenedCollage {
  readonly collageId: string;
  /** Undefined when there is nothing to bring back. */
  readonly choices?: CollageChoices;
  /** Names of photos of which nothing is left. An empty name is one that isn't known. */
  readonly missing: readonly string[];
  /** This tab had it before. */
  readonly isReload: boolean;
  readonly isRepaired: boolean;
  /** There is a collage from a newer Quilto, which this one can't read. */
  readonly hasNewer: boolean;
  /** Collages that are kept and not open in any tab. */
  readonly otherCount: number;
}

export type KeepingState =
  /** There are no photos. */
  | { readonly kind: "empty" }
  | { readonly kind: "keeping"; readonly hasNewPictures: boolean }
  /** Nothing is waiting. Of `partlyKept` photos in this tab, the original could not be stored. */
  | { readonly kind: "kept"; readonly partlyKept: number; readonly hasNoRoom: boolean }
  /** Not even the choices can be written. */
  | { readonly kind: "not kept" };

/** Someone who starts over or removes a photo by mistake undoes it soon. Then nothing has to be copied again. */
const REMOVE_AFTER_MS = 60_000;
/** Originals wait until no small copy has come for this long, so they don't slow down an import. */
const QUIET_MS = 1000;
/** Room left for saved pictures, which share the space: this much, or a tenth of all if that is less. */
const MOST_ROOM_LEFT = 500_000_000;
/** After a reload, the page before can hold on to its collage for a moment. */
const WAIT_FOR_LAST_MS = 1000;
/** Handing over 1,000 files at once would hold up the page. */
const PICTURES_PER_MESSAGE = 50;
const SMALL_COPIES_PER_WRITE = 50;
const THUMBNAILS_PER_MESSAGE = 25;

const tell = (news: KeepingNews) => postMessage(news);
const lockName = (collageId: string) => `quilto-collage-${collageId}`;

let database: IDBDatabase | undefined;
let collageId = "";
/** Everything this tab has had. Undo can bring any of it back. */
const known = new Map<string, { readonly picture: KeptPicture; readonly file: File | undefined }>();
/** What is stored of this collage. */
const storedPictures = new Set<string>();
const storedOriginals = new Set<string>();
/** Originals that can't be read any more. */
const lost = new Set<string>();
let needed: ReadonlySet<string> = new Set();
let waitingChoices: KeptCollage | undefined;
/** When to remove what is no longer needed. */
const removeAt = new Map<string, number>();
let hasNoRoom = false;
let isFailing = false;
let lastPictureAt = 0;
let isWorking = false;
let wakeTimer: ReturnType<typeof setTimeout> | undefined;
let toldState = "";

addEventListener("message", ({ data }: MessageEvent<KeepingRequest>) => {
  switch (data.task) {
    case "open": return void open(data.lastId);
    case "keep choices": return keepChoices(data);
    case "finish": return finish();
    case "keep picture":
      lost.delete(data.id);
      known.set(data.id, { picture: data.picture, file: data.file });
      lastPictureAt = Date.now();
      return void work();
    case "remove other collages": return void removeOtherCollages();
  }
});

// Opening

async function open(lastId: string | undefined): Promise<void> {
  let opened: OpenedCollage = { collageId: "", missing: [], isReload: false, isRepaired: false, hasNewer: false, otherCount: 0 };
  try {
    database = await openDatabase();
    opened = await openCollage(lastId);
  } catch (error) {
    console.warn("The collage can’t be kept:", error);
    database = undefined;
    isFailing = true;
  }
  tell({ opened });
  await sendThumbnails();
  void work();
}

/** In the order of the collage. */
async function sendThumbnails(): Promise<void> {
  const ids = [...needed].filter((id) => known.get(id)?.picture.small);
  for (let i = 0; i < ids.length; i += THUMBNAILS_PER_MESSAGE) {
    const thumbnails = await Promise.all(ids.slice(i, i + THUMBNAILS_PER_MESSAGE).map(async (id) => {
      const bytes = known.get(id)!.picture.small!;
      const file = new Blob([bytes], { type: bytes[0] === 0x89 ? "image/png" : "image/jpeg" });
      return { id, bitmap: await createImageBitmap(file).catch(() => null) };
    }));
    postMessage({ thumbnails } satisfies KeepingNews, { transfer: thumbnails.flatMap(({ bitmap }) => bitmap ?? []) });
  }
}

async function openCollage(lastId: string | undefined): Promise<OpenedCollage> {
  const ids = await stored<string[]>("collages", (collages) => collages.getAllKeys());
  const values = await stored<unknown[]>("collages", (collages) => collages.getAll());
  const collages = ids.map((id, i) => ({ id, value: values[i], read: readCollage(values[i], new Set()) }))
    .sort((a, b) => (a.id === lastId ? -1 : b.id === lastId ? 1 : changedAt(b.read) - changedAt(a.read)));
  let mine: (typeof collages)[number] | undefined;
  let otherCount = 0;
  for (const collage of collages) {
    if (collage.read.kind === "newer") continue;
    if (!mine && (await hold(collage.id, collage.id === lastId))) mine = collage;
    else if (await isFree(collage.id)) otherCount++;
  }
  collageId = mine?.id ?? crypto.randomUUID();
  if (!mine) await hold(collageId, false);
  await removeOrphans(new Set(ids));
  const found = { collageId, isReload: collageId === lastId, hasNewer: collages.some(({ read }) => read.kind === "newer"), otherCount };
  if (!mine) return { ...found, missing: [], isRepaired: false };

  const pictureIds = (await stored<[string, string][]>("pictures", (pictures) => pictures.getAllKeys(ofCollage(collageId)))).map(([, id]) => id);
  const pictures = await stored<unknown[]>("pictures", (all) => all.getAll(ofCollage(collageId)));
  const originalIds = (await stored<[string, string][]>("originals", (originals) => originals.getAllKeys(ofCollage(collageId)))).map(([, id]) => id);
  const originals = await stored<unknown[]>("originals", (all) => all.getAll(ofCollage(collageId)));
  for (const id of pictureIds) storedPictures.add(id);
  for (const id of originalIds) storedOriginals.add(id);
  const pictureOf = new Map(pictureIds.map((id, i) => [id, readPicture(pictures[i])]));
  const fileOf = new Map(originalIds.map((id, i) => [id, originals[i]]));
  const usable = new Set([...pictureIds, ...originalIds].filter((id) => pictureOf.get(id) || (fileOf.get(id) instanceof File && !id.startsWith("image-"))));

  const read = readCollage(mine.value, usable);
  if (read.kind === "newer") throw new Error("It changed while it was opened");
  const { nameOf } = read;
  const missing = read.choices.photoIds.filter((id) => !usable.has(id));
  const choices = missing.length > 0 ? withoutPhotos(read.choices, new Set(missing)) : read.choices;
  needed = pictureIdsOf(choices);
  // The steps that could bring back the others are gone.
  await remove([...storedPictures, ...storedOriginals].filter((id) => !needed.has(id)));

  const openedPictures = [...needed].filter((id) => usable.has(id)).map((id): OpenedPicture => {
    const picture = pictureOf.get(id);
    const original = fileOf.get(id);
    const file = original instanceof File ? original : undefined;
    if (picture) known.set(id, { picture, file });
    const { small, ...rest } = picture ?? {};
    return { ...rest, id, small: small !== undefined, name: picture?.name ?? file!.name, ...(file && { file }) };
  });
  for (let i = 0; i < openedPictures.length; i += PICTURES_PER_MESSAGE) tell({ pictures: openedPictures.slice(i, i + PICTURES_PER_MESSAGE) });
  // So it is said only once.
  if (missing.length > 0 || read.isRepaired) waitingChoices = { format: KEPT_FORMAT, changedAt: read.changedAt, choices, photoNames: choices.photoIds.map((id) => nameOf.get(id) ?? "") };
  if (choices.photoIds.length === 0) return { ...found, missing: [], isRepaired: false };
  return { ...found, choices, missing: missing.map((id) => nameOf.get(id) ?? ""), isRepaired: read.isRepaired };
}

function changedAt(read: ReturnType<typeof readCollage>): number {
  return read.kind === "newer" ? 0 : read.changedAt;
}

/** Holds a collage for as long as this tab is open. Returns whether it was free. */
function hold(id: string, waits: boolean): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const options: LockOptions = waits ? { signal: AbortSignal.timeout(WAIT_FOR_LAST_MS) } : { ifAvailable: true };
    navigator.locks.request(lockName(id), options, (lock) => {
      resolve(lock !== null);
      return lock ? new Promise(() => {}) : undefined;
    }).catch((error: unknown) => (waits ? resolve(false) : reject(error)));
  });
}

function isFree(id: string): Promise<boolean> {
  return navigator.locks.request(lockName(id), { ifAvailable: true }, (lock) => lock !== null);
}

/** Runs while no tab has the collage open. */
async function whileFree(id: string, run: () => Promise<void>): Promise<void> {
  await navigator.locks.request(lockName(id), { ifAvailable: true }, (lock) => (lock ? run() : undefined));
}

/** Pictures of a collage that was started over and then not opened again. */
async function removeOrphans(collageIds: ReadonlySet<string>): Promise<void> {
  const keys = [
    ...(await stored<[string, string][]>("pictures", (pictures) => pictures.getAllKeys())),
    ...(await stored<[string, string][]>("originals", (originals) => originals.getAllKeys())),
  ];
  for (const id of new Set(keys.map(([owner]) => owner)))
    if (!collageIds.has(id) && id !== collageId) await whileFree(id, () => removeCollage(id));
}

async function removeOtherCollages(): Promise<void> {
  if (!database) return;
  for (const id of await stored<string[]>("collages", (collages) => collages.getAllKeys()))
    if (id !== collageId) await whileFree(id, () => removeCollage(id));
}

function removeCollage(id: string): Promise<void> {
  return write(["collages", "pictures", "originals"], (stores) => {
    stores("collages").delete(id);
    stores("pictures").delete(ofCollage(id));
    stores("originals").delete(ofCollage(id));
  });
}

// Keeping

function keepChoices({ choices, photoNames }: Extract<KeepingRequest, { task: "keep choices" }>): void {
  const before = needed;
  needed = pictureIdsOf(choices);
  waitingChoices = { format: KEPT_FORMAT, changedAt: Date.now(), choices, photoNames };
  // Photos that came or went can have changed what fits.
  if (needed.size !== before.size || [...needed].some((id) => !before.has(id))) hasNoRoom = false;
  isFailing &&= !database;
  for (const id of needed) removeAt.delete(id);
  const at = Date.now() + REMOVE_AFTER_MS;
  for (const id of [...storedPictures, ...storedOriginals]) if (!needed.has(id) && !removeAt.has(id)) removeAt.set(id, at);
  void work();
}

/** Without waiting for an original that is being copied. */
function finish(): void {
  if (!database) return;
  if (waitingChoices) void writeChoices().catch(() => {});
  void removeUnneeded(Infinity).catch(() => {});
}

/** One thing at a time, the most important first. */
async function work(): Promise<void> {
  if (isWorking || !database) return tellState();
  isWorking = true;
  clearTimeout(wakeTimer);
  try {
    tellState();
    while (await doNext()) tellState();
  } catch (error) {
    console.warn("The collage can’t be kept:", error);
    isFailing = true;
  }
  isWorking = false;
  tellState();
}

async function doNext(): Promise<boolean> {
  if (waitingChoices) {
    await writeChoices();
    return true;
  }
  if (await removeUnneeded(Date.now())) return true;
  const smallOnes = [...needed].filter((id) => !storedPictures.has(id) && known.has(id)).slice(0, SMALL_COPIES_PER_WRITE);
  if (smallOnes.length > 0) {
    await write(["pictures"], (stores) => {
      for (const id of smallOnes) stores("pictures").put(known.get(id)!.picture, [collageId, id]);
    });
    for (const id of smallOnes) storedPictures.add(id);
    removeLaterIfUnneeded(smallOnes);
    return true;
  }
  const quietIn = lastPictureAt + QUIET_MS - Date.now();
  const nextId = waitingOriginals().next().value;
  if (nextId !== undefined && quietIn <= 0) {
    await keepOriginal(nextId);
    return true;
  }
  const wakeIn = Math.min(nextId === undefined ? Infinity : quietIn, ...[...removeAt.values()].map((at) => at - Date.now()));
  if (wakeIn < Infinity) wakeTimer = setTimeout(work, Math.max(0, wakeIn));
  return false;
}

function* waitingOriginals(): Generator<string, undefined> {
  if (!hasNoRoom) for (const id of needed) if (!storedOriginals.has(id) && !lost.has(id) && known.get(id)?.file) yield id;
}

async function writeChoices(): Promise<void> {
  const writing = waitingChoices!;
  await write(["collages"], (stores) => {
    // An empty collage is nothing to come back to.
    if (writing.choices.photoIds.length > 0) stores("collages").put(writing, collageId);
    else stores("collages").delete(collageId);
  });
  if (waitingChoices === writing) waitingChoices = undefined;
}

async function keepOriginal(id: string): Promise<void> {
  const file = known.get(id)!.file!;
  try {
    await file.slice(0, 1).arrayBuffer();
  } catch {
    lost.add(id);
    return;
  }
  const { usage = 0, quota = 0 } = await navigator.storage.estimate();
  if (quota - usage - file.size < Math.min(MOST_ROOM_LEFT, quota / 10)) {
    hasNoRoom = true;
    return;
  }
  try {
    await write(["originals"], (stores) => void stores("originals").put(file, [collageId, id]));
    storedOriginals.add(id);
    removeLaterIfUnneeded([id]);
  } catch (error) {
    if (error instanceof DOMException && error.name === "QuotaExceededError") hasNoRoom = true;
    else lost.add(id); // It was moved or deleted while it was copied.
  }
}

/** It can have left the collage while it was written. */
function removeLaterIfUnneeded(ids: readonly string[]): void {
  for (const id of ids) if (!needed.has(id)) removeAt.set(id, Date.now() + REMOVE_AFTER_MS);
}

async function removeUnneeded(until: number): Promise<boolean> {
  const ids = [...removeAt].filter(([, at]) => at <= until).map(([id]) => id);
  if (ids.length === 0) return false;
  for (const id of ids) removeAt.delete(id);
  await remove(ids);
  return true;
}

async function remove(ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return;
  for (const id of ids) {
    storedPictures.delete(id);
    storedOriginals.delete(id);
  }
  await write(["pictures", "originals"], (stores) => {
    for (const id of ids) {
      stores("pictures").delete([collageId, id]);
      stores("originals").delete([collageId, id]);
    }
  });
}

function tellState(): void {
  const hasNewPictures = [...needed].some((id) => !storedPictures.has(id) || (known.get(id)?.file && !storedOriginals.has(id) && !lost.has(id) && !hasNoRoom));
  const partlyKept = [...needed].filter((id) => known.get(id)?.file && !storedOriginals.has(id)).length;
  const state: KeepingState = isFailing ? { kind: "not kept" } : needed.size === 0 && !waitingChoices ? { kind: "empty" } : waitingChoices || hasNewPictures ? { kind: "keeping", hasNewPictures } : { kind: "kept", partlyKept, hasNoRoom };
  if (JSON.stringify(state) === toldState) return;
  toldState = JSON.stringify(state);
  tell({ state });
}

// The database

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("quilto", 1);
    request.onupgradeneeded = () => {
      for (const name of ["collages", "pictures", "originals"]) request.result.createObjectStore(name);
    };
    request.onsuccess = () => {
      // A newer Quilto in another tab needs the database to itself for a moment.
      request.result.onversionchange = () => {
        request.result.close();
        database = undefined;
        isFailing = true;
        tellState();
      };
      resolve(request.result);
    };
    request.onerror = () => reject(request.error);
  });
}

type StoreName = "collages" | "pictures" | "originals";

const ofCollage = (id: string) => IDBKeyRange.bound([id], [id, []]);

function stored<Value>(name: StoreName, ask: (store: IDBObjectStore) => IDBRequest): Promise<Value> {
  return new Promise((resolve, reject) => {
    const request = ask(database!.transaction(name).objectStore(name));
    request.onsuccess = () => resolve(request.result as Value);
    request.onerror = () => reject(request.error);
  });
}

/** All of it or nothing. */
function write(names: readonly StoreName[], change: (stores: (name: StoreName) => IDBObjectStore) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const transaction = database!.transaction(names, "readwrite");
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
    change((name) => transaction.objectStore(name));
    transaction.commit(); // So it also goes through when the page closes now.
  });
}
