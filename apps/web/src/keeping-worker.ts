import type { FaceBox } from "@quilto/engine";
import type { CollageChoices } from "./collage-choices.ts";
import { withoutPhotos } from "./collage-choices.ts";
import { KEPT_FORMAT, pictureIdOf, pictureIdsOf, readCollage } from "./kept-collage.ts";
import type { KeptCollage, KeptPicture, KeptPlaces } from "./kept-collage.ts";
import { packCollage, packPicture, unpackCollage, unpackPicture } from "./kept-files.ts";

export type KeepingRequest =
  /** `lastId` is the collage this tab had before a reload. With `asksForRoom`, only the page can find out how much room there is. */
  | { readonly task: "open"; readonly lastId: string | undefined; readonly asksForRoom: boolean }
  /** The answer to `needsRoom`: how many bytes may still be kept, if that is known. */
  | { readonly task: "tell room"; readonly bytes: number | undefined }
  | { readonly task: "keep choices" } & Pick<KeptCollage, "choices" | "photoNames" | "places">
  /** The page may be gone in a moment. */
  | { readonly task: "finish" }
  /** The program closes, and waits for `isReadyToClose`: everything that Undo could bring back is removed by then. */
  | { readonly task: "prepare to close" }
  | { readonly task: "keep picture"; readonly id: string; readonly picture: Omit<KeptPicture, "fileSize" | "fileDate">; readonly file: File }
  /** Where the faces in a picture that came before are. */
  | { readonly task: "keep faces"; readonly id: string; readonly faces: readonly FaceBox[] }
  /** The person added a photo again whose original was missing. */
  | { readonly task: "keep original"; readonly id: string; readonly file: File }
  /** Answered with their `thumbnails`. */
  | { readonly task: "send thumbnails"; readonly ids: readonly string[] }
  | { readonly task: "find other collages" }
  /** Only as they were when the person was asked. Answered with what is left. */
  | { readonly task: "remove other collages"; readonly others: readonly OtherCollage[] }
  /** The page couldn't show what was opened. It stays stored, and the next collage is another one. Answered with `othersAfterStart`. */
  | { readonly task: "start anew" };

export type KeepingNews =
  /** The database answers. Reading can still take a moment. */
  | { readonly isReading: true }
  /** There is a collage to open. */
  | { readonly isComing: true }
  /** Before `opened`, some at a time. */
  | { readonly pictures: readonly OpenedPicture[] }
  | { readonly opened: OpenedCollage }
  /** After `opened` and when asked: the small copies, decoded. A missing or broken one is null. */
  | { readonly thumbnails: readonly { readonly id: string; readonly bitmap: ImageBitmap | null }[] }
  /** Kept collages that no tab has open. `leftCount` of those to be removed were opened or changed meanwhile, so they stay. */
  | { readonly others: readonly OtherCollage[]; readonly leftCount: number }
  | { readonly othersAfterStart: readonly OtherCollage[] }
  /** The collage of this tab from now on. */
  | { readonly collageId: string }
  | { readonly needsRoom: true }
  | { readonly isReadyToClose: true }
  | { readonly state: KeepingState };

/** Without a `file`, the original was not kept in time. */
export interface OpenedPicture extends Partial<Omit<KeptPicture, "small">> {
  readonly id: string;
  /** Its thumbnail follows. */
  readonly small: boolean;
  readonly name: string;
  readonly file?: File;
  /** Something of it is stored, but it can't be read now. */
  readonly isUnreadable?: true;
}

/** A kept collage that no tab has open, as it was when it was counted. */
export interface OtherCollage {
  readonly id: string;
  readonly changedAt: number;
  readonly photoCount: number;
}

export interface OpenedCollage {
  readonly collageId: string;
  /** Undefined when there is nothing to bring back. */
  readonly choices?: CollageChoices;
  readonly places?: KeptPlaces | undefined;
  /** Names of photos of which nothing is left. An empty name is one that isn't known. */
  readonly missing: readonly string[];
  /** This tab had it before. */
  readonly isReload: boolean;
  readonly isRepaired: boolean;
  /** There is a collage from a newer Quilto, which this one can't read. */
  readonly hasNewer: boolean;
  readonly others: readonly OtherCollage[];
  /** There may be a collage, but it couldn't be read. */
  readonly hasFailed: boolean;
}

