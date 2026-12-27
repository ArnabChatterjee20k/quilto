import type { StickerDrawingId, StickerPart } from "@quilto/engine";
import fileUrl from "./later-stickers.json?url&no-inline";

export const laterStickersUrl = fileUrl;

let parts: Readonly<Partial<Record<StickerDrawingId, readonly StickerPart[]>>> | undefined;
let reading: Promise<void> | undefined;
let onLoaded = () => {};
let findFile = async () => fileUrl;

/** Empty until `loadStickers` is done. */
export const partsOfSticker = (drawing: StickerDrawingId): readonly StickerPart[] => parts?.[drawing] ?? [];

/** Whether stickers can be drawn. What was drawn before that has to be drawn again after it. */
export const hasLaterStickers = () => parts !== undefined;

/** `run` is called once the drawings are there. `find` gives the address of their file. */
export function listenForStickers(run: () => void, find: () => Promise<string>): void {
  onLoaded = run;
  findFile = find;
}

/**
 * Reads the drawings if there are stickers, on the page or in the worker that saves. Until then nothing of them is
 * drawn. It fails when the file can't be read, and the next call asks for it again. A worker is told the `address`,
 * because it can have started from one that others can't be found from.
 */
export async function loadStickers(stickers: readonly unknown[], address?: string): Promise<void> {
  if (parts || stickers.length === 0) return;
  await (reading ??= read(address).finally(() => (reading = undefined)));
}

async function read(address?: string): Promise<void> {
  const response = await fetch(address ?? await findFile());
  if (!response.ok) throw new Error("The stickers' file could not be read");
  parts = await response.json() as typeof parts;
  onLoaded();
}
