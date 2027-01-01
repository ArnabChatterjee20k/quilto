import type { FaceBox } from "@quilto/engine";
import { MOST_ORIGINAL_BYTES, packCollageFile, readCollageFile, UnusableFile } from "./collage-file.ts";
import type { CollageInFile, FileProblem } from "./collage-file.ts";
import type { CollageChoices } from "./collage-choices.ts";
import { pageCount } from "./pages.ts";
import { photoIdsOfAllPages, textsForName, textsOfAllPages, withoutPhotos } from "./collage-choices.ts";
import { isDate, isTooNew, KEPT_FORMAT, numbersUsedBy, pictureIdOf, pictureIdsOf, placesWithout, readCollage } from "./kept-collage.ts";
import type { KeptCollage, KeptPicture, KeptPlaces } from "./kept-collage.ts";
import { fileOfPacked, packCollage, packPicture, unpackCollage, unpackPicture } from "./kept-files.ts";
import type { PackedCollage } from "./kept-files.ts";
import type { LeftChoices } from "./left-choices.ts";
import { untilClosedTabsAreGone } from "./open-tabs.ts";
import { canRead, canReadSoon, countTogether, createFileChecks, readableOnes } from "./silent-files.ts";
import { openCopy } from "./small-copies.ts";

export type KeepingRequest =
  /**
   * `wantedId` is the collage this tab had before a reload, or the one the person chose. When it isn't stored, the tab starts with an
   * empty one. A new tab has none: it opens `lastOpenId`, or without that the last changed one, but only when no other tab has a
   * collage. With `asksForRoom`, only the page can find out how much room there is. With `isWebKit`, the choices are kept as bytes. What is
   * `left` is stored before anything is opened, and answered with `leftAreDone`. With `inSecond`, all of it is about the second
   * storage. With `hasSecond`, the first one takes in what is there, and answers with `takenIn`. With `isBack`,
   * Back brought the page with this collage again: Undo still needs the files of removed photos, and the page has all photos and thumbnails.
   */
  | { readonly task: "open"; readonly inSecond: boolean; readonly hasSecond: boolean; readonly wantedId: string | undefined; readonly lastOpenId: string | undefined; readonly left: readonly LeftChoices[]; readonly added: AddedPhotos | undefined; readonly asksForRoom: boolean; readonly isWebKit: boolean; readonly isBack: boolean }
  /** The answer to `needsRoom`: how many bytes may still be kept, if that is known. */
  | { readonly task: "tell room"; readonly bytes: number | undefined }
  /** Answered with `storedChoices` and the same number, unless newer ones come before that. */
  | { readonly task: "keep choices"; readonly number: number; /** The person did something. Not when only the places are other ones, or a photo can't be opened. */ readonly isChange: boolean; /** At most another page is open than in the choices before. */ readonly isSame: boolean } & Pick<KeptCollage, "choices" | "photoNames" | "places">
  /** The browser may keep the page in memory, and Back shows it again. Then Undo still needs the files of removed photos. */
  | { readonly task: "finish"; readonly mayComeBack: boolean }
  /** The program closes, and waits for `isReadyToClose`: everything that Undo could bring back is removed by then. */
  | { readonly task: "prepare to close" }
  | { readonly task: "keep picture"; readonly id: string; readonly picture: Omit<KeptPicture, "fileSize" | "fileDate">; readonly file: File }
  /** Where the faces in a picture that came before are. */
  | { readonly task: "keep faces"; readonly id: string; readonly faces: readonly FaceBox[] }
  /** The person added a photo again whose original was missing. */
  | { readonly task: "keep original"; readonly id: string; readonly file: File }
  /** Stores these whole although the collage doesn't have them yet, and then says `haveComingBeenKept`. */
  | { readonly task: "keep coming"; readonly ids: readonly string[] }
  /** Answered with their `thumbnails`. */
  /** Photos whose files don't answer, so nothing of them can be kept yet. */
  /** Photos that don't arrive. `files` are of those that are new. */
  | { readonly task: "note silent"; readonly ids: readonly string[]; readonly files: ReadonlyMap<string, File> }
  /** So many files that the page asked for haven't answered. */
  | { readonly task: "note unanswered"; readonly count: number }
  | { readonly task: "send thumbnails"; readonly ids: readonly string[] }
  /** What the collage with the last choices looks like, small. The next choices remove it, so it never shows a photo that is gone. */
  | { readonly task: "keep collage picture"; readonly picture: Blob }
  | { readonly task: "list other collages" }
  /** Only as it was when it was listed. It can be brought back for a moment. Both are answered with the new list. */
  | { readonly task: "delete other collage"; readonly other: OtherCollage }
  | { readonly task: "bring back other collage"; readonly id: string }
  /** Only one at a time. Answered with `copied`, and with the list before and after. */
  | { readonly task: "copy other collage"; readonly id: string }
  /** Answered with `settled` once everything is kept that can be. */
  | { readonly task: "tell when settled" }
  /** Answered with `originals`. `areNeeded` when the chosen files can't be read. */
  | { readonly task: "find originals"; readonly ids: readonly string[]; readonly areNeeded: boolean; readonly number: number }
  /** Answered with `packed` and the same number, because another one can be asked for before the answer. */
  | { readonly task: "pack collage"; readonly number: number }
  /** Answered with `checked`. Then `keep file` puts the collage in this file among the kept ones, and is answered with `keptFile`. */
  | { readonly task: "check file"; readonly size: number }
  | { readonly task: "keep file" }
  /** A file has the collage as it was changed at that time. */
  | { readonly task: "note file"; readonly changedAt: number }
  | { readonly task: "remove kept file"; readonly id: string }
  /** The answer to `needsPart`. Without a part when the file can't be read, or the person canceled. */
  | { readonly task: "tell part"; readonly part: ArrayBuffer | undefined }
  /** The page couldn't show what was opened. It stays stored, and the next collage is another one. Answered with `othersAfterStart`. */
  | { readonly task: "start anew" };

export type KeepingNews =
  /** The database answers. Reading can still take a moment. */
  | { readonly isReading: true }
  /** There is a collage to open. */
  | { readonly isComing: true; readonly hasPages: boolean }
  /** Before `opened`, some at a time. */
  | { readonly pictures: readonly OpenedPicture[] }
  | { readonly opened: OpenedCollage }
  /** After `opened` and when asked: the small copies, decoded. A missing or broken one is null. */
  | { readonly thumbnails: readonly { readonly id: string; readonly bitmap: ImageBitmap | null }[] }
  /** The kept collages besides the one of this tab, the last changed first. */
  | { readonly others: readonly OtherCollage[] }
  | { readonly otherCountAfterStart: number }
  | { readonly copied: CopiedCollage }
  | { readonly settled: true }
  /** As far as they can be kept. */
  | { readonly haveComingBeenKept: true }
  /** So many files that the worker asked for haven't answered. */
  | { readonly unanswered: number }
  /** Its photos may not be stored yet. */
  | { readonly storedChoices: number }
  /** Of these collages, nothing is left to store. */
  | { readonly leftAreDone: readonly string[] }
  /**
   * From the second storage, this many collages are among the others now. There was no room for `leftOutCount`, and `failedCount` couldn't be
   * copied, so they stay there.
   * `isSecondEmpty` when nothing is there any more.
   */
  | { readonly takenIn: { readonly count: number; readonly leftOutCount: number; readonly failedCount: number; readonly isSecondEmpty: boolean } }
  /** The collage of this tab from now on. */
  | { readonly collageId: string }
  | { readonly needsRoom: true }
  /** The collage as a file, the names of photos that aren't in it at all because they haven't arrived, and of those of which it has only a small copy. Undefined when there is none. */
  | { readonly packed: { readonly file: Blob; readonly absent: readonly string[]; readonly incomplete: readonly string[]; readonly areStillComing: boolean; readonly collageId: string; readonly changedAt: number } | undefined; readonly number: number }
  /** In the order they were asked for. Undefined for one that isn't kept in full. */
  | { readonly originals: readonly (Blob | undefined)[]; readonly number: number }
  | { readonly needsPart: { readonly start: number; readonly end: number } }
  /** With an id, a collage that was opened from this file before, or was saved to it, is still kept, hasn't changed since and lost none of the photos. */
  | { readonly checked: { readonly problem: FileProblem } | { readonly keptId: string | undefined } }
  | { readonly keptFile: { readonly problem: FileProblem } | { readonly keptId: string } }
  | { readonly isReadyToClose: true }
  /** `knows` is the number of the last choices that had arrived when it was told. */
  | { readonly state: KeepingState; readonly knows: number };

/** Without a `file`, the original was not kept in time. */
export interface OpenedPicture extends Partial<Omit<KeptPicture, "small">> {
  readonly id: string;
  /** Its thumbnail follows. */
  readonly small: boolean;
  readonly name: string;
  readonly file?: File;
  /** Something of it is stored, but it can't be read now. */
  readonly isUnreadable?: true;
  /** Only what its file was like is known, because it hadn't arrived when the collage was saved as a file. */
  readonly isAbsent?: true;
}

/** Without an `id`, nothing was copied. */
export interface CopiedCollage {
  readonly id?: string;
  readonly hasNoRoom: boolean;
}

/** A kept collage besides the one of this tab, as it was when it was listed. */
export interface OtherCollage {
  readonly id: string;
  /** Zero when it isn't known. */
  readonly changedAt: number;
  readonly photoCount: number;
  readonly pageCount: number;
  /** The words of its title, or else of its largest text. */
  readonly words: string | undefined;
  /** Until its words change. */
  readonly isCopy: boolean;
  /** Small copies of its first photos. */
  readonly firstPhotos: readonly Blob[];
  /** What it looks like. Missing when it was closed before that could be drawn. */
  readonly picture: Blob | undefined;
  /** In another tab. */
  readonly isOpen: boolean;
  /** Deleted a moment ago, and can still be brought back. */
  readonly isDeleted: boolean;
  /** A copy of it is being made. */
  readonly isCopying: boolean;
}

/** Photos that a page had in a collage, and that may never have been stored. */
export interface AddedPhotos {
  readonly collageId: string;
  readonly photos: readonly { readonly id: string; readonly name: string }[];
}

export interface OpenedCollage {
  readonly collageId: string;
  /** Undefined when there is nothing to bring back. */
  readonly choices?: CollageChoices;
  /** Also without choices, when nothing is left of its photos. Undefined when it isn't stored. */
  readonly changedAt?: number;
  readonly places?: KeptPlaces | undefined;
  /** New photos and images count from here. */
  readonly numbersUsed?: number;
  /** What the last collage file has of it. */
  readonly inFile?: "nothing" | "this" | "earlier";
  /** Names of photos of which nothing is left. An empty name is one that isn't known. */
  readonly missing: readonly string[];
  /** Names of photos that this tab had added to a collage, and that aren't in it, because another tab changed it before they were kept. */
  readonly notAdded?: readonly string[];
  /** This tab had it before. */
  readonly isReload: boolean;
  readonly isRepaired: boolean;
  /** There is a collage from a newer Quilto, which this one can't read. */
  readonly hasNewer: boolean;
  readonly otherCount: number;
  /** There may be a collage, but it couldn't be read. */
  readonly hasFailed: boolean;
}