export type KeepingState =
  /** There are no photos. */
  | { readonly kind: "empty" }
  | { readonly kind: "keeping"; readonly hasNewPictures: boolean }
  /**
   * Nothing is waiting. Of `partlyKept` photos in this tab, the original could not be stored. Of `smallPhotoCount`
   * photos, and of the background image if `hasSmallImage`, only small copies are left from an earlier visit.
   */
  | { readonly kind: "kept"; readonly partlyKept: number; readonly hasNoRoom: boolean; readonly smallPhotoCount: number; readonly hasSmallImage: boolean }
  /** Not even the choices can be written. */
  | { readonly kind: "not kept" };

/** Someone who starts over or removes a photo by mistake undoes it soon. Then nothing has to be copied again. */
const REMOVE_AFTER_MS = 60_000;
/** Originals wait until no small copy has come for this long, so they don't slow down an import. */
const QUIET_MS = 1000;
/** Faces are found one photo after another. This long after the first, they are written together. */
const FACES_WAIT_MS = 1000;
/** Room left for saved pictures, which share the space: this much, or a tenth of all if that is less. */
const MOST_ROOM_LEFT = 500_000_000;
/** After a reload, the page before can hold on to its collage for a moment. */
const WAIT_FOR_LAST_MS = 1000;
/** Handing over 1,000 files at once would hold up the page. */
const PICTURES_PER_MESSAGE = 50;
const SMALL_COPIES_PER_WRITE = 50;
const THUMBNAILS_PER_MESSAGE = 25;
/** How often to look whether originals that didn't fit do now. */
const LOOK_FOR_ROOM_MS = 30_000;
/** The browser takes a moment to count what was deleted. */
const COUNTED_AFTER_MS = 1000;

const tell = (news: KeepingNews) => postMessage(news);
const lockName = (collageId: string) => `quilto-collage-${collageId}`;

let database: IDBDatabase | undefined;
let collageId = "";
/** Everything this tab has had. Undo can bring any of it back. */
const known = new Map<string, { readonly picture: KeptPicture; readonly file: File | undefined }>();
/** What is stored of this collage. */
const storedPictures = new Set<string>();
const storedOriginals = new Set<string>();
/** Stored pictures without the faces that were found since. Nobody has to wait for them: they can be found again. */
const withoutFaces = new Set<string>();
let writeFacesAt = 0;
/** Originals that can't be read any more. */
const lost = new Set<string>();
let needed: ReadonlySet<string> = new Set();
let waitingChoices: KeptCollage | undefined;
/** When to remove what is no longer needed. */
const removeAt = new Map<string, number>();
let hasNoRoom = false;
let lookForRoomAt = 0;
/** Ends when this tab lets go of its collage. */
let holding: Promise<unknown> = Promise.resolve();
let letGoOfCollage = () => {};
let isFailing = false;
let lastPictureAt = 0;
let isWorking = false;
let isClosing = false;
let wakeTimer: ReturnType<typeof setTimeout> | undefined;
let toldState = "";
let asksForRoom = false;
let onRoom = (_bytes: number | undefined) => {};

