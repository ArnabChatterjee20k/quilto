import type { CollageChoices } from "./collage-choices.ts";
import type { KeptPicture } from "./kept-collage.ts";
import type { KeepingNews, KeepingRequest, KeepingState, OpenedCollage, OpenedPicture } from "./keeping-worker.ts";

/** How long nothing must change before the choices are written. */
const SETTLED_MS = 500;
/** Survives a reload, but is this tab's own. */
const LAST_ID = "collage";

/** Keeps the collage in this browser, so it is still there after the tab was closed. A worker does all of it. */
export interface CollageKeeping {
  /** The last collage that no other tab has open. Without choices when there is none. Call it once, before anything else. */
  open(): Promise<OpenedCollage & { readonly pictures: readonly OpenedPicture[] }>;
  /** Call it after every change. Nothing is written while `isDragging`. */
  noteChange(choices: CollageChoices, isDragging: boolean): void;
  addPicture(id: string, picture: KeptPicture, file: File): void;
  removeOthers(): void;
  /** Whether closing the page now would lose something. */
  readonly isUnkept: boolean;
}

export function createCollageKeeping(nameOf: (photoId: string) => string, onThumbnail: (photoId: string, bitmap: ImageBitmap | null) => void, onState: (state: KeepingState) => void): CollageKeeping {
  const worker = new Worker(new URL("./keeping-worker.ts", import.meta.url), { type: "module" });
  const ask = (request: KeepingRequest) => worker.postMessage(request);
  const pictures: OpenedPicture[] = [];
  let state: KeepingState = { kind: "empty" };
  let unwritten: CollageChoices | undefined;
  let written: CollageChoices | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let hasAskedToStay = false;

  function show(news: KeepingState): void {
    state = news;
    onState(news);
  }

  function write(): void {
    clearTimeout(timer);
    if (!unwritten) return;
    ask({ task: "keep choices", choices: unwritten, photoNames: unwritten.photoIds.map(nameOf) });
    written = unwritten;
    unwritten = undefined;
  }

  // The first can still be a tab in the background, the second is the last sign of life.
  document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && write());
  addEventListener("pagehide", () => {
    write();
    ask({ task: "finish" });
  });

  return {
    open: () => new Promise((resolve) => {
      worker.onmessage = ({ data }: MessageEvent<KeepingNews>) => {
        if ("pictures" in data) pictures.push(...data.pictures);
        else if ("opened" in data) {
          try {
            sessionStorage.setItem(LAST_ID, data.opened.collageId);
          } catch {} // Turned off. Then a reload opens the latest collage.
          written = data.opened.choices;
          resolve({ ...data.opened, pictures });
        } else if ("thumbnails" in data) for (const { id, bitmap } of data.thumbnails) onThumbnail(id, bitmap);
        else show(data.state);
      };
      worker.onerror = () => {
        show({ kind: "not kept" });
        resolve({ collageId: "", missing: [], isReload: false, isRepaired: false, hasNewer: false, otherCount: 0, pictures: [] });
      };
      let lastId: string | undefined;
      try {
        lastId = sessionStorage.getItem(LAST_ID) || undefined;
      } catch {}
      ask({ task: "open", lastId });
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
    addPicture(id, picture, file) {
      ask({ task: "keep picture", id, picture, file });
      if (hasAskedToStay) return;
      hasAskedToStay = true;
      // Otherwise the browser may remove everything when the disk gets full.
      void navigator.storage?.persist?.().catch(() => {});
    },
    removeOthers: () => ask({ task: "remove other collages" }),
    get isUnkept() {
      return unwritten !== undefined || state.kind === "keeping" || state.kind === "not kept" || (state.kind === "kept" && state.partlyKept > 0);
    },
  };
}
