import type { FaceBox } from "@quilto/engine";
import { photoIdsOfAllPages } from "./collage-choices.ts";
import type { CollageChoices } from "./collage-choices.ts";
import type { FileProblem } from "./collage-file.ts";
import { pictureIdsOf, withHiddenTiles } from "./kept-collage.ts";
import type { KeptPicture, KeptPlaces } from "./kept-collage.ts";
import keepingUrl from "./keeping-worker.ts?worker&url";
import { answerStarts } from "./open-tabs.ts";
import { countTogether } from "./silent-files.ts";
import type { AddedPhotos, CopiedCollage, KeepingNews, KeepingRequest, KeepingState, OpenedCollage, OpenedPicture, OtherCollage } from "./keeping-worker.ts";
import type { FindKept } from "./kept-originals.ts";
import { forgetLeftChoices, leftChoices, noteLeftChoices } from "./left-choices.ts";
import { hasNewVersion } from "./new-version.ts";
import { runInFrame } from "./worker-in-frame.ts";

/** How long nothing must change before the choices are written, except for the first change after such a time. */
const SETTLED_MS = 500;
/** The storage has these at hand. When it doesn't answer, the chosen files have to do. */
const ORIGINALS_WITHIN_MS = 10_000;
const COMING_WITHIN_MS = 60_000;
/** How long the browser's database may take to answer, and after that every step of reading. Then the page starts without it, and what comes later is given to `onLate`. */
const ANSWER_MS = 6000;
/** After that much more, it may never answer: WebKit's can hang for good. The page goes on waiting. */
const LONG_WAIT_MS = 55_000;
/** How long the first storage has precedence once the second one is open. One that is only slow is never replaced. */
const PRECEDENCE_MS = 2000;
const READ_MS = 20_000;
const LOOK_AGAIN_MS = 100;
/** Safari, and every browser on an iPhone. */
const IS_WEBKIT = navigator.vendor.startsWith("Apple");
/** The collage to open after a reload. Survives that, but is this tab's own. */
const WANTED_ID = "collage";
/** The collage that was open last, in any tab. The next visit opens it. */
const LAST_OPEN_ID = "last-open-collage";
/**
 * The tab with photos that came to the front last, by a name that it has until it goes. One that is still storing something in the background
 * must not take its place. Times can't tell: that a tab is hidden can come after the other one is in front (#913).
 */
const LAST_IN_FRONT = "last-in-front";
/** The same one, as long as it has photos. Only a message needs it. */
const LAST_WITH_PHOTOS_ID = "last-collage-with-photos";
/** The one that had several pages last. So the page can load what it needs for them at once, without waiting for the storage. */
const LAST_WITH_PAGES_ID = "last-collage-with-pages";
/** The copy that was just made. Only the page that starts for it says so. */
const NEW_COPY_ID = "new-copy";
/** What this page had added before it started again because another tab had changed the collage meanwhile. */
const ADDED_ID = "added-before-back";
/** There may be collages in the second storage. Set before anything is. */
const HAS_SECOND = "has-second-storage";

declare global {
  interface Window {
    /**
     * Set before the page starts by a program that knows better than `navigator.storage` how much room the disk has. Gives
     * how many bytes of photos may still be kept.
     */
    roomToKeep?: () => Promise<number>;
  }
}

export type OpenedWithPictures = OpenedCollage & { readonly pictures: readonly OpenedPicture[]; readonly isNewCopy: boolean; /** What was opened is in the second storage, because the first one doesn't answer. */ readonly inSecond?: Pick<Waiting, "wasUsed" | "quittingHelps"> };

type Waiting = NonNullable<Extract<KeepingState, { kind: "not kept" }>["waiting"]>;

/** About the first storage, after it hadn't answered: it does again, or has what the second one had. */
export type StorageNews = "answers again" | Extract<KeepingNews, { takenIn: unknown }>["takenIn"];

/** What the page starts with. */
export type StartedWith = OpenedWithPictures & {
  /** The storage hasn't answered yet. */
  readonly isStillOpening?: boolean;
};

/** The page, when Back shows it again as it was, or when the storage's script doesn't arrive. */
export interface PageThatStays {
  /**
   * The script didn't arrive, and there is a collage with photos. When it returns true, the page has said so and has to be loaded again:
   * nothing is opened or kept any more.
   */
  sayNotLoaded(): boolean;
  /** A collage comes, and this is all that is known of it. The page can load what it needs side by side with it. Called with the start if a note says it, and again once the storage does. */
  loadAhead(coming: { readonly hasPages: boolean }): void;
  /** Resolves once all parts of the page are there that these choices can't be shown without. Undefined when they are. */
  untilShowable(choices: CollageChoices): Promise<unknown> | undefined;
  /** Whether leaving loses something that the page has, so it asked before. */
  readonly wouldLose: boolean;
  /** All photos and images that it could still need, with their originals. */
  picturesNow(): readonly (Omit<KeptPicture, "name" | "fileSize" | "fileDate" | "small"> & { readonly id: string; readonly file: File })[];
  /** The thumbnails that it still waits for have to be asked for again. */
  askAgain(): void;
}