addEventListener("message", ({ data }: MessageEvent<KeepingRequest>) => {
  switch (data.task) {
    case "open":
      asksForRoom = data.asksForRoom;
      return void open(data.lastId);
    case "tell room": return onRoom(data.bytes);
    case "keep choices": return keepChoices(data);
    case "finish": return finish();
    case "prepare to close": return prepareToClose();
    case "keep picture": {
      lost.delete(data.id);
      // Reading these from the disk can wait for it, so the page doesn't do it.
      const faces = known.get(data.id)?.picture.faces;
      known.set(data.id, { picture: { ...(faces && { faces }), ...data.picture, fileSize: data.file.size, fileDate: data.file.lastModified }, file: data.file });
      lastPictureAt = Date.now();
      return void work();
    }
    case "keep faces": {
      const photo = known.get(data.id);
      if (!photo) return;
      known.set(data.id, { ...photo, picture: { ...photo.picture, faces: data.faces } });
      if (withoutFaces.size === 0) writeFacesAt = Date.now() + FACES_WAIT_MS;
      withoutFaces.add(data.id);
      return void work();
    }
    case "keep original": {
      const picture = known.get(data.id)?.picture;
      if (!picture) return;
      lost.delete(data.id);
      hasNoRoom = false;
      known.set(data.id, { picture, file: data.file });
      return void work();
    }
    case "send thumbnails": return void sendThumbnails(data.ids);
    case "find other collages": return void tellOthers(0).catch(() => {});
    case "remove other collages": return void removeOtherCollages(data.others).then(tellOthers).catch(() => {});
    case "start anew": return void startAnew().then(otherCollages).catch(() => []).then((others) => tell({ othersAfterStart: others }));
  }
});

// Opening

async function open(lastId: string | undefined): Promise<void> {
  let opened: OpenedCollage = { collageId: "", missing: [], isReload: false, isRepaired: false, hasNewer: false, others: [], hasFailed: false };
  try {
    database = await openDatabase();
    tell({ isReading: true });
    try {
      opened = await openCollage(lastId);
    } catch (error) {
      console.warn("The last collage can’t be opened:", error);
      await startAnew();
      opened = { ...opened, collageId, others: await otherCollages().catch(() => []), hasFailed: true };
    }
  } catch (error) {
    console.warn("The collage can’t be kept:", error);
    database = undefined;
    isFailing = true;
  }
  tell({ opened });
  await sendThumbnails([...needed].filter((id) => known.get(id)?.picture.small)); // In the order of the collage.
  void work();
}

async function sendThumbnails(ids: readonly string[]): Promise<void> {
  for (let i = 0; i < ids.length; i += THUMBNAILS_PER_MESSAGE) {
    const thumbnails = await Promise.all(ids.slice(i, i + THUMBNAILS_PER_MESSAGE).map(async (id) => {
      const bytes = known.get(id)?.picture.small;
      if (!bytes) return { id, bitmap: null };
      const file = new Blob([bytes], { type: bytes[0] === 0x89 ? "image/png" : "image/jpeg" });
      return { id, bitmap: await createImageBitmap(file).catch(() => null) };
    }));
    postMessage({ thumbnails } satisfies KeepingNews, { transfer: thumbnails.flatMap(({ bitmap }) => bitmap ?? []) });
  }
}