export type KeepingState =
  /** There are no photos. */
  | { readonly kind: "empty" }
  /** `canBeOpened` as soon as the next visit would find it, with at least one of its photos. */
  | { readonly kind: "keeping"; readonly hasNewPictures: boolean; readonly canBeOpened: boolean }
  /**
   * Nothing is waiting. Of `partlyKept` photos in this tab, the original could not be stored. The files of
   * `stillComing` of them didn't answer yet, and are kept when they do. Of `smallPhotoCount`
   * photos, and of the background image if `hasSmallImage`, only small copies are left from an earlier visit.
   * `hasRoomLater` when files of removed photos still take up room, and no longer do once the page is loaded again.
   */
  | { readonly kind: "kept"; readonly partlyKept: number; readonly stillComing: number; readonly hasNoRoom: boolean; readonly hasRoomLater: boolean; readonly smallPhotoCount: number; readonly hasSmallImage: boolean }
  /**
   * Not even the choices can be written. `waiting` while the storage can still answer, `wasUsed` when a collage was kept here before,
   * `quittingHelps` when quitting the browser usually makes the storage answer again.
   */
  | {
    readonly kind: "not kept";
    readonly waiting?: { readonly wasUsed: boolean; readonly isLong: boolean; readonly quittingHelps: boolean };
    /** The worker broke down before anything was opened, so the last collage doesn't come any more. */
    readonly neverOpened?: { readonly wasUsed: boolean };
  };

/** Someone who removes a photo by mistake undoes it soon. Then nothing has to be copied again. */
const REMOVE_AFTER_MS = 60_000;
/** Originals wait until no small copy has come for this long, so they don't slow down an import. */
const QUIET_MS = 1000;
/** Faces are found one photo after another. This long after the first, they are written together. */
const FACES_WAIT_MS = 1000;
/** Room left for saved pictures, which share the space: this much, or a tenth of all if that is less. */
const MOST_ROOM_LEFT = 500_000_000;
/** How long a deleted collage can be brought back. */
const BRING_BACK_MS = 10_000;
/**
 * Among the pictures, `[DELETED, id]` says when a collage was deleted. Apart from the collage, so that isn't written once
 * more, and all together, so a start finds them fast.
 */
const DELETED = "deleted";
/** Among the pictures, `[COLLAGE_PICTURE, id]` is the small picture of a collage. */
const COLLAGE_PICTURE = "collage picture";
/** Among the pictures, `[UNNEEDED, id]` says that files are stored which left that collage. Then the next start deletes them, whichever collage it opens. */
const UNNEEDED = "unneeded";
/**
 * Among the pictures, `[FROM_NOTE, id]` says that a note of what somebody did right before leaving took photos out of that collage, "some"
 * or "all". Such a note alone never deletes a file: they stay until the person has changed something in a later visit. One without photos
 * stays as it is, but nobody sees it.
 */
const FROM_NOTE = "from a note";
/**
 * Among the pictures, `[TAKEN_IN, id]` says what that collage of the second storage was like when it was copied. When it still is, it only
 * wasn't removed there. Otherwise the person went on with it, and it is copied again. When not all files could be read, it is `CopiedInPart`.
 */
const TAKEN_IN = "taken in";
/** It stays in the second storage, until the `unread` files can be read or the person deletes the copy `into`. */
interface CopiedInPart {
  readonly likeness: string;
  readonly into: string;
  readonly unread: readonly (readonly ["pictures" | "originals", string])[];
}
/** Among the pictures, these are in the place of a collage's id. */
const MARKS: ReadonlySet<string> = new Set([DELETED, COLLAGE_PICTURE, UNNEEDED, FROM_NOTE, TAKEN_IN]);
const LISTED_PHOTOS = 4;
const FIRST_STORAGE = "quilto";
/**
 * For what is made while the first one doesn't answer at all, as in WebKit after some reloads. Measured there: another one
 * answers at once meanwhile. As soon as the first one answers, it takes in what is here.
 */
const SECOND_STORAGE = "quilto-second";
/** Of a collage file that are read at once. */
const PART_BYTES = 4 * 1024 * 1024;
/** After a reload, or when a tab was just closed, the page before can hold on to its collage for a moment. */
const WAIT_FOR_LAST_MS = 3000;
/** Handing over 1,000 files at once would hold up the page. */
const PICTURES_PER_MESSAGE = 50;
const SMALL_COPIES_PER_WRITE = 50;
const THUMBNAILS_PER_MESSAGE = 25;
/** How often to look whether originals that didn't fit do now, and whether the storage gives back again what it was given. */
const LOOK_FOR_ROOM_MS = 30_000;
/** What was written can't always be read at once, as on a busy device. */
const READ_BACK_AGAIN_MS = [200, 1000, 3000];
/** The browser takes a moment to count what was deleted. */
const COUNTED_AFTER_MS = 1000;

const tell = (news: KeepingNews) => postMessage(news);
const LOCK_NAME = "quilto-collage-";
const lockName = (collageId: string) => LOCK_NAME + collageId;

let database: IDBDatabase | undefined;
let collageId = "";
/** Of this collage, like `KeptCollage.copiedWords`. */
let copiedWords: string | undefined;
/** Of this collage, like `KeptCollage.inFileAt`. */
let inFileAt: number | undefined;
/** Everything this tab has had. Undo can bring any of it back. */
const known = new Map<string, { readonly picture: KeptPicture; readonly file: File | undefined }>();
/** What is stored of this collage. */
const storedPictures = new Set<string>();
const storedOriginals = new Set<string>();
/** Stored pictures without the faces that were found since. Nobody has to wait for them: they can be found again. */
const withoutFaces = new Set<string>();
let writeFacesAt = 0;
/**
 * Their only file is the stored one. In WebKit that can't be read any more once it is deleted, and Undo would bring back a
 * photo without its original. So these wait until the page closes, or the next start.
 */
const onlyStored = new Set<string>();
/** Originals that can't be read any more. */
const lost = new Set<string>();
/** The page waits for their files. */
let silent: ReadonlyMap<string, File> = new Map();
/** For the originals that aren't stored yet. */
const checks = createFileChecks(() => void work());
const noteUnanswered = countTogether((count) => tell({ unanswered: count }));
/** Originals that could not be read back. They come last, so one of them doesn't hold up the others. */
const notReadBack = new Set<string>();
let needed: ReadonlySet<string> = new Set();
/** Photos that will take the place of others once they are stored whole. Until then the collage keeps those, or a page that closes would leave only small copies. */
const coming = new Set<string>();
let isComingAsked = false;
let waitingChoices: KeptCollage | undefined;
let choicesNumber = 0;
/** Something in `waitingChoices` was changed by the person. */
let isChanged = false;
/** Files that a note took out of this collage, and whether they still stay. See `FROM_NOTE`. */
const heldBack = new Set<string>();
let areHeldBack = true;
let hasRemovedEmptied = false;
/** New photos and images of this collage count from here. */
let numbersUsed = 0;
/** The collage as it was opened or last changed. */
let latest: KeptCollage | undefined;
/** Of the collage with its last choices. */
let waitingPicture: Blob | undefined;
/** When to remove what is no longer needed. */
const removeAt = new Map<string, number>();
let hasNoRoom = false;
let lookForRoomAt = 0;
/** Chromium goes on counting a file that was deleted as long as the page is there. This is how much it would count otherwise. */
let usageLater: number | undefined;
let hasDeletedRoom = false;
/** Ends when this tab lets go of its collage. */
let holding: Promise<unknown> = Promise.resolve();
let letGoOfCollage = () => {};
let isFailing = false;
/** When to try again after something could not be written or read back. Until all is written, the collage isn't kept. */
let writeAgainAt: number | undefined;
let lastPictureAt = 0;
let isWorking = false;
let isClosing = false;
/** Ends when the deleted collages are gone, while it closes. */
let isDeleting: Promise<unknown> = Promise.resolve();
/** The other collage of which a copy is being made. */
let copyingId: string | undefined;
/** Ends when that is done. */
let copying: Promise<void> = Promise.resolve();
let wakeTimer: ReturnType<typeof setTimeout> | undefined;
let toldState = "";
let isAskedWhenSettled = false;
/** Open in another tab when they were listed. */
const watched = new Set<string>();
let deleteTimer: ReturnType<typeof setTimeout> | undefined;
let asksForRoom = false;
let isWebKit = false;
const pack = (collage: KeptCollage) => packCollage(collage, isWebKit);
let onRoom = (_bytes: number | undefined) => {};
let toldRoom: Promise<number | undefined> | undefined;
let onPart = (_part: ArrayBuffer | undefined) => {};
let checkedFile: CollageInFile | undefined;

addEventListener("message", ({ data }: MessageEvent<KeepingRequest>) => {
  switch (data.task) {
    case "open":
      ({ asksForRoom, isWebKit } = data);
      return void open(data);
    case "tell room": return onRoom(data.bytes);
    case "keep choices": return keepChoices(data);
    case "finish": return finish(data.mayComeBack);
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
      onlyStored.delete(data.id);
      writeAgainAt = undefined;
      return void work();
    }
    case "keep coming":
      for (const id of data.ids) if (!needed.has(id)) coming.add(id);
      isComingAsked = true;
      return void work();
    case "note unanswered": return noteUnanswered(data.count);
    case "note silent":
      silent = new Map(data.ids.map((id) => [id, data.files.get(id) ?? silent.get(id)!]));
      return void work();
    case "send thumbnails": return void sendThumbnails(data.ids);
    case "keep collage picture":
      waitingPicture = data.picture;
      return void work();
    case "list other collages": return void tellOthers();
    case "delete other collage": return void deleteOther(data.other).catch(noteProblem).then(tellOthers);
    case "bring back other collage": return void bringBackOther(data.id).catch(noteProblem).then(tellOthers);
    case "copy other collage":
      if (copyingId === undefined) copying = copyOther(data.id);
      return;
    case "tell when settled":
      isAskedWhenSettled = true;
      return tellState();
    case "find originals": return void findOriginals(data);
    case "pack collage": return void packForFile().then((packed) => tell({ packed, number: data.number }));
    case "check file": return void checkFile(data.size).catch(problemWithFile).then((checked) => tell({ checked }));
    case "note file": return noteFile(data.changedAt);
    case "keep file": return void keepFile().catch(problemWithFile).then((keptFile) => tell({ keptFile }));
    case "remove kept file": return void removeCollage(data.id).catch(noteProblem).then(tellOthers);
    case "tell part": return onPart(data.part);
    case "start anew": return void startAnew().then(otherCount).catch(() => 0).then((count) => tell({ otherCountAfterStart: count }));
  }
});

// Opening

const noteProblem = (error: unknown) => console.warn("The kept collages can’t be changed:", error);