/** Keeps the collage in this browser, so it is still there after the tab was closed. A worker does all of it. */
export interface CollageKeeping {
  /**
   * The collage of this tab before a reload, the one the person chose, or the last one. Without choices when there is
   * none, after `leaveFor` a new one, or when another tab has one open. Call it once, before anything else.
   * `onComing` is called as soon as one is found.
   *
   * When the storage takes long, the page starts without a collage, and `isStillOpening` says so. Nothing is kept until the storage
   * answers after all. Then `onLate` gets what was opened. What it returns runs once changes are kept again, and
   * has to call `startAnew` first if that collage isn't shown, and `noteChange` for what is. Pictures that were added meanwhile are
   * kept after that. When it returns nothing, the page goes on without the storage.
   */
  open(onComing: () => void, onLate: (opened: OpenedWithPictures) => (() => void) | undefined, page: PageThatStays): Promise<StartedWith>;
  /** Call it after every change. Nothing is written while `isDragging`. */
  /** The person didn't do it when a photo can't be opened. */
  /** `isTurn`: only another page is open. The next visit opens it too, but the collage is the same. */
  noteChange(choices: CollageChoices, isDragging: boolean, isByPerson: boolean, isTurn: boolean): void;
  /** Photos can have other places without a change: the shapes of added ones are known, or the title's font has arrived. */
  notePlaces(): void;
  addPicture(id: string, picture: Omit<KeptPicture, "name" | "fileSize" | "fileDate">, file: File): void;
  /** After its picture. */
  addFaces(id: string, faces: readonly FaceBox[]): void;
  /** The person added a photo again whose original was missing. */
  addOriginal(id: string, file: File): void;
  /** Resolves once these photos, which the collage doesn't have yet, are stored whole. Or when they can't be, or that takes very long. */
  keepComing(ids: readonly string[]): Promise<void>;
  /** All photos of the collage whose files don't answer. They count as kept meanwhile. */
  noteSilent(files: ReadonlyMap<string, File>): void;
  /** What is kept of these chosen files, as far as it is all of them. Soon, or nothing. `areNeeded` when the chosen ones can't be read. */
  originalsOf: FindKept;
  /** Asks for thumbnails from the small copies. Returns false when that can't be answered. */
  askForThumbnails(ids: readonly string[]): boolean;
  /** Asks for the other kept collages. The answer goes to `onOthers`. */
  listOthers(): void;
  /** Only as it was when it was listed. For a moment it is still in the list, and can be brought back. */
  deleteOther(other: OtherCollage): void;
  bringBackOther(id: string): void;
  /** With originals of its own. Only one at a time, and `whenKept` waits for it. */
  copyOther(id: string): Promise<CopiedCollage>;
  /** The collage as a file, and the names of photos that aren't in it in full. Undefined when there is none. */
  packed(): Promise<PackedCollageFile | undefined>;
  /** What the last collage file has: nothing when there is none, the collage as it is now, or an earlier state of it. */
  readonly inFile: "nothing" | "this" | "earlier";
  /** Undefined unless the storage hasn't answered yet. Ends when it does, or can't any more. */
  readonly untilAnswered: Promise<void> | undefined;
  /** Looks into a collage file, and gives the id of a kept collage that is the same. `read` gives nothing when it can't, or when it is canceled. */
  checkFile(file: ReadableCollageFile): Promise<{ readonly problem: FileProblem } | { readonly keptId: string | undefined }>;
  /** Puts the collage of the file that was checked last among the kept ones. */
  keepFile(): Promise<{ readonly problem: FileProblem } | { readonly keptId: string }>;
  /** Removes again what `keepFile` kept. */
  removeKeptFile(id: string): void;
  /** What was opened can't be shown. It stays stored, and the next collage is another one. Returns how many are kept. */
  startAnew(): Promise<number>;
  /** Ends when everything is kept that can be, also what `isMoreComing` tells of. */
  whenKept(isMoreComing: () => boolean): Promise<void>;
  /** Starts the page again with this kept collage, or with a new one. */
  leaveFor(collageId?: string, isNewCopy?: boolean): void;
  /** For the list of kept collages. `draw` draws the collage as it is now. */
  keepPicture(draw: () => Promise<Blob | undefined>): Promise<void>;
  readonly state: KeepingState;
  /** Of the collage in this tab. */
  readonly collageId: string;
  /** Removes at once what Undo could still bring back. Then the program can close. */
  prepareToClose(): Promise<void>;
  /** Whether closing the page now would lose something. */
  readonly isUnkept: boolean;
}

/** The collage as a file. `absent` are the names of photos that aren't in it because they haven't arrived, `incomplete` of those of which it has only a small copy. */
export interface PackedCollageFile {
  readonly file: Blob;
  readonly absent: readonly string[];
  readonly incomplete: readonly string[];
  /** Whether files of some of the latter didn't answer yet, such as in a cloud. */
  readonly areStillComing: boolean;
  /** Call it when the file is where the person wanted it. */
  noteSaved(): void;
}

/** A collage file, wherever it is. */
export interface ReadableCollageFile {
  readonly name: string;
  readonly size: number;
  /** Never a slice of a file: WebKit stores the whole file for it. */
  read(start: number, end: number): Promise<ArrayBuffer | undefined>;
}

const allPhotosOf = (choices: CollageChoices | undefined): readonly string[] => (choices ? photoIdsOfAllPages(choices) : []);