async function openCollage(lastId: string | undefined): Promise<OpenedCollage> {
  const ids = await stored<string[]>("collages", (collages) => collages.getAllKeys());
  const collages = (await Promise.all(ids.map(lookAt)))
    .filter((collage) => collage !== undefined)
    .sort((a, b) => (a.id === lastId ? -1 : b.id === lastId ? 1 : b.changedAt - a.changedAt));
  let mine: StoredCollage | undefined;
  const others: OtherCollage[] = [];
  for (const { value: _, isNewer, ...collage } of collages) {
    if (isNewer) continue;
    if (!mine && (await hold(collage.id, collage.id === lastId))) {
      mine = await lookAt(collage.id); // Another tab can have changed it before this one had it.
      if (mine && !mine.isNewer) continue;
      mine = undefined;
      await letGo();
    } else if (await isFree(collage.id)) others.push(collage);
  }
  collageId = mine?.id ?? crypto.randomUUID();
  if (!mine) await hold(collageId, false);
  await removeOrphans();
  const found = { collageId, isReload: collageId === lastId, hasNewer: collages.some(({ isNewer }) => isNewer), others, hasFailed: false };
  if (!mine) return { ...found, missing: [], isRepaired: false };
  tell({ isComing: true });

  const pictureIds = (await stored<[string, string][]>("pictures", (pictures) => pictures.getAllKeys(ofCollage(collageId)))).map(([, id]) => id);
  const pictures = await stored<unknown[]>("pictures", (all) => all.getAll(ofCollage(collageId)));
  const originalIds = (await stored<[string, string][]>("originals", (originals) => originals.getAllKeys(ofCollage(collageId)))).map(([, id]) => id);
  const originals = await stored<unknown[]>("originals", (all) => all.getAll(ofCollage(collageId)));
  for (const id of pictureIds) storedPictures.add(id);
  for (const id of originalIds) storedOriginals.add(id);
  const pictureOf = new Map<string, KeptPicture | undefined>();
  /** They stay stored, because the next visit may be able to read them. */
  const unreadable = new Set<string>();
  await Promise.all(pictureIds.map(async (id, i) => {
    try {
      pictureOf.set(id, await unpackPicture(pictures[i]));
    } catch {
      unreadable.add(id);
    }
  }));
  const fileOf = new Map(originalIds.map((id, i) => [id, originals[i]]));
  const usable = new Set([...pictureIds, ...originalIds].filter((id) => pictureOf.get(id) || unreadable.has(id) || (fileOf.get(id) instanceof Blob && !id.startsWith("image-"))));

  if (mine.value === undefined) throw new Error("Its choices can’t be read now");
  const read = readCollage(mine.value, usable);
  if (read.kind === "newer") throw new Error("It changed while it was opened");
  const behind = pictureIdOf(read.choices.background);
  if (behind?.startsWith("image-") && unreadable.has(behind)) throw new Error("The image behind it can’t be read now");
  const { nameOf } = read;
  const missing = read.choices.photoIds.filter((id) => !usable.has(id));
  const choices = missing.length > 0 ? withoutPhotos(read.choices, new Set(missing)) : read.choices;
  const places = missing.length > 0 ? undefined : read.places; // The others close up.
  needed = pictureIdsOf(choices);
  // The steps that could bring back the others are gone.
  await remove([...storedPictures, ...storedOriginals].filter((id) => !needed.has(id)));

  const openedPictures = [...needed].filter((id) => usable.has(id)).map((id): OpenedPicture => {
    const picture = pictureOf.get(id);
    const original = fileOf.get(id);
    const name = picture?.name ?? (nameOf.get(id) || "photo");
    // Its own date, also when the picture can't be read now, or the photo would be another one from then on.
    const lastModified = original instanceof File ? original.lastModified : (picture?.fileDate ?? 0);
    const file = original instanceof Blob ? new File([original], name, { type: original.type, lastModified }) : undefined;
    if (picture) known.set(id, { picture, file });
    const { small, ...rest } = picture ?? {};
    return { ...rest, id, small: small !== undefined, name, ...(file ? { file } : unreadable.has(id) && { isUnreadable: true }) };
  });
  for (let i = 0; i < openedPictures.length; i += PICTURES_PER_MESSAGE) tell({ pictures: openedPictures.slice(i, i + PICTURES_PER_MESSAGE) });
  // So it is said only once.
  if (missing.length > 0 || read.isRepaired) waitingChoices = { format: KEPT_FORMAT, changedAt: read.changedAt, choices, photoNames: choices.photoIds.map((id) => nameOf.get(id) ?? ""), places };
  const missingNames = missing.map((id) => nameOf.get(id) ?? "");
  if (choices.photoIds.length === 0) return { ...found, missing: missingNames, isRepaired: false };
  return { ...found, choices, places, missing: missingNames, isRepaired: read.isRepaired };
}

interface StoredCollage extends OtherCollage {
  /** For `readCollage`. Undefined when it can't be read now. */
  readonly value: unknown;
  readonly isNewer: boolean;
}

/** Undefined when it is gone. */
async function lookAt(id: string): Promise<StoredCollage | undefined> {
  const packed = await stored<unknown>("collages", (collages) => collages.get(id));
  if (packed === undefined) return undefined;
  const value = await unpackCollage(packed).catch(() => undefined);
  const read = readCollage(value ?? packed, new Set());
  if (read.kind === "newer") return { id, value, isNewer: true, changedAt: 0, photoCount: 0 };
  const { changedAt, choices } = read;
  return { id, value, isNewer: false, changedAt, photoCount: value ? choices.photoIds.length : await storedPhotoCount(id) };
}