async function open({ wantedId, lastOpenId, left, added, inSecond, hasSecond, isBack }: Extract<KeepingRequest, { task: "open" }>): Promise<void> {
  let opened: OpenedCollage = { collageId: "", missing: [], isReload: false, isRepaired: false, hasNewer: false, otherCount: 0, hasFailed: false };
  try {
    database = await openDatabase(inSecond ? SECOND_STORAGE : FIRST_STORAGE);
    tell({ isReading: true });
    for (const each of left) await storeLeft(each, each.collageId === wantedId, inSecond || hasSecond).catch(noteProblem); // The next start tries again.
    try {
      opened = await openCollage(wantedId, lastOpenId, isBack);
    } catch (error) {
      console.warn("The last collage can’t be opened:", error);
      await startAnew();
      opened = { ...opened, collageId, otherCount: await otherCount().catch(() => 0), hasFailed: true };
    }
  } catch (error) {
    console.warn("The collage can’t be kept:", error);
    database = undefined;
    isFailing = true;
  }
  if (added && database && !isBack) opened = { ...opened, notAdded: await namesNotIn(added).catch(() => []) };
  tell({ opened });
  if (!isBack) await sendThumbnails([...needed].filter((id) => known.get(id)?.picture.small)); // In the order of the collage.
  void removeDeleted().catch(noteProblem);
  void removeUnneededOfOthers().catch(noteProblem);
  void work();
  if (hasSecond && database) await takeInSecond().catch(noteProblem); // The next start tries again.
}

/** The other tab can have given an id again, so the name counts too. */
async function namesNotIn({ collageId: id, photos }: AddedPhotos): Promise<string[]> {
  const { choices, photoNames } = ((await lookAt(id))?.value ?? {}) as Partial<KeptCollage>;
  const nameOf = new Map((choices?.photoIds ? photoIdsOfAllPages(choices) : []).map((photoId, i) => [photoId, photoNames?.[i]]));
  return photos.filter((photo) => nameOf.get(photo.id) !== photo.name).map(({ name }) => name);
}

/** After opening, because the originals can take minutes. */
async function takeInSecond(): Promise<void> {
  const second = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(SECOND_STORAGE, 1);
    request.onupgradeneeded = () => createStores(request.result);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const collageIds = () => stored<string[]>("collages", (collages) => collages.getAllKeys(), second);
  const ownersIn = async (name: "pictures" | "originals") => (await stored<[string, string][]>(name, (files) => files.getAllKeys(), second)).map(([owner]) => owner);
  /** Also those of which only files are there, because a page went before it stored the collage. */
  const allIds = async () => new Set([...(await collageIds()), ...(await ownersIn("pictures")), ...(await ownersIn("originals"))].filter((id) => !MARKS.has(id)));
  const deletedIds = new Set((await stored<[string, string][]>("pictures", (pictures) => pictures.getAllKeys(ofCollage(DELETED)), second)).map(([, id]) => id));
  const counts = { count: 0, leftOutCount: 0, failedCount: 0 };
  const takeInOne = async (id: string) => {
    const packed = await stored<PackedCollage | undefined>("collages", (collages) => collages.get(id), second);
    if (packed && !deletedIds.has(id)) {
      const result = await takeIn(second, id, packed).catch((error): "failedCount" => {
        noteProblem(error);
        return "failedCount";
      });
      if (result) counts[result]++;
      if (result === "leftOutCount" || result === "failedCount" || (await copiedInPart(id))) return;
    }
    await removeCollage(id, second);
    await write(["pictures"], (stores) => stores("pictures").delete([TAKEN_IN, id]));
  };
  // One that is open in another tab stays until a later start. This tab holds its own, so nobody can have the lock.
  for (const id of await allIds()) await (id === collageId ? takeInOne(id) : whileFree(id, () => takeInOne(id))).catch(noteProblem);
  if (isClosing) return;
  tell({ takenIn: { ...counts, isSecondEmpty: (await allIds()).size === 0 } });
  second.close();
  if (counts.count > 0) await tellOthers();
}

/**
 * With its own bytes. A file that is stored once more can't be read in WebKit when the page that did so also deletes the first one, until
 * the browser is started anew. Looking at it before doesn't tell.
 */
async function madeAnew(file: Blob): Promise<Blob> {
  const bytes = await file.arrayBuffer();
  return file instanceof File ? new File([bytes], file.name, { type: file.type, lastModified: file.lastModified }) : new Blob([bytes], { type: file.type });
}

async function copiedInPart(id: string): Promise<CopiedInPart | undefined> {
  const mark = await stored<string | CopiedInPart | undefined>("pictures", (all) => all.get([TAKEN_IN, id]));
  return typeof mark === "object" ? mark : undefined;
}

/**
 * The collage comes last. Before that, the next start deletes what is there. Returns what to count it as. Undefined when it was here
 * already. Files that can't be read are left out, and don't keep the others from the person.
 */
async function takeIn(second: IDBDatabase, id: string, packed: PackedCollage): Promise<"count" | "leftOutCount" | undefined> {
  const filesIn = async (name: "pictures" | "originals") => {
    const keys = await stored<[string, string][]>(name, (files) => files.getAllKeys(ofCollage(id)), second);
    const files = await stored<Blob[]>(name, (all) => all.getAll(ofCollage(id)), second);
    return keys.map((key, i) => [key, files[i]!] as const);
  };
  const [pictures, originals] = [await filesIn("pictures"), await filesIn("originals")];
  // An original can come without a change of the collage.
  const likeness = `${packed.changedAt} ${pictures.length} ${originals.length}`;
  if ((await stored<unknown>("pictures", (all) => all.get([TAKEN_IN, id]))) === likeness) return undefined;
  const before = await copiedInPart(id);
  if (before?.likeness === likeness) {
    if (!(await lookAt(before.into))) { // Deleted, so nobody waits for the rest.
      await write(["pictures"], (stores) => stores("pictures").delete([TAKEN_IN, id]));
      return undefined;
    }
    // All of it, because the first part can often be read where the rest can't (#1092).
    for (const [name, fileId] of before.unread) if (!(await stored<Blob>(name, (files) => files.get([id, fileId]), second).then(madeAnew).catch(() => undefined))) return undefined;
  }
  if (!(await hasRoomFor([...pictures, ...originals].reduce((bytes, [, { size }]) => bytes + size, 0)))) return "leftOutCount";
  const marks = await Promise.all([COLLAGE_PICTURE, UNNEEDED, FROM_NOTE].map(async (mark) => [mark, await stored<unknown>("pictures", (all) => all.get([mark, id]), second)] as [string, unknown]));
  const copy = async (name: "pictures" | "originals", files: typeof pictures) => {
    if (isClosing) throw new Error("Quilto is closing");
    const made = await Promise.all(files.map(async ([[, fileId], file]) => ({ fileId, file: await madeAnew(file).catch((error: unknown) => {
      if (isClosing) throw error; // It isn't because of the file.
      unread.push([name, fileId]);
    }) })));
    const readable = made.flatMap(({ fileId, file }) => (file ? [[[newId, fileId] as IDBValidKey, file] as const] : []));
    if (readable.length > 0) await keep(name, readable);
  };
  const unread: CopiedInPart["unread"][number][] = [];
  const { data } = packed;
  const collage = { ...packed, data: data instanceof Blob ? ((await madeAnew(data)) as typeof data) : data };
  for (const mark of marks) if (mark[1] instanceof Blob) mark[1] = await madeAnew(mark[1]).catch(() => undefined); // The list shows its first photos then.
  // The one that is here may have been changed as well, so it stays beside this one.
  const newId = (await lookAt(id)) ? crypto.randomUUID() : id;
  const copyAll = async () => {
    try {
      for (let i = 0; i < pictures.length; i += SMALL_COPIES_PER_WRITE) await copy("pictures", pictures.slice(i, i + SMALL_COPIES_PER_WRITE));
      for (const original of originals) await copy("originals", [original]);
      if (unread.length === pictures.length + originals.length) throw new Error("None of its files can be read now");
      await keep("collages", [[newId, collage]], (stores) => {
        for (const [mark, value] of marks) if (value !== undefined) stores("pictures").put(value, [mark, newId]);
        stores("pictures").put(unread.length > 0 ? ({ likeness, into: newId, unread } satisfies CopiedInPart) : likeness, [TAKEN_IN, id]);
      });
    } catch (error) {
      await removeCollage(newId).catch(noteProblem);
      throw error;
    }
  };
  // Another tab that starts now would delete files without a collage, if nobody had the new one.
  await (newId === id ? copyAll() : navigator.locks.request(lockName(newId), copyAll));
  return "count";
}

async function sendThumbnails(ids: readonly string[]): Promise<void> {
  const sentFor = collageId;
  for (let i = 0; i < ids.length; i += THUMBNAILS_PER_MESSAGE) {
    const thumbnails = await Promise.all(ids.slice(i, i + THUMBNAILS_PER_MESSAGE).map(async (id) => {
      const bytes = known.get(id)?.picture.small;
      return { id, bitmap: bytes ? await createImageBitmap(imageOf(bytes)).catch(() => null) : null };
    }));
    if (collageId !== sentFor) return thumbnails.forEach(({ bitmap }) => bitmap?.close());
    postMessage({ thumbnails } satisfies KeepingNews, { transfer: thumbnails.flatMap(({ bitmap }) => bitmap ?? []) });
  }
}

/**
 * Stores what somebody did right before leaving. A note doesn't count when it leaves out what its page never had in this collage, nor
 * when it also needs a file that isn't stored, such as one that replaced another. Then both would be gone.
 */
async function storeLeft({ collageId: id, changedAt, had, ...left }: LeftChoices, waits: boolean, hasOther: boolean): Promise<void> {
  const options: LockOptions = waits ? { signal: AbortSignal.timeout(WAIT_FOR_LAST_MS) } : { ifAvailable: true };
  await navigator.locks.request(lockName(id), options, async (lock) => {
    if (!lock) return; // Another tab has it, and stores what is newer.
    const stored = await lookAt(id);
    if (!stored && hasOther) return; // It is about a collage in the other storage.
    if (stored && !stored.isNewer && stored.changedAt < changedAt) {
      if (stored.value === undefined) return; // It may be readable next time.
      const collage = { ...(stored.value as KeptCollage), ...left, format: KEPT_FORMAT, changedAt, sameSince: undefined } as const;
      const files = await fileIdsOf(id);
      const read = readCollage(collage, files);
      const before = readCollage(stored.value, files);
      if (read.kind === "newer" || read.isRepaired || before.kind === "newer") console.warn("The last change can’t be used");
      else {
        const neededThen = pictureIdsOf(read.choices);
        const leaves = [...pictureIdsOf(before.choices)].filter((fileId) => files.has(fileId) && !neededThen.has(fileId));
        const isSure = leaves.every((fileId) => had.includes(fileId)) && (leaves.length === 0 || [...neededThen].every((fileId) => files.has(fileId)));
        if (!isSure) console.warn("The last change would lose photos");
        else if (neededThen.size === 0) await write(["pictures"], (stores) => stores("pictures").put("all", [FROM_NOTE, id]));
        else await keep("collages", [[id, pack(collage)]], (stores) => {
          stores("pictures").delete([COLLAGE_PICTURE, id]);
          if (leaves.length > 0) stores("pictures").put("some", [FROM_NOTE, id]);
        });
      }
    }
    tell({ leftAreDone: [id] });
  });
}

/** Of which something is stored, a small copy or the original. */
async function fileIdsOf(id: string): Promise<Set<string>> {
  const keys = await Promise.all((["pictures", "originals"] as const).map((name) => stored<[string, string][]>(name, (files) => files.getAllKeys(ofCollage(id)))));
  return new Set(keys.flat().map(([, fileId]) => fileId));
}

