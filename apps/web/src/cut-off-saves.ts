import { lockName, page } from "./picture-file.ts";

/** In `localStorage`, for each page that is saving. It stays when the page ends in the middle of that. */
const PREFIX = "saving-";

/** `pages ahead`: nobody had pressed Save yet. */
export type SavedKind = "picture" | "video" | "collage file" | "pages ahead";

/** A save that never ended, because its page was closed. */
export interface CutOffSave {
  readonly kind: SavedKind;
  /** The device closed the page, probably for want of memory. It wasn't the person. */
  readonly hasDied: boolean;
}

let saving: SavedKind | undefined;

/** Call it when a save begins, and with nothing when it has ended in any way. */
export function noteSaving(kind: SavedKind | undefined): void {
  saving = kind;
  write(true);
}

function write(hasDied: boolean): void {
  try {
    if (saving) localStorage.setItem(PREFIX + page, JSON.stringify({ kind: saving, hasDied } satisfies CutOffSave));
    else localStorage.removeItem(PREFIX + page);
  } catch {} // Turned off or full. Then the next visit says nothing.
}

// A page that dies has no time for this.
addEventListener("pagehide", () => saving && write(false));
addEventListener("pageshow", () => saving && write(true));

/** Each is told only once. Those of pages that are still open are left alone. */
export async function takeCutOffSaves(): Promise<CutOffSave[]> {
  const found: CutOffSave[] = [];
  try {
    for (const key of Object.keys(localStorage).filter((key) => key.startsWith(PREFIX) && key !== PREFIX + page)) {
      await navigator.locks.request(lockName(key.slice(PREFIX.length)), { ifAvailable: true }, (lock) => {
        if (!lock) return;
        const text = localStorage.getItem(key);
        localStorage.removeItem(key);
        const { kind, hasDied } = JSON.parse(text ?? "{}") as Partial<CutOffSave>;
        if (kind === "picture" || kind === "video" || kind === "collage file" || kind === "pages ahead") found.push({ kind, hasDied: hasDied === true });
      });
    }
  } catch {} // No storage, no locks, or something else was there.
  return found;
}