async function storedPhotoCount(id: string): Promise<number> {
  const keys = await stored<[string, string][]>("pictures", (pictures) => pictures.getAllKeys(ofCollage(id)));
  return keys.filter(([, pictureId]) => pictureId.startsWith("photo-")).length;
}

/** Ends when no other tab sees this collage as open here. */
function letGo(): Promise<unknown> {
  const lettingGo = holding;
  letGoOfCollage();
  return lettingGo;
}

/** Holds a collage for as long as this tab is open. Returns whether it was free. */
function hold(id: string, waits: boolean): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const options: LockOptions = waits ? { signal: AbortSignal.timeout(WAIT_FOR_LAST_MS) } : { ifAvailable: true };
    const request = navigator.locks.request(lockName(id), options, (lock) => {
      resolve(lock !== null);
      return lock ? new Promise<void>((letGo) => (letGoOfCollage = letGo)) : undefined;
    });
    holding = request.catch((error: unknown) => (waits ? resolve(false) : reject(error)));
  });
}

/** Without taking the lock, or two that ask at once would take each other for an open tab. */
async function isFree(id: string): Promise<boolean> {
  const { held = [] } = await navigator.locks.query();
  return !held.some(({ name }) => name === lockName(id));
}

/** Runs while no tab has the collage open. */
async function whileFree(id: string, run: () => Promise<void>): Promise<void> {
  await navigator.locks.request(lockName(id), { ifAvailable: true }, (lock) => (lock ? run() : undefined));
}

/** Pictures of a collage that was started over and then not opened again. */
async function removeOrphans(): Promise<void> {
  const keys = [
    ...(await stored<[string, string][]>("pictures", (pictures) => pictures.getAllKeys())),
    ...(await stored<[string, string][]>("originals", (originals) => originals.getAllKeys())),
  ];
  const listed = async () => new Set(await stored<string[]>("collages", (collages) => collages.getAllKeys()));
  // The lock only for these, or a collage would seem open to a tab that looks for one now.
  const withOwner = (await listed()).add(collageId);
  for (const id of new Set(keys.map(([owner]) => owner)))
    if (!withOwner.has(id)) await whileFree(id, async () => {
      if (!(await listed()).has(id)) await removeCollage(id);
    });
}

async function otherCollages(): Promise<OtherCollage[]> {
  const others: OtherCollage[] = [];
  for (const id of await stored<string[]>("collages", (collages) => collages.getAllKeys())) {
    if (id === collageId || !(await isFree(id))) continue;
    const other = await lookAt(id);
    if (other && !other.isNewer) others.push({ id, changedAt: other.changedAt, photoCount: other.photoCount });
  }
  return others;
}

/** Returns how many stay. */
async function removeOtherCollages(others: readonly OtherCollage[]): Promise<number> {
  let leftCount = others.length;
  for (const { id, changedAt } of others)
    await whileFree(id, async () => {
      const now = await lookAt(id);
      if (id === collageId || !now || now.isNewer || now.changedAt !== changedAt) return;
      await removeCollage(id);
      leftCount--;
    });
  return leftCount;
}

async function tellOthers(leftCount: number): Promise<void> {
  if (database) tell({ others: await otherCollages(), leftCount });
}

/** Leaves the collage of this tab as it is stored, and keeps the next one under a new id. */
async function startAnew(): Promise<void> {
  if (waitingChoices) void writeChoices().catch(() => {}); // Still under its own id.
  const lettingGo = letGo();
  collageId = crypto.randomUUID();
  needed = new Set();
  waitingChoices = undefined;
  for (const memory of [known, storedPictures, storedOriginals, withoutFaces, lost, removeAt]) memory.clear();
  tell({ collageId });
  await hold(collageId, false);
  await lettingGo; // Before that, it would seem open in another tab.
}