export function createCollageKeeping(nameOf: (photoId: string) => string, placesOf: (choices: CollageChoices) => KeptPlaces | undefined, onThumbnail: (photoId: string, bitmap: ImageBitmap | null) => void, onOthers: (others: readonly OtherCollage[]) => void, onState: (state: KeepingState) => void, onStorage: (news: StorageNews) => void): CollageKeeping {
  const startWorker = () => (IS_WEBKIT ? runInFrame(new URL(keepingUrl, location.href).href) : new Worker(keepingUrl, { type: "module" }));
  let worker = startWorker();
  /** The ids of its collages are noted apart, so that the last one of the first storage still opens once that answers. */
  let inSecond = false;
  const placeOf = (name: string, isSecond = inSecond) => (isSecond ? `${name}-in-second` : name);
  let requestCount = 0;
  let silent: ReadonlyMap<string, File> = new Map();
  const ask = (request: KeepingRequest) => {
    requestCount++;
    if (IS_WEBKIT && request.task === "keep picture") unsaved.set(request.id, request);
    if (!hasGivenUp && !endedAt) worker.postMessage(request);
    else if ((canStillAnswer || endedAt) && /^keep (picture|faces|original)$/.test(request.task)) missed.push(request);
  };
  let pictures: OpenedPicture[] = [];
  /** Of this tab. */
  let collageId = "";
  let state: KeepingState = { kind: "empty" };
  /** Until then, the worker doesn't know which collage is meant. */
  let hasOpened = false;
  /** The choices that were sent last for the collage of now, and how many were before them. */
  let sent: Omit<Extract<KeepingRequest, { task: "keep choices" }>, "task"> | undefined;
  let sentCount = 0;
  /** The person did something since then. */
  let isChange = false;
  let areSentStored = true;
  /** Every photo and image that this page had in the collage of now. Another collage has photos with the same ids. */
  let had = new Set<string>();
  const ownName = crypto.randomUUID();
  /** It counts once each time the tab comes to the front. */
  let hasCome = false;
  /** In WebKit, its frame ended with `pagehide`. When that was, and what to do when Back shows the page again. */
  let endedAt = 0;
  let goOnAfterBack = () => location.reload();
  let isGoingOn = false;
  /** In WebKit, the pictures since everything was stored. Back can come before the page itself has them. */
  const unsaved = new Map<string, Extract<KeepingRequest, { task: "keep picture" }>>();
  /** The photos of this collage that were stored at some time. */
  let everKept = new Set<string>();
  /** Something of the collage in this tab is stored. */
  let isStored = false;
  let page: PageThatStays | undefined;
  /** Whether `state` is from before the last choices were sent. */
  let isStateOld = false;
  let unwritten: CollageChoices | undefined;
  let written: CollageChoices | undefined;
  let opened: CollageChoices | undefined;
  let newCopyId: string | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastChangeAt = -Infinity;
  let hasAskedToStay = false;
  let onStartedAnew: ((otherCount: number) => void) | undefined;
  /** Until the worker tells the next id, thumbnails and states are of the collage that was left. The photos of both can have the same ids. */
  let isLettingGo = false;
  let onCopied = (_copied: CopiedCollage) => {};
  let onKept = () => {};
  let onComingKept = () => {};
  let untilKept: Promise<void> | undefined;
  let onReadyToClose = () => {};
  /** The photos and images that were added on this page. */
  const idOf = new WeakMap<File, string>();
  const onOriginals = new Map<number, (originals: readonly (Blob | undefined)[]) => void>();
  let originalsAsked = 0;
  /** By number. A save that was canceled can still wait for its file when the next one asks. */
  const onPacked = new Map<number, (packed: Extract<KeepingNews, { packed: unknown }>["packed"]) => void>();
  let packedCount = 0;
  /** What the last collage file has. "unknown" when it is an earlier state from another visit. */
  let choicesInFile: CollageChoices | "unknown" | undefined;
  /** For choices that only have another page open: those before it. */
  const turnedFrom = new WeakMap<CollageChoices, CollageChoices>();
  const isSameCollage = (one: CollageChoices | undefined, other: CollageChoices | undefined) => one !== undefined && other !== undefined && (turnedFrom.get(one) ?? one) === (turnedFrom.get(other) ?? other);
  /** The last choices that the worker of now has. */
  let workerHas: CollageChoices | undefined;
  let onChecked = (_checked: Awaited<ReturnType<CollageKeeping["checkFile"]>>) => {};
  let onKeptFile = (_keptFile: Awaited<ReturnType<CollageKeeping["keepFile"]>>) => {};
  let openFile: ReadableCollageFile | undefined;
  let hasGivenUp = false;
  /** After giving up, the storage may still answer. */
  let canStillAnswer = false;
  /** Pictures from that time. The worker mustn't hear of them before, or they would become part of the collage that it opens. */
  let missed: KeepingRequest[] = [];
  let onAnswered = () => {};
  const answered = new Promise<void>((resolve) => (onAnswered = resolve));
  let ownId = "";

  /** `knows` is the number of the choices that it is about. News can cross the last ones on their way (#1012). */
  function show(news: KeepingState, knows = sentCount): void {
    state = news;
    if (inSecond) noteSecond(); // Another tab may have found it empty before.
    isStateOld = knows !== sentCount;
    // The photos can take much longer, and before that the tab may go to the background or be closed (#732).
    if (state.kind === "kept" || (state.kind === "keeping" && state.canBeOpened)) noteOpenIfLast();
    if (state.kind === "kept" && !isStateOld) {
      unsaved.clear();
      if (IS_WEBKIT) for (const id of allPhotosOf(sent?.choices)) if (!silent.has(id)) everKept.add(id);
    }
    if (state.kind === "empty") forgetPhotosOf(collageId);
    if (IS_WEBKIT && state.kind === "not kept") forgetLeftChoices(ownId); // It says so, and what is stored stays as it is.
    onState(news);
  }

  /** The next start of this tab says which of them aren't in the collage (#1142). */
  function noteAdded(): void {
    const added = allPhotosOf(unwritten ?? written).filter((id) => !everKept.has(id)).map((id) => ({ id, name: nameOf(id) }));
    try {
      if (added.length > 0) sessionStorage.setItem(ADDED_ID, JSON.stringify({ collageId: ownId, photos: added } satisfies AddedPhotos));
    } catch {} // Turned off or full.
  }

  function addedBefore(): AddedPhotos | undefined {
    try {
      return JSON.parse(sessionStorage.getItem(ADDED_ID) ?? "null") ?? undefined;
    } catch {
      return undefined;
    }
  }

  /** Returns whether a later visit will look there. */
  function noteSecond(): boolean {
    try {
      localStorage.setItem(HAS_SECOND, "yes");
      return true;
    } catch {
      return false;
    }
  }

  function hasNotedSecond(): boolean {
    try {
      return localStorage.getItem(HAS_SECOND) !== null;
    } catch {
      return false;
    }
  }

  /** The first storage answered, so the next start waits for it as long as ever. */
  function forgetHang(): void {
    try {
      if (!inSecond) sessionStorage.removeItem(placeOf(WANTED_ID, true));
    } catch {}
  }

  function notePhotosOf(id: string): void {
    if (inSecond) return;
    try {
      localStorage.setItem(LAST_WITH_PHOTOS_ID, id);
    } catch {}
  }

  function notePagesOf({ pages }: CollageChoices): void {
    if (!ownId || inSecond) return;
    try {
      const isNoted = localStorage.getItem(LAST_WITH_PAGES_ID) === ownId;
      if (pages && !isNoted) localStorage.setItem(LAST_WITH_PAGES_ID, ownId);
      else if (!pages && isNoted) localStorage.removeItem(LAST_WITH_PAGES_ID);
    } catch {}
  }

  function forgetPhotosOf(id: string): void {
    try {
      if (localStorage.getItem(LAST_WITH_PHOTOS_ID) === id) localStorage.removeItem(LAST_WITH_PHOTOS_ID);
    } catch {}
  }

  function write(): void {
    clearTimeout(timer);
    if (!unwritten || (!hasOpened && !hasGivenUp)) return;
    for (const id of pictureIdsOf(unwritten)) had.add(id);
    comeToFront();
    if (hasGivenUp) { // Nobody gets it. When a collage opens after all, these choices aren't of that one (#911).
      written = unwritten;
      unwritten = undefined;
      return;
    }
    sent = { choices: withHiddenTiles(unwritten, opened?.arrangement), photoNames: allPhotosOf(unwritten).map(nameOf), places: placesOf(unwritten), number: ++sentCount, isChange, isSame: isSameCollage(unwritten, workerHas) };
    isChange = false;
    areSentStored = false;
    ask({ task: "keep choices", ...sent });
    written = workerHas = unwritten;
    unwritten = undefined;
    notePagesOf(written);
    // From these two, the worker always tells a new one.
    isStateOld = (state.kind === "empty" || state.kind === "kept");
  }

  /**
   * What WebKit begins to write to the database while the page goes is never there afterwards (#779). So what isn't stored by now is
   * noted where it is written at once, and the next start stores it. Not on a full disk, where the page says that it isn't kept. Nor again
   * after `pagehide`, when WebKit says that the page is hidden: a newer note would look like the change of another page after Back (#1075).
   */
  function noteWhatIsLeft(): void {
    if (IS_WEBKIT && !endedAt && sent && !areSentStored && state.kind !== "not kept" && !hasGivenUp && !isLettingGo && ownId) noteLeftChoices(ownId, { ...sent, had: [...had] });
  }

  answerStarts(() => collageId);
  const noteUnanswered = countTogether((count) => worker.postMessage({ task: "note unanswered", count } satisfies KeepingRequest));

  // The first can still be a tab in the background, the second is the last sign of life.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "hidden") {
      hasCome = false;
      comeToFront();
      return noteOpenIfLast();
    }
    write();
    noteWhatIsLeft(); // An iPhone can end it any time from now on.
  });
  // A tab that is closed doesn't always get `pagehide`, so the last one is known before.
  addEventListener("focus", () => {
    hasCome = false;
    comeToFront();
    noteOpenIfLast();
  });
  addEventListener("pagehide", ({ persisted }) => {
    write();
    noteWhatIsLeft();
    noteOpenIfLast(); // When the browser quits, the tabs in the background go too.
    ask({ task: "finish", mayComeBack: persisted && !IS_WEBKIT }); // WebKit's keeping ends right after this.
    // When WebKit ends it itself in the middle of writing, the database may not answer until the browser is started anew (#739).
    // As long as it doesn't answer, nothing is written, and photos that wait for it are only in this page (#778).
    if (IS_WEBKIT && (!hasGivenUp || isGoingOn)) {
      worker.terminate();
      endedAt ||= Date.now(); // Left again before the storage answered, the page has still seen nothing newer (#1077).
    }
  });
  // Back shows this page again, but its worker is gone. What only this page has would be lost by a reload (#1013).
  addEventListener("pageshow", ({ persisted }) => {
    if (!persisted || !endedAt) return;
    if (page?.wouldLose && !isLettingGo) goOnAfterBack();
    else location.reload();
  });

  async function waitUntilKept(isMoreComing: () => boolean): Promise<void> {
    for (let countThen = -1; ;) {
      if (isMoreComing()) await new Promise((resolve) => setTimeout(resolve, LOOK_AGAIN_MS));
      // The answer says nothing about what was sent to the worker after the question.
      else if (hasGivenUp || (!unwritten && requestCount === countThen)) return;
      else {
        write();
        ask({ task: "tell when settled" });
        countThen = requestCount;
        await new Promise<void>((resolve) => (onKept = resolve));
      }
    }
  }

  function rememberId(id: string): void {
    collageId = id;
    try {
      sessionStorage.setItem(placeOf(WANTED_ID), id);
    } catch {} // Turned off. Then a reload opens the latest collage.
  }

  function noteOpened({ collageId: id, choices, inFile }: OpenedCollage): void {
    if (id) rememberId(ownId = id);
    written = opened = workerHas = choices;
    isStored = choices !== undefined;
    if (choices) notePagesOf(choices);
    if (choices) unwritten = undefined; // It would be written over the collage that was opened.
    sent = undefined;
    areSentStored = true;
    had = new Set(choices && pictureIdsOf(choices));
    everKept = new Set(allPhotosOf(choices));
    try {
      if (id) sessionStorage.removeItem(ADDED_ID); // Without an id the storage failed, and the next start can say it.
    } catch {}
    choicesInFile = inFile === "this" ? choices : inFile === "earlier" ? "unknown" : undefined;
  }

  /**
   * The next visit opens it. An empty one only counts when the person asked for it, not when a tab was opened beside another one. Nor
   * does one that says "Not kept". One whose photos are still being kept does.
   */
  function noteOpen(isAskedFor = false): void {
    if (state.kind === "not kept" || isLettingGo || (!isAskedFor && allPhotosOf(written).length === 0)) return;
    try {
      localStorage.setItem(placeOf(LAST_OPEN_ID), collageId);
    } catch {} // Turned off. Then the next visit opens the collage that was changed last.
    if (allPhotosOf(written).length > 0) notePhotosOf(collageId);
  }

  /** Only with photos. An empty tab doesn't make the next visit forget another one. */
  function comeToFront(): void {
    if (hasCome || document.visibilityState !== "visible" || allPhotosOf(unwritten ?? written).length === 0) return;
    hasCome = true;
    try {
      localStorage.setItem(LAST_IN_FRONT, ownName);
    } catch {}
  }

  /** When this tab is in front, or was until it was hidden and no other one with photos was after it. */
  function noteOpenIfLast(): void {
    try {
      if (localStorage.getItem(LAST_IN_FRONT) === ownName) noteOpen();
    } catch {}
  }

  return {
    open: (onComing, onLate, thisPage) => new Promise((resolve) => {
      const nothing = { collageId: "", missing: [], isReload: false, isRepaired: false, hasNewer: false, otherCount: 0, pictures: [], isNewCopy: false };
      const goOnWithout = (isStillOpening: boolean) => {
        clearTimeout(waiting);
        hasGivenUp = true;
        canStillAnswer = isStillOpening;
        onKept();
        onCopied({ hasNoRoom: false });
        onReadyToClose();
        for (const settle of onOriginals.values()) settle([]);
        for (const settle of onPacked.values()) settle(undefined);
        onPacked.clear();
        onChecked({ problem: "not kept" });
        onKeptFile({ problem: "not kept" });
      };
      const wait = () => {
        goOnWithout(true);
        const waiting = { wasUsed: hasPhotosComing, quittingHelps: IS_WEBKIT && !window.smallCopies }; // The desktop app is no browser.
        show({ kind: "not kept", waiting: { ...waiting, isLong: false } });
        setTimeout(() => {
          if (!canStillAnswer || held) return; // With one that is held back, it has answered.
          show({ kind: "not kept", waiting: { ...waiting, isLong: true } });
          if (!isGoingOn) startSecond(waiting); // After Back, the first one has photos that the page wouldn’t send again.
        }, wasInSecond ? 0 : LONG_WAIT_MS);
        resolve({ ...nothing, hasFailed: true, isStillOpening: true });
      };
      /** The first one still has precedence, until this one has opened and a moment has passed. */
      const startSecond = (waiting: NonNullable<OpenedWithPictures["inSecond"]>) => {
        if (!noteSecond()) return; // What is there would never be found again.
        const [first, second] = [worker, startWorker()];
        const secondPictures: OpenedPicture[] = [];
        /** What comes while the first one still has precedence. */
        let early: KeepingNews[] | undefined;
        const ids = idsIn(true);
        const takeOver = (opened: OpenedCollage) => {
          if (!canStillAnswer || held) return second.terminate();
          first.onerror = () => first.terminate();
          first.onmessage = ({ data }: MessageEvent<KeepingNews>) => {
            if (!("opened" in data)) return;
            first.terminate(); // So another tab can have the collage.
            if (data.opened.collageId) onStorage("answers again");
          };
          worker = second;
          inSecond = true;
          second.onerror = breakDown;
          second.onmessage = listen;
          openLate({ ...opened, pictures: secondPictures, isNewCopy: opened.collageId === ids.newCopyId, inSecond: waiting });
          for (const data of early!) listen({ data });
        };
        second.onerror = () => second.terminate();
        second.onmessage = ({ data }: MessageEvent<KeepingNews>) => {
          if ("pictures" in data) secondPictures.push(...data.pictures);
          else if (!("opened" in data)) early?.push(data);
          else if (data.opened.collageId) {
            early = [];
            void Promise.resolve(data.opened.choices && thisPage.untilShowable(data.opened.choices)).then(() => setTimeout(takeOver, PRECEDENCE_MS, data.opened));
          } else second.terminate(); // It can't be used either.
        };
        second.postMessage({ ...openRequest(ids), inSecond: true, hasSecond: false, isBack: false } satisfies KeepingRequest);
      };
      const breakDown = async (event: Event) => {
        await isReady; // What was read stays.
        const isNew = hasNewVersion();
        worker.terminate();
        missed = [];
        isGoingOn = false;
        endedAt = 0;
        goOnWithout(false);
        onAnswered();
        // Only a script that didn't arrive has no message. `instanceof` wouldn't tell in WebKit, where the event can be of the frame's window.
        // A new version may have taken the script away, which has its own words.
        if (!("message" in event) && hasPhotosKept && !hasOpened && !(await isNew) && thisPage.sayNotLoaded()) return;
        show({ kind: "not kept", ...(!hasOpened && { neverOpened: { wasUsed: hasPhotosComing } }) });
        resolve({ ...nothing, hasFailed: false });
      };
      const openLate = (late: OpenedWithPictures) => {
        const showLate = onLate(late);
        canStillAnswer = false;
        if (!showLate) return worker.terminate(); // So another tab can have the collage.
        hasGivenUp = false;
        clearTimeout(timer);
        unwritten = undefined; // What there is, the page notes again when it stays.
        hasOpened = true;
        forgetHang();
        page = thisPage;
        noteOpened(late);
        comeToFront();
        noteOpenIfLast();
        showLate();
        for (const request of missed) ask(request);
        missed = [];
        tellSilent();
        onAnswered();
      };
      /** A worker that hasn't heard of them needs all their files. */
      const tellSilent = () => silent.size > 0 && ask({ task: "note silent", ids: [...silent.keys()], files: silent });
      /** The page has everything, so only what isn't stored goes to the new worker. */
      const goOnWith = (stored: OpenedCollage) => {
        // Another page changed it since, has it open, or deleted it. What is stored counts then.
        if (stored.hasFailed || (stored.changedAt === undefined ? isStored : stored.changedAt > endedAt)) {
          noteAdded();
          return location.reload();
        }
        clearTimeout(waiting);
        isGoingOn = hasGivenUp = canStillAnswer = false;
        endedAt = 0;
        if (stored.collageId) rememberId(ownId = stored.collageId);
        const known = new Map(pictures.map((picture) => [picture.id, picture]));
        const here = new Map([...unsaved].map(([id, { picture, file }]) => [id, { ...picture, file }]));
        for (const { id, ...picture } of thisPage.picturesNow()) here.set(id, { name: picture.file.name, ...here.get(id), ...picture });
        for (const [id, { file, ...picture }] of here) {
          if (!known.has(id)) ask({ task: "keep picture", id, picture, file });
          else if (!known.get(id)!.file) ask({ task: "keep original", id, file });
        }
        for (const request of missed) if (request.task !== "keep picture") ask(request);
        missed = [];
        tellSilent();
        unwritten ??= written;
        workerHas = undefined;
        write();
        thisPage.askAgain();
        noteOpenIfLast();
        ask({ task: "list other collages" });
        onAnswered();
      };
      goOnAfterBack = () => {
        worker = startWorker();
        worker.onmessage = listen;
        worker.onerror = breakDown;
        pictures = [];
        goOnWithout(true);
        isGoingOn = true;
        waiting = setTimeout(wait, READ_MS);
        worker.postMessage({ ...openRequest({ wantedId: ownId, lastOpenId: undefined }), inSecond, hasSecond: !inSecond && hasNotedSecond(), isBack: true } satisfies KeepingRequest);
      };
      let waiting = setTimeout(wait, ANSWER_MS);
      /** What came after a collage that the page isn't ready for yet. */
      let held: { readonly data: KeepingNews }[] | undefined;
      let isReady: Promise<unknown> | undefined;
      const listen = (news: { readonly data: KeepingNews }) => {
        if (held) return void held.push(news);
        const { data } = news;
        isReady = "opened" in data && data.opened.choices ? thisPage.untilShowable(data.opened.choices) : undefined;
        if (!isReady) return take(news);
        clearTimeout(waiting); // The storage has answered.
        held = [news];
        isReady = isReady.then(async () => {
          for (let next = held!.shift(); next; next = held!.shift()) {
            take(next);
            await new Promise((resolve) => setTimeout(resolve)); // As without waiting: the page has the collage before its small copies come.
          }
          held = undefined;
        });
      };
      const take = ({ data }: { readonly data: KeepingNews }) => {
        if ("leftAreDone" in data) return data.leftAreDone.forEach(forgetLeftChoices);
        if (hasGivenUp) {
          if ("pictures" in data) pictures.push(...data.pictures);
          else if ("opened" in data) isGoingOn ? goOnWith(data.opened) : openLate({ ...data.opened, pictures, isNewCopy: data.opened.collageId === newCopyId });
          return;
        }
        if ("isReading" in data || "isComing" in data || "pictures" in data) {
          clearTimeout(waiting);
          waiting = setTimeout(wait, READ_MS);
        }
        if ("isReading" in data) return;
        if ("isComing" in data) {
          onComing();
          thisPage.loadAhead(data);
        }
        else if ("pictures" in data) pictures.push(...data.pictures);
        else if ("collageId" in data) {
          isLettingGo = false;
          rememberId(ownId = data.collageId);
        }
        else if ("opened" in data) {
          clearTimeout(waiting);
          hasOpened = true;
          forgetHang();
          page = thisPage;
          noteOpened(data.opened);
          comeToFront();
          noteOpenIfLast();
          write(); // What was changed meanwhile, when there was nothing to open.
          resolve({ ...data.opened, pictures, isNewCopy: data.opened.collageId === newCopyId });
        } else if ("thumbnails" in data) for (const { id, bitmap } of data.thumbnails) isLettingGo ? bitmap?.close() : onThumbnail(id, bitmap);
        else if ("storedChoices" in data) {
          if (data.storedChoices !== sentCount || isLettingGo) return;
          areSentStored = true;
          if (sent) isStored = allPhotosOf(sent.choices).length > 0; // It goes with its last photo (#1076).
          if (IS_WEBKIT) forgetLeftChoices(ownId);
        } else if ("needsRoom" in data) void window.roomToKeep!().catch(() => undefined).then((bytes) => ask({ task: "tell room", bytes }));
        else if ("needsPart" in data) void openFile!.read(data.needsPart.start, data.needsPart.end).catch(() => undefined).then((part) => worker.postMessage({ task: "tell part", part } satisfies KeepingRequest, part ? [part] : []));
        else if ("originals" in data) onOriginals.get(data.number)?.(data.originals);
        else if ("packed" in data) {
          onPacked.get(data.number)?.(data.packed);
          onPacked.delete(data.number);
        }
        else if ("checked" in data) onChecked(data.checked);
        else if ("keptFile" in data) onKeptFile(data.keptFile);
        else if ("others" in data) onOthers(data.others);
        else if ("otherCountAfterStart" in data) onStartedAnew?.(data.otherCountAfterStart);
        else if ("copied" in data) onCopied(data.copied);
        else if ("takenIn" in data) {
          if (data.takenIn.isSecondEmpty) localStorage.removeItem(HAS_SECOND);
          if (data.takenIn.count + data.takenIn.leftOutCount + data.takenIn.failedCount > 0) onStorage(data.takenIn);
        }
        else if ("settled" in data) onKept();
        else if ("haveComingBeenKept" in data) onComingKept();
        else if ("unanswered" in data) noteUnanswered(data.unanswered);
        else if ("isReadyToClose" in data) onReadyToClose();
        else if (!isLettingGo) show(data.state, data.knows);
      };
      const idsIn = (second: boolean) => {
        try {
          const copyId = sessionStorage.getItem(placeOf(NEW_COPY_ID, second));
          sessionStorage.removeItem(placeOf(NEW_COPY_ID, second));
          return { wantedId: sessionStorage.getItem(placeOf(WANTED_ID, second)) || undefined, lastOpenId: localStorage.getItem(placeOf(LAST_OPEN_ID, second)) || undefined, newCopyId: copyId };
        } catch {
          return { wantedId: undefined, lastOpenId: undefined, newCopyId: null };
        }
      };
      const openRequest = ({ wantedId, lastOpenId }: Omit<ReturnType<typeof idsIn>, "newCopyId">) =>
        ({ task: "open", wantedId, lastOpenId, left: IS_WEBKIT ? leftChoices() : [], added: IS_WEBKIT ? addedBefore() : undefined, asksForRoom: window.roomToKeep !== undefined, isWebKit: IS_WEBKIT }) as const;
      worker.onmessage = listen;
      worker.onerror = breakDown;
      const ids = idsIn(false);
      newCopyId = ids.newCopyId;
      let hasPhotosComing = false;
      let hasPhotosKept = false;
      /** The page before this one was there, so the first storage is known to hang. */
      let wasInSecond = false;
      try {
        const withPhotosId = localStorage.getItem(LAST_WITH_PHOTOS_ID);
        hasPhotosKept = withPhotosId !== null;
        const comingId = ids.wantedId ?? ids.lastOpenId;
        hasPhotosComing = hasPhotosKept && withPhotosId === comingId;
        if (comingId !== undefined && localStorage.getItem(LAST_WITH_PAGES_ID) === comingId) thisPage.loadAhead({ hasPages: true });
        wasInSecond = sessionStorage.getItem(placeOf(WANTED_ID, true)) !== null;
      } catch {}
      ask({ ...openRequest(ids), inSecond: false, hasSecond: hasNotedSecond(), isBack: false });
    }),
    noteChange(choices, isDragging, isByPerson, isTurn) {
      const before = unwritten ?? written;
      if (choices === before) {
        if (!unwritten || isDragging) return;
      } else {
        if (isTurn && before) turnedFrom.set(choices, turnedFrom.get(before) ?? before);
        unwritten = choices;
        isChange ||= isByPerson;
      }
      clearTimeout(timer);
      const wasQuiet = performance.now() - lastChangeAt > SETTLED_MS;
      lastChangeAt = isDragging ? -Infinity : performance.now(); // Where it was dropped is written at once.
      if (isDragging) return;
      // Photos come and go in one step.
      if (choices.photoIds !== written?.photoIds) write();
      // Firefox and WebKit can end the worker on a reload before it gets what is sent to it then.
      else timer = setTimeout(write, wasQuiet ? 0 : SETTLED_MS);
    },
    notePlaces() {
      // What was opened was kept with its shapes, and what is still unwritten comes soon.
      if (unwritten || written === opened) return;
      unwritten = written;
      write();
    },
    addPicture(id, picture, file) {
      idOf.set(file, id);
      ask({ task: "keep picture", id, picture: { ...picture, name: file.name }, file });
      if (hasAskedToStay) return;
      hasAskedToStay = true;
      // Otherwise the browser may remove everything when the disk gets full.
      void navigator.storage?.persist?.().catch(() => {});
    },
    addFaces: (id, faces) => ask({ task: "keep faces", id, faces }),
    noteSilent(files) {
      ask({ task: "note silent", ids: [...files.keys()], files: new Map([...files].filter(([id]) => !silent.has(id))) }); // Handing over a file takes a moment.
      silent = files;
    },
    addOriginal(id, file) {
      idOf.set(file, id);
      ask({ task: "keep original", id, file });
    },
    keepComing(ids) {
      if (hasGivenUp) return Promise.resolve();
      ask({ task: "keep coming", ids });
      return new Promise((resolve) => {
        onComingKept = resolve;
        setTimeout(resolve, COMING_WITHIN_MS);
      });
    },
    async originalsOf(chosen, areNeeded) {
      const files = chosen.filter((file) => idOf.has(file));
      if (hasGivenUp || files.length === 0) return new Map();
      const number = originalsAsked++;
      const answer = new Promise<readonly (Blob | undefined)[]>((resolve) => {
        onOriginals.set(number, resolve);
        setTimeout(resolve, ORIGINALS_WITHIN_MS, []);
      });
      ask({ task: "find originals", ids: files.map((file) => idOf.get(file)!), areNeeded, number });
      const originals = await answer;
      onOriginals.delete(number);
      return new Map(files.flatMap((file, i) => {
        const kept = originals[i];
        return kept ? [[file, new File([kept], file.name, { type: kept.type, lastModified: file.lastModified })] as const] : [];
      }));
    },
    askForThumbnails(ids) {
      ask({ task: "send thumbnails", ids });
      return !hasGivenUp;
    },
    listOthers: () => ask({ task: "list other collages" }),
    deleteOther(other) {
      forgetPhotosOf(other.id);
      ask({ task: "delete other collage", other });
    },
    bringBackOther: (id) => ask({ task: "bring back other collage", id }),
    copyOther(id) {
      ask({ task: "copy other collage", id });
      return hasGivenUp ? Promise.resolve({ hasNoRoom: false }) : new Promise((resolve) => (onCopied = resolve));
    },
    packed() {
      write();
      const choices = written;
      const number = packedCount++;
      ask({ task: "pack collage", number });
      if (hasGivenUp) return Promise.resolve(undefined);
      return new Promise<Awaited<ReturnType<CollageKeeping["packed"]>>>((resolve) => onPacked.set(number, (packed) => resolve(packed && {
        ...packed,
        noteSaved() {
          if (packed.collageId !== collageId) return;
          choicesInFile = choices;
          ask({ task: "note file", changedAt: packed.changedAt });
        },
      })));
    },
    get inFile() {
      return choicesInFile === undefined ? "nothing" : choicesInFile !== "unknown" && isSameCollage(choicesInFile, unwritten ?? written) ? "this" : "earlier";
    },
    get untilAnswered() {
      return canStillAnswer ? answered : undefined;
    },
    checkFile(file) {
      if (hasGivenUp) return Promise.resolve({ problem: "not kept" });
      write(); // So that a file with this collage is known to be the same.
      openFile = file;
      ask({ task: "check file", size: file.size });
      return new Promise((resolve) => (onChecked = resolve));
    },
    keepFile() {
      if (hasGivenUp) return Promise.resolve({ problem: "not kept" });
      ask({ task: "keep file" });
      return new Promise((resolve) => (onKeptFile = resolve));
    },
    removeKeptFile: (id) => ask({ task: "remove kept file", id }),
    startAnew() {
      write();
      written = opened = workerHas = choicesInFile = sent = undefined;
      isStored = false;
      unsaved.clear();
      areSentStored = true;
      had = new Set();
      everKept = new Set();
      collageId = ""; // What changes before the worker tells the next one doesn't belong to this collage.
      isLettingGo = true;
      ask({ task: "start anew" });
      return new Promise((resolve) => (onStartedAnew = resolve));
    },
    // One wait for all who ask, or they would take each other's answers.
    whenKept: (isMoreComing) => (untilKept ??= waitUntilKept(isMoreComing).finally(() => (untilKept = undefined))),
    leaveFor(otherId, isNewCopy = false) {
      if (otherId) notePhotosOf(otherId);
      written = undefined; // What is noted now is the next one.
      rememberId(otherId ?? crypto.randomUUID());
      try {
        if (otherId && isNewCopy) sessionStorage.setItem(placeOf(NEW_COPY_ID), otherId);
      } catch {} // Turned off. Then nothing says that it is the copy.
      noteOpen(true);
      location.reload();
    },
    get collageId() {
      return ownId;
    },
    async keepPicture(draw) {
      write();
      const drawnFor = written;
      if (allPhotosOf(drawnFor).length === 0) return;
      const picture = await draw();
      // It could show a photo that was removed meanwhile.
      if (picture && !unwritten && written === drawnFor) ask({ task: "keep collage picture", picture });
    },
    get state() {
      return state;
    },
    prepareToClose() {
      write();
      ask({ task: "prepare to close" });
      return hasGivenUp ? Promise.resolve() : new Promise((resolve) => (onReadyToClose = resolve));
    },
    get isUnkept() {
      return unwritten !== undefined || isStateOld || state.kind === "keeping" || state.kind === "not kept" || (state.kind === "kept" && state.partlyKept > 0);
    },
  };
}