/** The collages that a note took photos out of. */
async function notedCollages(): Promise<ReadonlyMap<string, "some" | "all">> {
  const taken = new Map<string, "some" | "all">();
  for (const key of await stored<[string, string][]>("pictures", (pictures) => pictures.getAllKeys(ofCollage(FROM_NOTE)))) {
    const what = await stored<"some" | "all" | undefined>("pictures", (pictures) => pictures.get(key));
    if (what) taken.set(key[1], what);
  }
  return taken;
}

async function openCollage(wantedId: string | undefined, lastOpenId: string | undefined, isBack: boolean): Promise<OpenedCollage> {
  if (wantedId === undefined) await untilClosedTabsAreGone(openIds, WAIT_FOR_LAST_MS);
  const openElsewhere = await openIds();
  // Undo went with the page. Before collages are read, or the browser would leave their files on the disk for longer.
  if (openElsewhere.size === 0) await removeDeleted(0).catch(noteProblem);
  const collages = await keptCollages();
  // A new tab beside another one is for a new collage, or one of the list.
  const opensLast = wantedId === undefined && !collages.some(({ id }) => openElsewhere.has(id));
  const candidates = opensLast && lastOpenId === undefined ? collages : collages.filter(({ id }) => id === (opensLast ? lastOpenId : wantedId));
  let mine: StoredCollage | undefined;
  for (const { id, isNewer } of candidates) {
    if (isNewer) continue;
    if (!(await hold(id, id === wantedId))) break;
    mine = await lookAt(id); // Another tab can have changed it before this one had it.
    if (mine && !mine.isNewer && !mine.isDeleted) break;
    mine = undefined;
    await letGo();
  }
  collageId = mine?.id ?? crypto.randomUUID();
  if (!mine) await hold(collageId, false);
  await removeOrphans().catch(noteProblem); // The next visit tries again.
  const found = { collageId, isReload: collageId === wantedId, hasNewer: collages.some(({ isNewer }) => isNewer), otherCount: collages.filter(({ id, isNewer }) => id !== collageId && !isNewer).length, hasFailed: false };
  if (!mine) return { ...found, missing: [], isRepaired: false };
  tell({ isComing: true, hasPages: hasPages(mine.value) });

  const isNoted = (await stored<IDBValidKey | undefined>("pictures", (pictures) => pictures.getKey([UNNEEDED, collageId]))) !== undefined;
  const pictureIds = (await stored<[string, string][]>("pictures", (pictures) => pictures.getAllKeys(ofCollage(collageId)))).map(([, id]) => id);
  const pictures = await stored<unknown[]>("pictures", (all) => all.getAll(ofCollage(collageId)));
  const originalIds = (await stored<[string, string][]>("originals", (originals) => originals.getAllKeys(ofCollage(collageId)))).map(([, id]) => id);
  const originals = await stored<unknown[]>("originals", (all) => all.getAll(ofCollage(collageId)));
  for (const id of pictureIds) storedPictures.add(id);
  for (const id of originalIds) storedOriginals.add(id);
  const pictureOf = new Map<string, KeptPicture | undefined>();
  /** They stay stored, because the next visit may be able to read them. */
  const unreadable = new Map<string, ReturnType<typeof fileOfPacked>>();
  await Promise.all(pictureIds.map(async (id, i) => {
    try {
      pictureOf.set(id, await unpackPicture(pictures[i]));
    } catch {
      unreadable.set(id, fileOfPacked(pictures[i] as Blob));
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
  ({ copiedWords, inFileAt } = read);
  // Files can still be there that the collage doesn't need any more.
  numbersUsed = Math.max(read.numbersUsed, numbersUsedBy([...pictureIdsOf(read.choices), ...storedPictures, ...storedOriginals]));
  const missing = photoIdsOfAllPages(read.choices).filter((id) => !usable.has(id));
  const choices = missing.length > 0 ? withoutPhotos(read.choices, new Set(missing), "lost") : read.choices;
  const places = placesWithout(read.places, read.choices, choices);
  latest = { format: KEPT_FORMAT, changedAt: read.changedAt, sameSince: read.sameSince, choices, photoNames: photoIdsOfAllPages(choices).map((id) => nameOf.get(id) ?? ""), places, copiedWords, inFileAt, numbersUsed };
  needed = pictureIdsOf(choices);
  const unneeded = [...storedPictures, ...storedOriginals].filter((id) => !needed.has(id));
  if ((await notedCollages()).has(collageId)) for (const id of unneeded) heldBack.add(id);
  else if (!isBack) await remove(unneeded, isNoted).catch(noteProblem); // The steps that could bring them back are gone.

  const openedPictures = [...(isBack ? usable : needed)].filter((id) => usable.has(id)).map((id): OpenedPicture => {
    const picture = pictureOf.get(id);
    const stored = fileOf.get(id);
    const seen = picture ?? unreadable.get(id);
    const original = stored instanceof Blob && isWhole(stored.size, seen?.fileSize) ? stored : undefined;
    if (!original) storedOriginals.delete(id); // Its file can be added again.
    const name = picture?.name ?? (nameOf.get(id) || "photo");
    // Its own date, also when the picture can't be read now, or the photo would be another one from then on.
    const lastModified = original instanceof File ? original.lastModified : (seen?.fileDate ?? 0);
    const file = original ? new File([original], name, { type: original.type, lastModified }) : undefined;
    if (picture) known.set(id, { picture, file });
    if (file) onlyStored.add(id);
    if (picture && isAbsent({ id, picture, file })) return { id, small: false, name, fileSize: picture.fileSize, fileDate: picture.fileDate, isAbsent: true };
    const { small, ...rest } = picture ?? {};
    return { ...rest, id, small: small !== undefined, name, ...unreadable.get(id), ...(file ? { file } : unreadable.has(id) && { isUnreadable: true }) };
  });
  for (let i = 0; i < openedPictures.length; i += PICTURES_PER_MESSAGE) tell({ pictures: openedPictures.slice(i, i + PICTURES_PER_MESSAGE) });
  // So it is said only once.
  if (!isBack && (missing.length > 0 || read.isRepaired)) waitingChoices = latest;
  const missingNames = missing.map((id) => nameOf.get(id) ?? "");
  if (needed.size === 0) return { ...found, numbersUsed, changedAt: read.changedAt, missing: missingNames, isRepaired: false };
  return { ...found, numbersUsed, choices, changedAt: read.changedAt, places, missing: missingNames, isRepaired: read.isRepaired, inFile: inFileAt === undefined ? "nothing" : inFileAt === lastChangeOf(read) && waitingChoices === undefined ? "this" : "earlier" };
}

/** The last changed first. Without reading what is in them, because there can be many. */
async function allCollages(): Promise<Omit<StoredCollage, "value">[]> {
  const ids = await stored<string[]>("collages", (collages) => collages.getAllKeys());
  const all = await stored<Partial<PackedCollage>[]>("collages", (collages) => collages.getAll());
  const deletedAt = await deletionTimes();
  const noted = await notedCollages();
  return ids.flatMap((id, i) => (noted.get(id) === "all" ? [] : [{ id, all: all[i] }])).map(({ id, all }) => ({ id, isDeleted: deletedAt.has(id), ...headOf(all) })).sort((a, b) => b.changedAt - a.changedAt);
}

/** A collage file has this as its time, so that only opening another page doesn't make it an earlier one. */
const lastChangeOf = ({ changedAt, sameSince }: { readonly changedAt: number; readonly sameSince?: number | undefined }) => sameSince ?? changedAt;

const keptCollages = async () => (await allCollages()).filter(({ isDeleted }) => !isDeleted);

/** Of a stored collage, without its data. */
function headOf(packed: Partial<PackedCollage> | undefined): { isNewer: boolean; changedAt: number; sameSince: number | undefined } {
  const { format, changedAt, sameSince } = packed ?? {};
  return { isNewer: typeof format === "number" && isTooNew(format), changedAt: isDate(changedAt) ? changedAt : 0, sameSince: isDate(sameSince) ? sameSince : undefined };
}

/** Of the deleted collages that can still be brought back. */
async function deletionTimes(): Promise<ReadonlyMap<string, number>> {
  const ids = (await stored<[string, string][]>("pictures", (pictures) => pictures.getAllKeys(ofCollage(DELETED)))).map(([, id]) => id);
  const times = await stored<number[]>("pictures", (pictures) => pictures.getAll(ofCollage(DELETED)));
  return new Map(ids.map((id, i) => [id, times[i]!]));
}

interface StoredCollage {
  readonly id: string;
  /** For `readCollage`. Undefined when it can't be read now. */
  readonly value: unknown;
  readonly isNewer: boolean;
  readonly isDeleted: boolean;
  readonly changedAt: number;
  readonly sameSince: number | undefined;
}

/** Whether it has several pages, before anything of it is read. It can be broken. */
const hasPages = (value: unknown): boolean => Boolean((value as { readonly choices?: { readonly pages?: unknown } } | undefined)?.choices?.pages);

/** Undefined when it is gone. */
async function lookAt(id: string): Promise<StoredCollage | undefined> {
  const packed = await stored<Partial<PackedCollage> | undefined>("collages", (collages) => collages.get(id));
  return packed && { id, value: await unpackCollage(packed).catch(() => undefined), isDeleted: (await deletionTimes()).has(id), ...headOf(packed) };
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

/** The collages that some tab has, also this one. Without taking a lock, or two that ask at once would take each other for an open tab. */
async function openIds(): Promise<ReadonlySet<string>> {
  const { held = [] } = await navigator.locks.query();
  return new Set(held.flatMap(({ name }) => (name?.startsWith(LOCK_NAME) ? [name.slice(LOCK_NAME.length)] : [])));
}

/** Runs while no tab has the collage open. */
async function whileFree(id: string, run: () => Promise<void>): Promise<void> {
  await navigator.locks.request(lockName(id), { ifAvailable: true }, (lock) => (lock ? run() : undefined));
}

/** Pictures of a collage that lost all its photos and was then not opened again. */
async function removeOrphans(): Promise<void> {
  const keys = [
    ...(await stored<[string, string][]>("pictures", (pictures) => pictures.getAllKeys())),
    ...(await stored<[string, string][]>("originals", (originals) => originals.getAllKeys())),
  ];
  const noted = await notedCollages();
  const stillThere = async () => new Set(await stored<string[]>("collages", (collages) => collages.getAllKeys()));
  // The lock only for these, or a collage would seem open to a tab that looks for one now.
  const withOwner = (await stillThere()).add(collageId);
  for (const id of new Set(keys.map(([owner]) => owner)))
    if (!withOwner.has(id) && !MARKS.has(id) && !noted.has(id)) await whileFree(id, async () => {
      if (!(await stillThere()).has(id)) await removeCollage(id);
    });
}

/**
 * Undo went with the page that had such a collage, unless some tab still has it. A page that Back could show ends when a start
 * asks which collages are open, and lets go of its collage a moment later. So this waits.
 */
async function removeUnneededOfOthers(): Promise<void> {
  const ids = (await stored<[string, string][]>("pictures", (pictures) => pictures.getAllKeys(ofCollage(UNNEEDED)))).map(([, id]) => id);
  for (const id of ids) {
    if (id === collageId) continue;
    let isFree = false;
    await navigator.locks.request(lockName(id), { signal: AbortSignal.timeout(WAIT_FOR_LAST_MS) }, () => {
      isFree = true;
      return removeUnneededOf(id);
    }).catch((error: unknown) => isFree && noteProblem(error)); // Otherwise a tab has it.
  }
}

/** Files are only deleted when what is stored of the collage says clearly that it doesn't need them. */
async function removeUnneededOf(id: string): Promise<void> {
  const collage = await lookAt(id);
  if (!collage) return write(["pictures"], (stores) => stores("pictures").delete([UNNEEDED, id]));
  if (collage.value === undefined || collage.isNewer || (await notedCollages()).has(id)) return;
  const fileIds = await fileIdsOf(id);
  const read = readCollage(collage.value, fileIds);
  if (read.kind === "newer" || read.isRepaired) return;
  const neededThere = pictureIdsOf(read.choices);
  await write(["pictures", "originals"], (stores) => {
    deletePictures(stores, id, [...fileIds].filter((fileId) => !neededThere.has(fileId)));
    stores("pictures").delete([UNNEEDED, id]);
  });
}

// The list of the others

type ListedContents = Omit<OtherCollage, "id" | "isOpen" | "isDeleted" | "isCopying" | "picture">;

/** What was read for the list. Reading them all again would take seconds with many collages. */
const listed = new Map<string, ListedContents>();

const otherCount = async () => (await keptCollages()).filter(({ id, isNewer }) => id !== collageId && !isNewer).length;

async function otherCollages(): Promise<OtherCollage[]> {
  const open = await openIds();
  const pictures = await collagePictures();
  const others: OtherCollage[] = [];
  for (const { id, changedAt, isNewer, isDeleted } of await allCollages()) {
    if (id === collageId || isNewer) continue;
    const picture = pictures.get(id);
    const before = listed.get(id);
    // Small copies that are missing can still come.
    const isUsable = before?.changedAt === changedAt && (picture || before.firstPhotos.length === Math.min(before.photoCount, LISTED_PHOTOS));
    // One that can't be read is in the list too, or nobody could delete it.
    const unread: ListedContents = { changedAt, photoCount: 0, pageCount: 1, words: undefined, isCopy: false, firstPhotos: [] };
    const contents = isUsable ? before : await contentsOf(id, picture ? 0 : LISTED_PHOTOS).catch((error: unknown) => (noteProblem(error), unread));
    if (!contents) continue;
    if (contents !== unread) listed.set(id, contents);
    others.push({ ...contents, id, picture, isOpen: open.has(id) && id !== copyingId, isDeleted, isCopying: id === copyingId });
  }
  return others;
}

async function collagePictures(): Promise<ReadonlyMap<string, Blob>> {
  const ids = (await stored<[string, string][]>("pictures", (pictures) => pictures.getAllKeys(ofCollage(COLLAGE_PICTURE)))).map(([, id]) => id);
  const pictures = await stored<unknown[]>("pictures", (pictures) => pictures.getAll(ofCollage(COLLAGE_PICTURE)));
  return new Map(ids.flatMap((id, i) => (pictures[i] instanceof Blob ? [[id, pictures[i]] as const] : [])));
}

/** Undefined when it is gone. */
async function contentsOf(id: string, listedPhotos: number): Promise<ListedContents | undefined> {
  const collage = await lookAt(id);
  if (!collage) return undefined;
  const read = readCollage(collage.value, new Set());
  const photoIds = read.kind === "collage" ? photoIdsOfAllPages(read.choices) : [];
  const words = read.kind === "collage" ? wordsOf(read.choices) : undefined;
  return {
    changedAt: collage.changedAt, photoCount: photoIds.length || (await storedPhotoCount(id)), pageCount: read.kind === "collage" ? pageCount(read.choices) : 1, words, isCopy: read.kind === "collage" && read.copiedWords === (words ?? ""),
    firstPhotos: await smallCopiesOf(id, photoIds.slice(0, listedPhotos)),
  };
}

/** Of the first page that has any, so that it doesn't change with the open page. */
const wordsOf = (choices: CollageChoices) => textsForName(textsOfAllPages(choices))[0]?.words;

/** Leaves out what can't be read. */
async function smallCopiesOf(id: string, photoIds: readonly string[]): Promise<Blob[]> {
  const pictures = await Promise.all(photoIds.map(async (photoId) => unpackPicture(await stored<unknown>("pictures", (pictures) => pictures.get([id, photoId]))).catch(() => undefined)));
  return pictures.flatMap((picture) => (picture?.small ? [imageOf(picture.small)] : []));
}

const imageOf = (bytes: Uint8Array<ArrayBuffer>) => new Blob([bytes], { type: bytes[0] === 0x89 ? "image/png" : "image/jpeg" });

/** Marks it, so the next start deletes it when the page is closed before its time is up. */
async function deleteOther({ id, changedAt }: OtherCollage): Promise<void> {
  await whileFree(id, async () => {
    const packed = await stored<PackedCollage | undefined>("collages", (collages) => collages.get(id));
    if (!packed || id === collageId || headOf(packed).changedAt !== changedAt) return;
    // Without room for that it goes at once, because it may be deleted to make room.
    await write(["pictures"], (stores) => stores("pictures").put(Date.now(), [DELETED, id])).catch(() => removeCollage(id));
  });
  await removeDeleted();
}

function bringBackOther(id: string): Promise<void> {
  return whileFree(id, () => write(["pictures"], (stores) => stores("pictures").delete([DELETED, id])));
}

async function copyOther(id: string): Promise<void> {
  copyingId = id;
  void tellOthers();
  const copyId = crypto.randomUUID();
  let copied: CopiedCollage = { hasNoRoom: false };
  try {
    // Another tab that starts now would delete files without a collage, if nobody had the new one.
    await navigator.locks.request(lockName(copyId), () => whileFree(id, async () => void (copied = await copyTo(copyId, id))));
  } catch (error) {
    noteProblem(error);
  }
  copyingId = undefined;
  if (isClosing) return;
  await tellOthers();
  tell({ copied });
  tellState();
}

/** The collage comes last. Before that, the next start deletes what is there. */
async function copyTo(copyId: string, id: string): Promise<CopiedCollage> {
  const collage = await lookAt(id);
  if (collage?.value === undefined || collage.isNewer || collage.isDeleted) return { hasNoRoom: false };
  const filesIn = async (name: "pictures" | "originals") => {
    const ids = (await stored<[string, string][]>(name, (files) => files.getAllKeys(ofCollage(id)))).map(([, fileId]) => fileId);
    const files = await stored<unknown[]>(name, (all) => all.getAll(ofCollage(id)));
    return ids.flatMap((fileId, i) => (files[i] instanceof Blob ? [[fileId, files[i]] as const] : []));
  };
  const all = { pictures: await filesIn("pictures"), originals: await filesIn("originals") };
  const read = readCollage(collage.value, new Set([...all.pictures, ...all.originals].map(([fileId]) => fileId)));
  if (read.kind === "newer") return { hasNoRoom: false };
  // Not what left the collage a moment ago.
  const neededThere = pictureIdsOf(read.choices);
  const pictures = all.pictures.filter(([fileId]) => neededThere.has(fileId));
  const originals = all.originals.filter(([fileId]) => neededThere.has(fileId));
  if (!(await hasRoomFor([...pictures, ...originals].reduce((bytes, [, file]) => bytes + file.size, 0)))) return { hasNoRoom: true };
  let last: Blob | undefined;
  const copy = async (name: "pictures" | "originals", files: typeof pictures) => {
    if (isClosing) throw new Error("Quilto is closing");
    last = files.at(-1)![1];
    await keep(name, files.map(([fileId, file]) => [[copyId, fileId], file]));
  };
  try {
    for (let i = 0; i < pictures.length; i += SMALL_COPIES_PER_WRITE) await copy("pictures", pictures.slice(i, i + SMALL_COPIES_PER_WRITE));
    for (const original of originals) await copy("originals", [original]);
    const picture = await stored<Blob | undefined>("pictures", (files) => files.get([COLLAGE_PICTURE, id]));
    // As it is stored, with its places, so it looks the same.
    const packed = pack({ ...(collage.value as KeptCollage), changedAt: Date.now(), sameSince: undefined, copiedWords: wordsOf(read.choices) ?? "", inFileAt: undefined });
    await keep("collages", [[copyId, packed]], (stores) => picture && stores("pictures").put(picture, [COLLAGE_PICTURE, copyId]));
    return { id: copyId, hasNoRoom: false };
  } catch (error) {
    noteProblem(error);
    await removeCollage(copyId).catch(noteProblem);
    // Browsers have several names for a full disk. Then the file itself can still be read.
    return { hasNoRoom: !isClosing && !(error instanceof NotReadBack) && last !== undefined && (await canRead(last)) };
  }
}

/** Removes what was deleted that long ago, and comes back for the rest. */
async function removeDeleted(afterMs = BRING_BACK_MS): Promise<void> {
  clearTimeout(deleteTimer);
  let next = Infinity;
  for (const id of (await deletionTimes()).keys()) {
    const timeLeft = async () => {
      const deletedAt = (await deletionTimes()).get(id);
      return deletedAt === undefined ? Infinity : Math.min(afterMs, deletedAt + afterMs - Date.now()); // The clock can have been set back.
    };
    const left = await timeLeft();
    if (left > 0) next = Math.min(next, left);
    else await whileFree(id, async () => {
      if ((await timeLeft()) <= 0) await removeCollage(id);
    });
  }
  if (next < Infinity) deleteTimer = setTimeout(() => void removeDeleted().catch(noteProblem).then(tellOthers), next);
}

/** Its tab may close, or, after a reload, the page before this one may still be on its way out. */
function listAgainWhenFree(id: string): void {
  if (watched.has(id)) return;
  watched.add(id);
  void navigator.locks.request(lockName(id), () => void watched.delete(id)).then(tellOthers);
}

async function tellOthers(): Promise<void> {
  try {
    if (!database) return;
    const others = await otherCollages();
    tell({ others });
    for (const { id, isOpen } of others) if (isOpen) listAgainWhenFree(id);
  } catch (error) {
    noteProblem(error);
  }
}

/** Leaves the collage of this tab as it is stored, and keeps the next one under a new id. */
async function startAnew(): Promise<void> {
  if (waitingChoices) void writeChoices().catch(() => {}); // Still under its own id.
  const lettingGo = letGo();
  collageId = crypto.randomUUID();
  copiedWords = inFileAt = undefined;
  numbersUsed = 0;
  needed = new Set();
  silent = new Map();
  waitingChoices = latest = waitingPicture = undefined;
  isFailing = !database;
  writeAgainAt = undefined;
  for (const memory of [known, storedPictures, storedOriginals, withoutFaces, onlyStored, lost, notReadBack, removeAt, heldBack, coming]) memory.clear();
  noteComing();
  isChanged = false;
  areHeldBack = true;
  tell({ collageId });
  toldState = ""; // The page didn't take it for the next collage.
  await hold(collageId, false);
  await lettingGo; // Before that, it would seem open in another tab.
}

function removeCollage(id: string, from = database!): Promise<void> {
  return write(["collages", "pictures", "originals"], (stores) => {
    stores("collages").delete(id);
    stores("pictures").delete(ofCollage(id));
    stores("pictures").delete([DELETED, id]);
    stores("pictures").delete([COLLAGE_PICTURE, id]);
    stores("pictures").delete([UNNEEDED, id]);
    stores("pictures").delete([FROM_NOTE, id]);
    stores("originals").delete(ofCollage(id));
  }, from);
}

// Keeping

function keepChoices({ choices, photoNames, places, number, isChange, isSame }: Extract<KeepingRequest, { task: "keep choices" }>): void {
  const before = needed;
  needed = pictureIdsOf(choices);
  numbersUsed = Math.max(numbersUsed, numbersUsedBy(needed));
  const sameSince = isSame && latest ? lastChangeOf(latest) : undefined;
  waitingChoices = latest = { format: KEPT_FORMAT, changedAt: Date.now(), sameSince, choices, photoNames, places, copiedWords, inFileAt, numbersUsed };
  choicesNumber = number;
  if (isChange) {
    isChanged = true;
    areHeldBack = false;
  }
  waitingPicture = undefined;
  // Photos that came or went can have changed what fits.
  if (needed.size !== before.size || [...needed].some((id) => !before.has(id))) hasNoRoom = false;
  writeAgainAt = undefined; // What the person does is tried at once.
  for (const id of needed) {
    removeAt.delete(id);
    coming.delete(id);
  }
  removeLaterIfUnneeded([...storedPictures, ...storedOriginals].filter((id) => !removeAt.has(id)));
  void work();
}

/** Without waiting for an original that is being copied. */
function finish(mayComeBack: boolean): void {
  if (!database) return;
  if (!mayComeBack) for (const id of coming) removeAt.set(id, 0);
  if (withoutFaces.size > 0) void writeFaces().catch(() => {});
  if (waitingChoices) void writeChoices(mayComeBack ? [] : [...removeAt.keys()]).catch(() => {});
  else if (!mayComeBack) void removeUnneeded(Infinity).catch(() => {});
}

/** What is being written now ends first, so nothing comes after the removing. Originals that wait are not begun any more. */
function prepareToClose(): void {
  isClosing = true;
  writeFacesAt = 0;
  for (const id of coming) removeAt.set(id, 0);
  for (const id of removeAt.keys()) removeAt.set(id, 0);
  isDeleting = !database ? Promise.resolve() : Promise.all([removeDeleted(0).catch(noteProblem), copying]);
  if (!isWorking) void work();
}

/** One thing at a time, the most important first. */
async function work(): Promise<void> {
  if (isWorking) return tellState();
  if (!database || (!isClosing && Date.now() < (writeAgainAt ?? 0))) {
    if (isClosing) tell({ isReadyToClose: true });
    noteComing();
    return tellState();
  }
  isWorking = true;
  clearTimeout(wakeTimer);
  writeAgainAt = undefined;
  let owner = "";
  let tried: KeptCollage | undefined;
  let hasFailed = false;
  let isToTryNow = false;
  const isLastTry = isClosing;
  try {
    do {
      tellState();
      owner = collageId;
      tried = waitingChoices;
    } while (await doNext());
    if (!isWaitingToWrite()) isFailing = !database;
  } catch (error) {
    console.warn("The collage can’t be kept:", error);
    isFailing ||= owner === collageId || !database;
    hasFailed = true;
    isToTryNow = waitingChoices !== tried || isClosing !== isLastTry;
  }
  isWorking = false;
  if (hasFailed) noteComing(); // The collage doesn't wait for them any longer.
  // Meanwhile the page started another collage, changed this one or wants to close.
  if (owner !== collageId || isToTryNow) return work();
  tellState();
  // Nobody may touch the page any more, so this can't wait for the next change.
  if (hasFailed && database && !isClosing) {
    clearTimeout(wakeTimer);
    writeAgainAt = Date.now() + LOOK_FOR_ROOM_MS;
    wakeTimer = setTimeout(() => {
      writeAgainAt = undefined; // Whatever the clock says, which can have been set back.
      void work();
    }, LOOK_FOR_ROOM_MS);
  }
  if (isClosing) void isDeleting.then(() => tell({ isReadyToClose: true }));
}

/** The page waits for this. */
function noteComing(): void {
  if (!isComingAsked) return;
  isComingAsked = false;
  tell({ haveComingBeenKept: true });
}

const isComingWaiting = () => !hasNoRoom && !isClosing && [...coming].some((id) => !storedOriginals.has(id) && !notReadBack.has(id) && canStillAnswer(id) && !isHeldUp(id));

async function doNext(): Promise<boolean> {
  if (waitingChoices) {
    await writeChoices();
    return true;
  }
  if (waitingPicture) {
    const picture = waitingPicture;
    waitingPicture = undefined;
    await write(["pictures"], (stores) => stores("pictures").put(picture, [COLLAGE_PICTURE, collageId])).catch(() => {}); // The list shows its first photos then.
    return true;
  }
  if (await removeUnneeded(Date.now())) return true;
  const smallOnes = [...(isClosing ? [] : coming), ...needed].filter((id) => !storedPictures.has(id) && known.has(id)).slice(0, SMALL_COPIES_PER_WRITE);
  if (smallOnes.length > 0) {
    const owner = collageId;
    for (const id of smallOnes) withoutFaces.delete(id);
    await keep("pictures", smallOnes.map((id) => [[collageId, id], packPicture(known.get(id)!.picture)]));
    if (owner !== collageId) return true; // The page started another collage.
    for (const id of smallOnes) storedPictures.add(id);
    removeLaterIfUnneeded(smallOnes);
    return true;
  }
  if (withoutFaces.size > 0 && Date.now() >= writeFacesAt) {
    await writeFaces().catch(() => {}); // They can be found again.
    return true;
  }
  if (isComingAsked && !isComingWaiting()) noteComing();
  const quietIn = isComingAsked ? 0 : lastPictureAt + QUIET_MS - Date.now();
  const nextId = waitingOriginals().next().value;
  let lookIn = Infinity;
  if (hasNoRoom && nextId !== undefined) {
    if (Date.now() >= lookForRoomAt) {
      lookForRoomAt = Date.now() + LOOK_FOR_ROOM_MS;
      const { size } = known.get(nextId)!.file!;
      hasNoRoom = !(await hasRoomFor(size));
      hasDeletedRoom = hasNoRoom && (await hasRoomLaterFor(size));
    }
    lookIn = hasNoRoom ? lookForRoomAt - Date.now() : 0;
  }
  if (nextId !== undefined && !hasNoRoom && quietIn <= 0) {
    const id = readableOriginal();
    if (id !== undefined) {
      await keepOriginal(id);
      return true;
    }
  }
  const wakeIn = Math.min(lookIn, withoutFaces.size > 0 ? writeFacesAt - Date.now() : Infinity, nextId === undefined || hasNoRoom || quietIn <= 0 ? Infinity : quietIn, ...[...removeAt.values()].map((at) => at - Date.now()));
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
      stored.onsuccess = () => {
        try {
          if (stored.result !== undefined) store.put(packed, key);
        } catch (error) {
          reject(error); // Thrown from here, it would end the worker, and nothing would be kept any more.
        }
      };
    }
  });
}

function* waitingOriginals(): Generator<string, undefined> {
  if (isClosing) return;
  for (const isAgain of [false, true])
    for (const id of [...coming, ...needed]) if (notReadBack.has(id) === isAgain && !storedOriginals.has(id) && canStillAnswer(id)) yield id;
}

/** Whether its original can be read, as far as anybody knows. */
function canStillAnswer(id: string): boolean {
  const file = known.get(id)?.file;
  return file !== undefined && !lost.has(id) && !checks.isSilent(file);
}

/** Nobody knows yet whether it can be read. */
function isStillComing(id: string): boolean {
  const file = known.get(id)?.file;
  return file !== undefined && !lost.has(id) && (checks.isSilent(file) || checks.isHeldUp(file));
}

/** Too many others are silent to ask it. */
const isHeldUp = (id: string) => canStillAnswer(id) && checks.isHeldUp(known.get(id)!.file!);

function newestWaiting(): string[] {
  const waiting = new Set(waitingOriginals());
  return [...known.keys()].reverse().filter((id) => waiting.has(id));
}

/** One that has answered. While all are awaited there is none, and `work` runs again when one answers. */
function readableOriginal(): string | undefined {
  for (const id of checks.areManySilent ? newestWaiting() : waitingOriginals()) {
    const isReadable = checks.check(known.get(id)!.file!);
    if (isReadable === true) return id;
    if (isReadable === false) lost.add(id);
  }
  return undefined;
}

/**
 * What is `leaving` goes only once the collage is stored without it. Otherwise that collage still needs all its photos. In the
 * same step as the collage, it is noted when files of it are still there, whatever happens to the page then.
 */
async function writeChoices(leaving: readonly string[] = []): Promise<void> {
  const writing = waitingChoices!;
  const number = choicesNumber;
  const areChanged = isChanged;
  const owner = collageId;
  const staysMore = [...removeAt.keys()].some((id) => !leaving.includes(id));
  const leave = (stores: Stores) => {
    deletePictures(stores, owner, leaving);
    if (!staysMore) stores("pictures").delete([UNNEEDED, owner]);
  };
  let haveLeft = true;
  if (photoIdsOfAllPages(writing.choices).length > 0) haveLeft = await keep("collages", [[owner, pack(writing)]], (stores) => {
    stores("pictures").delete([COLLAGE_PICTURE, owner]);
    if (areChanged) stores("pictures").delete([FROM_NOTE, owner]);
    if (removeAt.size > 0) stores("pictures").put(true, [UNNEEDED, owner]);
    else stores("pictures").delete([UNNEEDED, owner]);
  }, leave);
  else await write(ALL_STORES, (stores) => { // Nothing to come back to. Files without a collage are always looked for.
    stores("collages").delete(owner);
    stores("pictures").delete([COLLAGE_PICTURE, owner]);
    stores("pictures").delete([UNNEEDED, owner]);
    if (areChanged) stores("pictures").delete([FROM_NOTE, owner]);
    leave(stores);
  });
  if (haveLeft && owner === collageId) forget(leaving);
  if (waitingChoices === writing) {
    waitingChoices = undefined;
    isChanged = false;
  }
  if (areChanged && !hasRemovedEmptied) {
    hasRemovedEmptied = true;
    void removeEmptied().catch(noteProblem);
  }
  if (owner === collageId) tell({ storedChoices: number });
}

/** The collages whose last photo was removed right before leaving. */
async function removeEmptied(): Promise<void> {
  for (const [id, taken] of await notedCollages()) if (taken === "all") await whileFree(id, () => removeCollage(id));
}

/** A larger photo could take too much memory on a phone. */
const MOST_BYTES_AT_ONCE = 50_000_000;

/**
 * For WebKit, which reads a stored file from where it came from for as long as the file object that was stored is alive. Nobody knows
 * how long that is, and the person can move or delete the chosen file meanwhile. What came from memory can be read at any time.
 */
async function bytesIn(file: File): Promise<ArrayBuffer | File | undefined> {
  const read = () => file.arrayBuffer().catch(() => undefined);
  // While the page is about to go, no file can be read. When it can be, but not its bytes, there is no memory for them.
  return (await read()) ?? (await canReadSoon(file) ? (await read()) ?? file : undefined);
}

async function keepOriginal(id: string): Promise<void> {
  const file = known.get(id)!.file!;
  const owner = collageId;
  const hasRoom = await hasRoomFor(file.size);
  if (owner !== collageId) return; // The page started another collage.
  if (!hasRoom) {
    hasDeletedRoom = await hasRoomLaterFor(file.size);
    hasNoRoom = true;
    lookForRoomAt = Date.now() + LOOK_FOR_ROOM_MS;
    return;
  }
  const content = isWebKit && file.size <= MOST_BYTES_AT_ONCE ? await bytesIn(file) : file;
  if (owner !== collageId) return;
  if (!content) return void lost.add(id);
  try {
    // Without its name, which would stay on the disk after the photo is gone: the database only deletes it at some later time.
    const original = new File([content], "", { type: file.type, lastModified: file.lastModified });
    await keep("originals", [[[collageId, id], original]]);
    if (usageLater !== undefined) usageLater += file.size;
    if (owner === collageId) storedOriginals.add(id);
  } catch (error) {
    if (error instanceof NotReadBack) {
      if (owner === collageId) notReadBack.add(id);
      throw error;
    }
    // Browsers have several names for a full disk. When the file can still be read, it wasn't moved while it was copied.
    const isReadable = await canReadSoon(file);
    if (owner !== collageId) return;
    if (isReadable) {
      hasNoRoom = true;
      lookForRoomAt = Date.now() + LOOK_FOR_ROOM_MS;
    } else lost.add(id);
  }
}

/** WebKit once kept more than the photo. Then the length isn't the one its file had, which is 0 when nobody knows it. */
const isWhole = (bytes: number, fileSize = 0) => fileSize === 0 || bytes === fileSize;

async function hasRoomFor(bytes: number): Promise<boolean> {
  if (asksForRoom) {
    // One question for all that ask at once, such as a photo and a copy, or one of them would get no answer.
    const room = await (toldRoom ??= new Promise<number | undefined>((resolve) => {
      onRoom = resolve;
      tell({ needsRoom: true });
    }).finally(() => (toldRoom = undefined)));
    return room !== undefined && room >= bytes;
  }
  if (!navigator.storage?.estimate) return true; // Nothing to ask here. Without room, the storage refuses the file.
  const { usage = 0, quota = 0 } = await navigator.storage.estimate();
  return fits(bytes, usage, quota);
}

const fits = (bytes: number, usage: number, quota: number) => quota - usage - bytes >= Math.min(MOST_ROOM_LEFT, quota / 10);

/** Once the page is loaded again. */
async function hasRoomLaterFor(bytes: number): Promise<boolean> {
  return usageLater !== undefined && fits(bytes, usageLater, (await navigator.storage.estimate()).quota ?? 0);
}

/** It can have left the collage while it was written. */
function removeLaterIfUnneeded(ids: readonly string[]): void {
  for (const id of ids) if (!needed.has(id) && !coming.has(id) && !(areHeldBack && heldBack.has(id))) removeAt.set(id, isClosing ? 0 : onlyStored.has(id) ? Infinity : Date.now() + REMOVE_AFTER_MS);
}

async function removeUnneeded(until: number): Promise<boolean> {
  const isDue = ([, at]: [string, number]) => at <= until;
  if (![...removeAt].some(isDue)) return false;
  // Not when the page may be gone in a moment. A program around the page asks the disk, which counts nothing that is gone.
  const usage = asksForRoom || until === Infinity ? undefined : (usageLater ?? (await navigator.storage?.estimate?.().catch(() => undefined))?.usage);
  const ids = [...removeAt].filter(isDue).map(([id]) => id); // Undo can have brought one back by now.
  const bytes = ids.reduce((sum, id) => sum + (storedOriginals.has(id) ? (known.get(id)?.file?.size ?? 0) : 0), 0);
  if (usage !== undefined && bytes > 0) {
    usageLater = usage - bytes;
    hasDeletedRoom = true; // Until it is known how much room there is now.
  }
  await remove(ids);
  lookForRoomAt = Math.min(lookForRoomAt, Date.now() + COUNTED_AFTER_MS);
  return true;
}

async function remove(ids: readonly string[], isNoted = false): Promise<void> {
  if (ids.length === 0 && !isNoted) return;
  forget(ids);
  const owner = collageId;
  const areAllGone = removeAt.size === 0;
  await write(["pictures", "originals"], (stores) => {
    deletePictures(stores, owner, ids);
    if (areAllGone) stores("pictures").delete([UNNEEDED, owner]);
  });
}

function forget(ids: readonly string[]): void {
  for (const id of ids) for (const memory of [removeAt, storedPictures, storedOriginals, withoutFaces]) memory.delete(id);
}

function deletePictures(stores: Stores, owner: string, ids: readonly string[]): void {
  for (const id of ids) {
    stores("pictures").delete([owner, id]);
    stores("originals").delete([owner, id]);
  }
}

/** Nothing of the photo is there, only its place. A background image never has a small copy. */
const isAbsent = ({ id, picture, file }: { readonly id: string; readonly picture: KeptPicture; readonly file: File | undefined }) => !file && !picture.small && id.startsWith("photo-");

/** In a collage file, for a photo that hasn't arrived. Its place stays, and the same file can be added to it later. */
const absentPicture = ({ name, size, lastModified }: File) => packPicture({ name, fileSize: size, fileDate: lastModified, width: 1, height: 1, sample: { width: 1, height: 1, pixels: new Uint8ClampedArray(4) } });

const hasNewPictures = () => [...needed].some((id) => (!storedPictures.has(id) && !silent.has(id)) || (canStillAnswer(id) && !isHeldUp(id) && !storedOriginals.has(id) && !hasNoRoom));
const isWaitingToWrite = () => waitingChoices !== undefined || hasNewPictures();

function tellState(): void {
  const smallOnes = [...needed].filter((id) => known.has(id) && !storedOriginals.has(id));
  const leftSmall = smallOnes.filter((id) => !known.get(id)!.file && !isAbsent({ id, ...known.get(id)! }));
  const smallPhotoCount = leftSmall.filter((id) => id.startsWith("photo-")).length;
  const small = { partlyKept: smallOnes.filter((id) => known.get(id)!.file).length, stillComing: smallOnes.filter(isStillComing).length, smallPhotoCount, hasSmallImage: leftSmall.length > smallPhotoCount };
  const state: KeepingState = isFailing ? { kind: "not kept" } : needed.size === 0 && !waitingChoices ? { kind: "empty" } : isWaitingToWrite() ? { kind: "keeping", hasNewPictures: hasNewPictures(), canBeOpened: waitingChoices === undefined && [...needed].some((id) => id.startsWith("photo-") && storedPictures.has(id)) } : { kind: "kept", hasNoRoom, hasRoomLater: hasNoRoom && (hasDeletedRoom || [...removeAt.keys()].some((id) => storedOriginals.has(id))), ...small };
  if (JSON.stringify(state) !== toldState) {
    toldState = JSON.stringify(state);
    tell({ state, knows: choicesNumber });
  }
  if (!isAskedWhenSettled || state.kind === "keeping" || copyingId !== undefined || (waitingPicture && state.kind === "kept")) return;
  isAskedWhenSettled = false;
  tell({ settled: true });
}

// Files

/** The chosen files of these photos may be gone. Then the stored ones are their only ones, unless they are added again. */
async function findOriginals({ ids, areNeeded, number }: Extract<KeepingRequest, { task: "find originals" }>): Promise<void> {
  const owner = collageId;
  const found = new Map<string, unknown>();
  await new Promise<void>((resolve) => { // In one step, because there can be 1,000.
    const transaction = database!.transaction("originals");
    for (const id of ids) if (storedOriginals.has(id)) transaction.objectStore("originals").get([owner, id]).onsuccess = ({ target }) => found.set(id, (target as IDBRequest).result);
    transaction.oncomplete = transaction.onabort = () => resolve();
  }).catch(noteProblem);
  const originals = ids.map((id) => {
    const original = found.get(id);
    return original instanceof Blob && original.size > 0 && isWhole(original.size, known.get(id)?.picture.fileSize) ? original : undefined;
  });
  if (areNeeded && owner === collageId) for (const [i, id] of ids.entries()) {
    if (!originals[i]) continue;
    onlyStored.add(id);
    if (removeAt.has(id)) removeAt.set(id, Infinity);
  }
  tell({ originals, number });
}

async function packForFile(): Promise<{ file: Blob; absent: string[]; incomplete: string[]; areStillComing: boolean; collageId: string; changedAt: number } | undefined> {
  const collage = latest;
  if (!collage || photoIdsOfAllPages(collage.choices).length === 0) return undefined;
  const owner = collageId;
  const fromStorage = new Set<unknown>();
  const found: { id: string; picture: KeptPicture | undefined; original: File | undefined }[] = [];
  for (const id of pictureIdsOf(collage.choices)) {
    // The kept one first, because the person can move or change the file it came from.
    const kept = storedOriginals.has(id) ? await stored<unknown>("originals", (originals) => originals.get([owner, id])).catch(() => undefined) : undefined;
    fromStorage.add(kept);
    const { picture, file } = known.get(id) ?? {};
    const original = [kept, file].find((each): each is File => each instanceof File && isWhole(each.size, picture?.fileSize));
    found.push({ id, picture, original: original && original.size > 0 && original.size <= MOST_ORIGINAL_BYTES ? original : undefined });
  }
  const isStored = (file: File) => fromStorage.has(file);
  const originals = found.flatMap(({ original }) => original ?? []);
  // Asks each now, because one that could be read before can be gone. The person waited for the silent ones already.
  const hurries = originals.some((file) => checks.isSilent(file));
  const fromBrowser = await readableOnes(originals.filter(isStored), { hurries, areStored: true });
  const fromDevice = await readableOnes(originals.filter((file) => !isStored(file)), { hurries });
  const readable = new Set([...fromBrowser.readable, ...fromDevice.readable]);
  const absent: string[] = [];
  const incomplete: string[] = [];
  const pictures = found.map(({ id, picture, original }) => {
    const awaited = picture ? undefined : silent.get(id);
    if (awaited) {
      absent.push(awaited.name);
      return { id, picture: absentPicture(awaited) };
    }
    const isReadable = original !== undefined && readable.has(original);
    if (picture && !isReadable && isAbsent({ id, picture, file: known.get(id)?.file })) {
      absent.push(picture.name); // As in the file that the collage came from.
      return { id, picture: packPicture(picture) };
    }
    if (!isReadable) incomplete.push(picture?.name || collage.photoNames[photoIdsOfAllPages(collage.choices).indexOf(id)] || "photo");
    return { id, picture: picture && packPicture(picture), original: isReadable ? original : undefined };
  });
  return { file: packCollageFile({ ...collage, changedAt: lastChangeOf(collage), sameSince: undefined, inFileAt: undefined }, pictures), absent, incomplete, areStillComing: fromDevice.areStillComing, collageId: owner, changedAt: lastChangeOf(collage) };
}

function noteFile(changedAt: number): void {
  inFileAt = changedAt;
  if (!latest) return;
  waitingChoices = latest = { ...latest, inFileAt };
  void work();
}

function problemWithFile(error: unknown): { problem: FileProblem } {
  console.warn("The collage file can’t be opened:", error);
  return { problem: error instanceof UnusableFile ? error.problem : "unreadable" };
}

async function checkFile(size: number): Promise<{ keptId: string | undefined }> {
  checkedFile = undefined;
  if (!database) throw new UnusableFile("not kept");
  const inFile = await readCollageFile(size, async (start, end) => (await partOf(start, end)).arrayBuffer());
  checkedFile = inFile;
  const openElsewhere = await openIds();
  for (const { id, isNewer, ...kept } of await keptCollages()) {
    if (isNewer || lastChangeOf(kept) !== inFile.changedAt || (openElsewhere.has(id) && id !== collageId)) continue;
    if (await lacksPhotoOf(inFile, id)) continue;
    const ids = (await stored<[string, string][]>("originals", (all) => all.getAllKeys(ofCollage(id)))).map(([, fileId]) => fileId);
    const originals = await stored<unknown[]>("originals", (all) => all.getAll(ofCollage(id)));
    const sizeOf = new Map(ids.map((fileId, i) => [fileId, originals[i] instanceof Blob ? originals[i].size : 0]));
    const missing = inFile.pictures.filter(({ id: fileId, originalBytes }) => originalBytes > 0 && sizeOf.get(fileId) !== originalBytes);
    // `keepFile` leaves out an original with a wrong length.
    const wasLeftOut = await Promise.all(missing.map(async ({ id: fileId, originalBytes }) => {
      const picture = await unpackPicture(await stored<unknown>("pictures", (pictures) => pictures.get([id, fileId])));
      return !isWhole(originalBytes, picture?.fileSize);
    }));
    if (wasLeftOut.every(Boolean)) return { keptId: id };
  }
  return { keptId: undefined };
}

/** Photos that hadn't arrived when the page went aren't kept, but the file has their places. */
async function lacksPhotoOf({ pictures }: CollageInFile, id: string): Promise<boolean> {
  const keysOf = (store: "pictures" | "originals") => stored<[string, string][]>(store, (all) => all.getAllKeys(ofCollage(id)));
  const kept = new Set([...(await keysOf("pictures")), ...(await keysOf("originals"))].map(([, pictureId]) => pictureId));
  for (const { id: pictureId, start, pictureBytes } of pictures) {
    if (!pictureId.startsWith("photo-") || kept.has(pictureId) || (id === collageId && needed.has(pictureId))) continue;
    if (await unpackPicture(await partOf(start, start + pictureBytes))) return true; // `keepFile` leaves out a broken one.
  }
  return false;
}

/**
 * Under a new id. The collage itself comes last, so when this ends early, the next start removes the pictures. Without a
 * photo that can be shown, nothing is kept.
 */
async function keepFile(): Promise<{ keptId: string }> {
  const { collage, changedAt, pictures } = checkedFile!;
  const id = crypto.randomUUID();
  if (!(await hasRoomFor(pictures.reduce((sum, { pictureBytes, originalBytes }) => sum + pictureBytes + originalBytes, 0)))) throw new UnusableFile("no room");
  await whileFree(id, async () => {
    let reading: ReturnType<typeof readPictures> | undefined;
    try {
      let hasPhoto = false;
      const groups = groupsOf(pictures);
      reading = groups[0] && readPictures(groups[0]);
      for (let i = 0; i < groups.length; i++) {
        const read = await reading!;
        reading = groups[i + 1] && readPictures(groups[i + 1]!); // Beside the writing.
        reading?.catch(() => {});
        for (const { id: pictureId, hasSmall, original } of read) if (!hasPhoto && pictureId.startsWith("photo-")) hasPhoto = hasSmall || (original !== undefined && (await canShow(original)));
        await write(["pictures", "originals"], (stores) => {
          for (const { id: pictureId, picture, original } of read) {
            if (picture) stores("pictures").put(picture, [id, pictureId]);
            if (original) stores("originals").put(original, [id, pictureId]);
          }
        });
      }
      if (!hasPhoto) throw new UnusableFile("damaged");
      await write(["collages"], (stores) => stores("collages").put(pack({ ...collage, format: KEPT_FORMAT, changedAt, inFileAt: changedAt }), id));
    } catch (error) {
      await reading?.catch(() => {}); // The page answers one question at a time.
      await removeCollage(id);
      if (error instanceof UnusableFile) throw error;
      const isUnreadable = await partOf(0, 1).then((part) => part.arrayBuffer()).then(() => false, () => true);
      throw new UnusableFile(isUnreadable ? "unreadable" : "no room"); // Browsers have several names for a full disk.
    }
  });
  return { keptId: id };
}

/** Pictures that are read and written together, because each round trip takes a while. A large one is alone. */
function groupsOf(pictures: CollageInFile["pictures"]): CollageInFile["pictures"][] {
  const groups: CollageInFile["pictures"][number][][] = [];
  let bytes = Infinity;
  for (const picture of pictures) {
    const size = picture.pictureBytes + picture.originalBytes;
    if (bytes + size > PART_BYTES) {
      groups.push([]);
      bytes = 0;
    }
    groups.at(-1)!.push(picture);
    bytes += size;
  }
  return groups;
}

async function readPictures(group: CollageInFile["pictures"]) {
  const from = group[0]!.start;
  const last = group.at(-1)!;
  const end = last.start + last.pictureBytes + last.originalBytes;
  const bytes = end - from <= PART_BYTES ? await bytesOf(from, end) : undefined;
  // Never a slice of a blob: WebKit stores the whole one for it.
  const part = async (start: number, size: number) => (bytes ? new Blob([new Uint8Array(bytes, start - from, size)]) : partOf(start, start + size));
  return Promise.all(group.map(async ({ id, start, pictureBytes, originalBytes, type, lastModified }) => {
    const { picture, hasSmall, fileSize } = await pictureFrom(await part(start, pictureBytes));
    const original = originalBytes > 0 && isWhole(originalBytes, fileSize) ? new File([await part(start + pictureBytes, originalBytes)], "", { type, lastModified }) : undefined;
    if (!isWebKit) await original?.slice(-1).arrayBuffer(); // Chromium can crash when it keeps a file whose parts it is still putting together.
    return { id, picture, hasSmall, original };
  }));
}

/** No picture when it is broken. A small copy that isn't one would be opened with many others at each start, so it is left out. */
async function pictureFrom(packed: Blob): Promise<{ picture: Blob | undefined; hasSmall: boolean; fileSize: number }> {
  const picture = await unpackPicture(packed);
  if (!picture) return { picture: undefined, hasSmall: false, fileSize: 0 };
  const { small, ...rest } = picture;
  const bitmap = small && (await openCopy({ ...picture, small }));
  bitmap?.close();
  return { picture: packPicture(bitmap ? picture : rest), hasSmall: Boolean(bitmap), fileSize: picture.fileSize };
}

const canShow = (original: File) => createImageBitmap(original).then((bitmap) => (bitmap.close(), true), () => false);

/** Throws when it can't be read. */
async function partOf(start: number, end: number): Promise<Blob> {
  const parts: Blob[] = []; // The browser can put these on the disk, so a large photo is never whole in memory.
  for (let from = start; from < end; from += PART_BYTES) parts.push(new Blob([await bytesOf(from, Math.min(end, from + PART_BYTES))]));
  return new Blob(parts);
}

/** Only one question at a time. */
async function bytesOf(start: number, end: number): Promise<ArrayBuffer> {
  const part = await new Promise<ArrayBuffer | undefined>((resolve) => {
    onPart = resolve;
    tell({ needsPart: { start, end } });
  });
  if (part?.byteLength !== end - start) throw new UnusableFile("unreadable");
  return part;
}

// The database

function createStores(database: IDBDatabase): void {
  for (const name of ALL_STORES) database.createObjectStore(name);
}

function openDatabase(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => createStores(request.result);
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

const ALL_STORES = ["collages", "pictures", "originals"] as const;
type StoreName = (typeof ALL_STORES)[number];
type Stores = (name: StoreName) => IDBObjectStore;

const ofCollage = (id: string) => IDBKeyRange.bound([id], [id, []]);

function stored<Value>(name: StoreName, ask: (store: IDBObjectStore) => IDBRequest, from = database!): Promise<Value> {
  return new Promise((resolve, reject) => {
    const request = ask(from.transaction(name).objectStore(name));
    request.onsuccess = () => resolve(request.result as Value);
    request.onerror = () => reject(request.error);
  });
}

class NotReadBack extends Error {}

/**
 * Also makes sure that it can be read back. Some private windows take everything and keep nothing, and say nothing about
 * it. Looking at one value is enough, because all are written or none. `beside` changes more in the same step.
 * `afterwards` is for what may only go once the value was found: when a value can't be stored, WebKit still does
 * everything else in that step. Returns whether it was done.
 */
async function keep(name: StoreName, values: readonly (readonly [IDBValidKey, Blob | PackedCollage])[], beside?: (stores: Stores) => void, afterwards?: (stores: Stores) => void): Promise<boolean> {
  const [key, value] = values.at(-1)!;
  const written = write(beside ? ALL_STORES : [name], (stores) => {
    for (const [each, one] of values) stores(name).put(one, each);
    beside?.(stores);
  });
  // Begun now, so nothing that is deleted later can come in between.
  const found = lookFor(name, key, value, afterwards);
  await written;
  if (await found) return true;
  for (const waitMs of READ_BACK_AGAIN_MS) {
    if (isClosing) break;
    await new Promise((resolve) => setTimeout(resolve, waitMs));
    if (await lookFor(name, key, value)) return false; // What was to go may be needed again by now.
  }
  throw new NotReadBack("What was written can’t be read back");
}

async function lookFor(name: StoreName, key: IDBValidKey, value: Blob | PackedCollage, afterwards?: (stores: Stores) => void): Promise<boolean> {
  try {
    let found: Blob | undefined;
    await new Promise<void>((resolve, reject) => {
      const transaction = afterwards ? database!.transaction(ALL_STORES, "readwrite") : database!.transaction(name);
      const request = transaction.objectStore(name).get(key);
      request.onsuccess = () => {
        found = fileIn(request.result, value);
        if (found) afterwards?.((store) => transaction.objectStore(store));
      };
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
    });
    // Its size is known without reading it.
    return found !== undefined && (await found.slice(-1).arrayBuffer()).byteLength === Math.min(1, found.size);
  } catch {
    return false;
  }
}

/** The stored file, when it is the one that was written. */
function fileIn(found: unknown, written: Blob | PackedCollage): Blob | undefined {
  if (written instanceof Blob) return found instanceof Blob && found.size === written.size ? found : undefined;
  const { changedAt, data } = (found ?? {}) as Partial<PackedCollage>;
  if (changedAt !== written.changedAt) return undefined;
  const file = data instanceof Uint8Array ? new Blob([data]) : data;
  return file instanceof Blob && file.size === (written.data instanceof Blob ? written.data.size : written.data.length) ? file : undefined;
}

/** All of it or nothing. */
function write(names: readonly StoreName[], change: (stores: Stores) => void, to = database!): Promise<void> {
  return new Promise((resolve, reject) => {
    const transaction = to.transaction(names, "readwrite");
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
    change((name) => transaction.objectStore(name));
    transaction.commit(); // So it also goes through when the page closes now.
  });
}