function removeCollage(id: string): Promise<void> {
  return write(["collages", "pictures", "originals"], (stores) => {
    stores("collages").delete(id);
    stores("pictures").delete(ofCollage(id));
    stores("originals").delete(ofCollage(id));
  });
}

// Keeping

function keepChoices({ choices, photoNames, places }: Extract<KeepingRequest, { task: "keep choices" }>): void {
  const before = needed;
  needed = pictureIdsOf(choices);
  waitingChoices = { format: KEPT_FORMAT, changedAt: Date.now(), choices, photoNames, places };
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
  if (withoutFaces.size > 0) void writeFaces().catch(() => {});
  void removeUnneeded(Infinity).catch(() => {});
}

/** What is being written now ends first, so nothing comes after the removing. Originals that wait are not begun any more. */
function prepareToClose(): void {
  isClosing = true;
  writeFacesAt = 0;
  for (const id of removeAt.keys()) removeAt.set(id, 0);
  if (!isWorking) void work();
}

/** One thing at a time, the most important first. */
async function work(): Promise<void> {
  if (isWorking) return tellState();
  if (!database) {
    if (isClosing) tell({ isReadyToClose: true });
    return tellState();
  }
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
  if (isClosing) tell({ isReadyToClose: true });
}

async function doNext(): Promise<boolean> {
  if (waitingChoices) {
    await writeChoices();
    return true;
  }
  if (await removeUnneeded(Date.now())) return true;
  const smallOnes = [...needed].filter((id) => !storedPictures.has(id) && known.has(id)).slice(0, SMALL_COPIES_PER_WRITE);
  if (smallOnes.length > 0) {
    for (const id of smallOnes) withoutFaces.delete(id);
    await write(["pictures"], (stores) => {
      for (const id of smallOnes) stores("pictures").put(packPicture(known.get(id)!.picture), [collageId, id]);
    });
    for (const id of smallOnes) storedPictures.add(id);
    removeLaterIfUnneeded(smallOnes);
    return true;
  }
  if (withoutFaces.size > 0 && Date.now() >= writeFacesAt) {
    await writeFaces().catch(() => {}); // They can be found again.
    return true;
  }
  const quietIn = lastPictureAt + QUIET_MS - Date.now();
  const nextId = waitingOriginals().next().value;
  let lookIn = Infinity;
  if (hasNoRoom && nextId !== undefined) {
    if (Date.now() >= lookForRoomAt) {
      lookForRoomAt = Date.now() + LOOK_FOR_ROOM_MS;
      hasNoRoom = !(await hasRoomFor(known.get(nextId)!.file!));
    }
    lookIn = hasNoRoom ? lookForRoomAt - Date.now() : 0;
  }
  if (nextId !== undefined && !hasNoRoom && quietIn <= 0) {
    await keepOriginal(nextId);
    return true;
  }
  const wakeIn = Math.min(lookIn, withoutFaces.size > 0 ? writeFacesAt - Date.now() : Infinity, nextId === undefined || hasNoRoom ? Infinity : quietIn, ...[...removeAt.values()].map((at) => at - Date.now()));
  if (wakeIn < Infinity) wakeTimer = setTimeout(work, Math.max(0, wakeIn));
  return false;
}


/** Changes only pictures that are stored now, whoever deleted the others. Ones that aren't stored yet come with their faces. */
async function writeFaces(): Promise<void> {
  const pictures = [...withoutFaces].filter((id) => storedPictures.has(id)).map((id) => ({ key: [collageId, id], packed: packPicture(known.get(id)!.picture) }));
  withoutFaces.clear();
  await new Promise<void>((resolve, reject) => {
    const transaction = database!.transaction("pictures", "readwrite");
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
    const store = transaction.objectStore("pictures");
    for (const { key, packed } of pictures) {
      const stored = store.getKey(key);
      stored.onsuccess = () => stored.result !== undefined && store.put(packed, key);
    }
  });
}

function* waitingOriginals(): Generator<string, undefined> {
  if (isClosing) return;
  for (const id of needed) if (!storedOriginals.has(id) && !lost.has(id) && known.get(id)?.file) yield id;
}

