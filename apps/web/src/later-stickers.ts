import { stickerDrawings } from "@quilto/engine";
import type { CollageSticker, StickerDrawingId, StickerPart } from "@quilto/engine";
import fileUrl from "./later-stickers.json?url&no-inline";

export const laterStickersUrl = fileUrl;

let parts: Readonly<Partial<Record<StickerDrawingId, readonly StickerPart[]>>> | undefined;
let reading: Promise<void> | undefined;
let onLoaded = () => {};
let findFile = async () => fileUrl;

/** Empty for a later drawing until `loadStickers` is done. */
export const partsOfSticker = (drawing: StickerDrawingId): readonly StickerPart[] => (stickerDrawings[drawing].isLater ? parts?.[drawing] ?? [] : stickerDrawings[drawing].parts);

/** Whether the later drawings can be drawn. What was drawn before that has to be drawn again after it. */
export const hasLaterStickers = () => parts !== undefined;

/** False for a later drawing whose file is not there yet. */
export const isDrawable = (drawing: CollageSticker["drawing"]) => drawing === "more" || !stickerDrawings[drawing].isLater || hasLaterStickers();

/** `run` is called once the later drawings are there. `find` gives the address of their file. */
export function listenForStickers(run: () => void, find: () => Promise<string>): void {
  onLoaded = run;
  findFile = find;
}

/** Whether one of these has its parts in the file. */
export const needsLaterStickers = (stickers: readonly Pick<CollageSticker, "drawing">[]) => stickers.some(({ drawing }) => drawing !== "more" && stickerDrawings[drawing].isLater);

/**
 * Reads the parts that these stickers need, on the page or in the worker that saves. Until then nothing of them is
 * drawn. It fails when the file can't be read, and the next call asks for it again. A worker is told the `address`,
 * because it can have started from one that others can't be found from.
 */
export async function loadStickers(stickers: readonly Pick<CollageSticker, "drawing">[], address?: string): Promise<void> {
  if (parts || !needsLaterStickers(stickers)) return;
  await (reading ??= read(address).finally(() => (reading = undefined)));
}

async function read(address?: string): Promise<void> {
  const response = await fetch(address ?? await findFile());
  if (!response.ok) throw new Error("The stickers' file could not be read");
  parts = await response.json() as typeof parts;
  onLoaded();
}
