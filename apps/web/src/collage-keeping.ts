import type { FaceBox } from "@quilto/engine";
import type { CollageChoices } from "./collage-choices.ts";
import { withHiddenTiles } from "./kept-collage.ts";
import type { KeptPicture, KeptPlaces } from "./kept-collage.ts";
import type { KeepingNews, KeepingRequest, KeepingState, OpenedCollage, OpenedPicture, OtherCollage } from "./keeping-worker.ts";

/** How long nothing must change before the choices are written. */
const SETTLED_MS = 500;
/** How long the browser's database may take to answer, and after that every step of reading. Then the page starts without it. */
const ANSWER_MS = 6000;
const READ_MS = 20_000;
/** Survives a reload, but is this tab's own. */
const LAST_ID = "collage";

declare global {
  interface Window {
    /**
     * Set before the page starts by a program that knows better than `navigator.storage` how much room the disk has. Gives
     * how many bytes of photos may still be kept.
     */
    roomToKeep?: () => Promise<number>;
  }
}

/** Keeps the collage in this browser, so it is still there after the tab was closed. A worker does all of it. */
export interface CollageKeeping {
  /**
   * The last collage that no other tab has open. Without choices when there is none. Call it once, before anything else.
   * `onComing` is called as soon as one is found.
   */
  open(onComing: () => void): Promise<OpenedCollage & { readonly pictures: readonly OpenedPicture[] }>;
  /** Call it after every change. Nothing is written while `isDragging`. */
  noteChange(choices: CollageChoices, isDragging: boolean): void;
  /** The shapes of added photos are known. They can move the others. */
  noteImported(): void;
  addPicture(id: string, picture: Omit<KeptPicture, "name" | "fileSize" | "fileDate">, file: File): void;
  /** After its picture. */
  addFaces(id: string, faces: readonly FaceBox[]): void;
  /** The person added a photo again whose original was missing. */
  addOriginal(id: string, file: File): void;
  /** Asks for thumbnails from the small copies. Returns false when that can't be answered. */
  askForThumbnails(ids: readonly string[]): boolean;
  /** Asks for the kept collages that no tab has open. The answer goes to `onOthers`. */
  findOthers(): void;
  /** Only as they were when they were found. `onOthers` gets what is left. */
  removeOthers(others: readonly OtherCollage[]): void;
  /** What was opened can't be shown. It stays stored, and the next collage is another one. Returns the kept ones. */
  startAnew(): Promise<readonly OtherCollage[]>;
  /** Removes at once what Undo could still bring back. Then the program can close. */
  prepareToClose(): Promise<void>;
  /** Whether closing the page now would lose something. */
  readonly isUnkept: boolean;
}

