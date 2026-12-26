import { stickerDrawings } from "@quilto/engine";
import type { CollageSticker, StickerDrawingId, StickerPart } from "@quilto/engine";
import file from "./later-stickers.json?url&no-inline";

let parts: Readonly<Partial<Record<StickerDrawingId, readonly StickerPart[]>>> | undefined;
let reading: Promise<void> | undefined;
let onLoaded = () => {};

/** Empty for a later drawing until `loadStickers` is done. */
export const partsOfSticker = (drawing: StickerDrawingId): readonly StickerPart[] => (stickerDrawings[drawing].isLater ? parts?.[drawing] ?? [] : stickerDrawings[drawing].parts);

/** Whether the later drawings can be drawn. What was drawn before that has to be drawn again after it. */
export const hasLaterStickers = () => parts !== undefined;

/** False for a later drawing whose file is not there yet. */
export const isDrawable = (drawing: StickerDrawingId) => !stickerDrawings[drawing].isLater || hasLaterStickers();

/** `run` is called once the later drawings are there. */
export function listenForStickers(run: () => void): void {
  onLoaded = run;
}

/**
 * Reads the parts that these stickers need, on the page or in the worker that saves. Until then nothing of them is
 * drawn. It fails when the file can't be read, and the next call asks for it again. An old copy that the browser kept
 * will do, so this works without a connection.
 */
export async function loadStickers(stickers: readonly Pick<CollageSticker, "drawing">[]): Promise<void> {
  if (parts || !stickers.some(({ drawing }) => stickerDrawings[drawing].isLater)) return;
  await (reading ??= read().finally(() => (reading = undefined)));
}

async function read(): Promise<void> {
  const response = await fetch(file, { cache: "force-cache" });
  if (!response.ok) throw new Error("The stickers' file could not be read");
  parts = await response.json() as typeof parts;
  onLoaded();
}