async function writeChoices(): Promise<void> {
  const writing = waitingChoices!;
  await write(["collages"], (stores) => {
    // An empty collage is nothing to come back to.
    if (writing.choices.photoIds.length > 0) stores("collages").put(packCollage(writing), collageId);
    else stores("collages").delete(collageId);
  });
  if (waitingChoices === writing) waitingChoices = undefined;
}

async function keepOriginal(id: string): Promise<void> {
  const file = known.get(id)!.file!;
  const owner = collageId;
  if (!(await canRead(file))) {
    lost.add(id);
    return;
  }
  const hasRoom = await hasRoomFor(file);
  if (owner !== collageId) return; // The page started another collage.
  if (!hasRoom) {
    hasNoRoom = true;
    lookForRoomAt = Date.now() + LOOK_FOR_ROOM_MS;
    return;
  }
  try {
    // Without its name, which would stay on the disk after the photo is gone: the database only deletes it at some later time.
    const original = new File([file], "", { type: file.type, lastModified: file.lastModified });
    await write(["originals"], (stores) => void stores("originals").put(original, [collageId, id]));
    if (owner === collageId) storedOriginals.add(id);
  } catch {
    // Browsers have several names for a full disk. When the file can still be read, it wasn't moved while it was copied.
    if (await canRead(file)) {
      hasNoRoom = true;
      lookForRoomAt = Date.now() + LOOK_FOR_ROOM_MS;
    } else lost.add(id);
  }
}

const canRead = (file: File) => file.slice(0, 1).arrayBuffer().then(() => true, () => false);

async function hasRoomFor(file: File): Promise<boolean> {
  if (asksForRoom) {
    const room = await new Promise<number | undefined>((resolve) => {
      onRoom = resolve;
      tell({ needsRoom: true });
    });
    return room !== undefined && room >= file.size;
  }
  if (!navigator.storage?.estimate) return true; // Nothing to ask here. Without room, the storage refuses the file.
  const { usage = 0, quota = 0 } = await navigator.storage.estimate();
  return quota - usage - file.size >= Math.min(MOST_ROOM_LEFT, quota / 10);
}

/** It can have left the collage while it was written. */
function removeLaterIfUnneeded(ids: readonly string[]): void {
  for (const id of ids) if (!needed.has(id)) removeAt.set(id, isClosing ? 0 : Date.now() + REMOVE_AFTER_MS);
}

async function removeUnneeded(until: number): Promise<boolean> {
  const ids = [...removeAt].filter(([, at]) => at <= until).map(([id]) => id);
  if (ids.length === 0) return false;
  for (const id of ids) removeAt.delete(id);
  await remove(ids);
  lookForRoomAt = Math.min(lookForRoomAt, Date.now() + COUNTED_AFTER_MS);
  return true;
}

async function remove(ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return;
  for (const id of ids) {
    storedPictures.delete(id);
    storedOriginals.delete(id);
    withoutFaces.delete(id);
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
  const smallOnes = [...needed].filter((id) => known.has(id) && !storedOriginals.has(id));
  const leftSmall = smallOnes.filter((id) => !known.get(id)!.file);
  const smallPhotoCount = leftSmall.filter((id) => id.startsWith("photo-")).length;
  const small = { partlyKept: smallOnes.length - leftSmall.length, smallPhotoCount, hasSmallImage: leftSmall.length > smallPhotoCount };
  const state: KeepingState = isFailing ? { kind: "not kept" } : needed.size === 0 && !waitingChoices ? { kind: "empty" } : waitingChoices || hasNewPictures ? { kind: "keeping", hasNewPictures } : { kind: "kept", hasNoRoom, ...small };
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
      const stop = () => {
        database = undefined;
        isFailing = true;
        tellState();
      };
      request.result.onclose = stop; // The browser cleared the storage of this site.
      // A newer Quilto in another tab needs the database to itself for a moment.
      request.result.onversionchange = () => {
        request.result.close();
        stop();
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