export function createCollageKeeping(nameOf: (photoId: string) => string, placesOf: (choices: CollageChoices) => KeptPlaces | undefined, onThumbnail: (photoId: string, bitmap: ImageBitmap | null) => void, onOthers: (others: readonly OtherCollage[], leftCount: number) => void, onState: (state: KeepingState) => void): CollageKeeping {
  const worker = new Worker(new URL("./keeping-worker.ts", import.meta.url), { type: "module" });
  const ask = (request: KeepingRequest) => worker.postMessage(request);
  const pictures: OpenedPicture[] = [];
  let state: KeepingState = { kind: "empty" };
  let unwritten: CollageChoices | undefined;
  let written: CollageChoices | undefined;
  let opened: CollageChoices | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let hasAskedToStay = false;
  let onReadyToClose = () => {};
  let hasGivenUp = false;
  let onStartedAnew: ((others: readonly OtherCollage[]) => void) | undefined;

  function show(news: KeepingState): void {
    state = news;
    onState(news);
  }

  function write(): void {
    clearTimeout(timer);
    if (!unwritten) return;
    ask({ task: "keep choices", choices: withHiddenTiles(unwritten, opened?.arrangement), photoNames: unwritten.photoIds.map(nameOf), places: placesOf(unwritten) });
    written = unwritten;
    unwritten = undefined;
  }

  // The first can still be a tab in the background, the second is the last sign of life.
  document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && write());
  addEventListener("pagehide", () => {
    write();
    ask({ task: "finish" });
  });

  function rememberId(collageId: string): void {
    try {
      sessionStorage.setItem(LAST_ID, collageId);
    } catch {} // Turned off. Then a reload opens the latest collage.
  }

  return {
    open: (onComing) => new Promise((resolve) => {
      const giveUp = (hasFailed: boolean) => {
        clearTimeout(waiting);
        worker.terminate();
        hasGivenUp = true;
        onReadyToClose();
        show({ kind: "not kept" });
        resolve({ collageId: "", missing: [], isReload: false, isRepaired: false, hasNewer: false, others: [], hasFailed, pictures: [] });
      };
      let waiting = setTimeout(giveUp, ANSWER_MS, true);
      worker.onmessage = ({ data }: MessageEvent<KeepingNews>) => {
        if ("isReading" in data || "isComing" in data || "pictures" in data) {
          clearTimeout(waiting);
          waiting = setTimeout(giveUp, READ_MS, true);
        }
        if ("isReading" in data) return;
        if ("isComing" in data) onComing();
        else if ("pictures" in data) pictures.push(...data.pictures);
        else if ("collageId" in data) rememberId(data.collageId);
        else if ("opened" in data) {
          clearTimeout(waiting);
          if (data.opened.collageId) rememberId(data.opened.collageId);
          written = opened = data.opened.choices;
          resolve({ ...data.opened, pictures });
        } else if ("thumbnails" in data) for (const { id, bitmap } of data.thumbnails) onThumbnail(id, bitmap);
        else if ("needsRoom" in data) void window.roomToKeep!().catch(() => undefined).then((bytes) => ask({ task: "tell room", bytes }));
        else if ("others" in data) onOthers(data.others, data.leftCount);
        else if ("othersAfterStart" in data) onStartedAnew?.(data.othersAfterStart);
        else if ("isReadyToClose" in data) onReadyToClose();
        else show(data.state);
      };
      worker.onerror = () => giveUp(false);
      let lastId: string | undefined;
      try {
        lastId = sessionStorage.getItem(LAST_ID) || undefined;
      } catch {}
      ask({ task: "open", lastId, asksForRoom: window.roomToKeep !== undefined });
    }),
    noteChange(choices, isDragging) {
      if (choices === (unwritten ?? written)) {
        if (!unwritten || isDragging) return;
      } else unwritten = choices;
      clearTimeout(timer);
      if (isDragging) return;
      // Photos come and go in one step.
      if (choices.photoIds !== written?.photoIds) write();
      else timer = setTimeout(write, SETTLED_MS);
    },
    noteImported() {
      // What was opened was kept with its shapes, and what is still unwritten comes soon.
      if (unwritten || written === opened) return;
      unwritten = written;
      write();
    },
    addPicture(id, picture, file) {
      ask({ task: "keep picture", id, picture: { ...picture, name: file.name }, file });
      if (hasAskedToStay) return;
      hasAskedToStay = true;
      // Otherwise the browser may remove everything when the disk gets full.
      void navigator.storage?.persist?.().catch(() => {});
    },
    addFaces: (id, faces) => ask({ task: "keep faces", id, faces }),
    addOriginal: (id, file) => ask({ task: "keep original", id, file }),
    askForThumbnails(ids) {
      ask({ task: "send thumbnails", ids });
      return !hasGivenUp;
    },
    findOthers: () => ask({ task: "find other collages" }),
    removeOthers: (others) => ask({ task: "remove other collages", others }),
    startAnew() {
      write();
      written = opened = undefined;
      ask({ task: "start anew" });
      return new Promise((resolve) => (onStartedAnew = resolve));
    },
    prepareToClose() {
      write();
      ask({ task: "prepare to close" });
      return hasGivenUp ? Promise.resolve() : new Promise((resolve) => (onReadyToClose = resolve));
    },
    get isUnkept() {
      return unwritten !== undefined || state.kind === "keeping" || state.kind === "not kept" || (state.kind === "kept" && state.partlyKept > 0);
    },
  };
}
