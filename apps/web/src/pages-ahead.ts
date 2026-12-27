import type { PictureSaving } from "./save-picture.ts";

type Draw = (onProgress: (part: number) => void, onTryAgain: () => void) => PictureSaving;

/** `key` has everything that its picture depends on, so that only the same one is used. Nothing when it can't be drawn. */
export type PageAhead = () => Promise<{ readonly key: string; readonly draw: Draw } | undefined>;

/** Pages that are drawn before anybody pressed Save, or are being drawn. */
export interface PagesAhead {
  /** It is gone from here then, and whoever takes it has to release it. */
  take(key: string, ...listeners: Parameters<Draw>): PictureSaving | undefined;
  /** No other page begins. */
  hold(): void;
  /** Lets go of all that nobody took. */
  release(): void;
}

/** Draws them one after the other. `onIdle` runs when no page is being drawn any more. */
export function drawAhead(pages: readonly PageAhead[], onIdle: () => void): PagesAhead {
  const drawn = new Map<string, { readonly saving: PictureSaving; part: number; onProgress: (part: number) => void; onTryAgain: () => void }>();
  let isHeld = false;
  const run = async () => {
    for (const prepare of pages) {
      const page = isHeld ? undefined : await prepare().catch(() => undefined);
      if (isHeld) return;
      if (!page) continue;
      const entry = {
        saving: page.draw((part) => entry.onProgress((entry.part = part)), () => entry.onTryAgain()),
        part: 0, onProgress: (_part: number) => {}, onTryAgain: () => {},
      };
      drawn.set(page.key, entry);
      const { kind } = await entry.saving.result;
      if (kind !== "finished") drawn.delete(page.key); // The save tries it again.
    }
  };
  void run().finally(onIdle);
  return {
    take(key, onProgress, onTryAgain) {
      const entry = drawn.get(key);
      if (!entry) return undefined;
      drawn.delete(key);
      Object.assign(entry, { onProgress, onTryAgain });
      onProgress(entry.part);
      return entry.saving;
    },
    hold() {
      isHeld = true;
    },
    release() {
      isHeld = true;
      for (const { saving } of drawn.values()) {
        saving.cancel();
        void saving.result.then((picture) => picture.kind === "finished" && picture.release());
      }
      drawn.clear();
      onIdle();
    },
  };
}
