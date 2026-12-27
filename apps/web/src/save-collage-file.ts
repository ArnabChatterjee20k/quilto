import { COLLAGE_ENDING, COLLAGE_TYPE } from "./collage-file.ts";
import type { CopyNews, CopyRequest } from "./collage-file-worker.ts";
import { noteFailures } from "./new-version.ts";
import { collageFileWorker } from "./parts.ts";
import { newPictureName, removePicture, takePicture } from "./picture-file.ts";
import type { PictureProblem } from "./picture-problem.ts";
import { problemOf } from "./picture-problem.ts";
import { saveFile } from "./save-file.ts";
import { areFilesHeld } from "./save-picture.ts";

declare global {
  interface Window {
    /** Only Chromium has it. */
    showSaveFilePicker?: (options: { suggestedName: string; startIn: string; types: readonly { description: string; accept: Record<string, readonly string[]> }[] }) => Promise<FileSystemFileHandle>;
  }
  interface FileSystemFileHandle {
    remove?(): Promise<void>;
  }
}

export interface SavedCollageFile {
  readonly kind: "saved";
  /** Such as "now in Downloads". */
  readonly where: string;
  /** What can be shared, until it is released. */
  readonly copy: { readonly file: File; release(): void } | undefined;
}

/** The browser empties a file as soon as it is chosen, and doesn't tell whether there was one before. */
export interface EmptiedChosenFile {
  readonly kind: "emptied chosen file";
  readonly problem: PictureProblem | "canceled";
}

type Outcome = SavedCollageFile | EmptiedChosenFile | "canceled" | PictureProblem;

const PART_BYTES = 16 * 1024 * 1024;

/** Whether the browser first copies the file to its private files, which takes the room of the file once more. */
export const copiesFirst = () => !window.saveFile && !window.showSaveFilePicker;

/**
 * First asks where the file should go, except in browsers that only know Downloads. Call it right after a press, or the browser doesn't ask. Then
 * `make` makes the file, and gives nothing when that was canceled. Never the whole file in memory: 1,000 photos can have several GB.
 * With `isToSend` it goes nowhere, and is only made ready to share. Aborting leaves nothing behind. Then only "emptied chosen file" still has a meaning, and what was saved has to be released.
 */
export async function saveCollageFile(name: string, make: () => Promise<File | undefined>, signal: AbortSignal, onProgress: (part: number) => void, isToSend = false): Promise<Outcome> {
  try {
    if (window.saveFile) {
      const folder = await saveFile(make, name, signal, onProgress);
      return folder === undefined ? "canceled" : { kind: "saved", where: `now in ${folder}`, copy: undefined };
    }
    const chosen = await choosePlace(name);
    if (chosen === "canceled") return chosen;
    if (chosen) return await saveToChosen(chosen, make, signal, onProgress);
    const file = await make();
    return file ? await saveToDownloads(file, signal, onProgress, isToSend) : "canceled";
  } catch (error) {
    return problemOf(error);
  }
}

/** Nothing when the browser has no way to ask, or doesn't allow it here, such as inside another page. */
async function choosePlace(name: string): Promise<FileSystemFileHandle | "canceled" | undefined> {
  try {
    return await window.showSaveFilePicker?.({ suggestedName: name, startIn: "downloads", types: [{ description: "Quilto collage", accept: { [COLLAGE_TYPE]: [COLLAGE_ENDING] } }] });
  } catch (error) {
    return error instanceof DOMException && error.name === "AbortError" ? "canceled" : undefined;
  }
}

let placesChosen = 0;

async function saveToChosen(handle: FileSystemFileHandle, make: () => Promise<File | undefined>, signal: AbortSignal, onProgress: (part: number) => void): Promise<Outcome> {
  placesChosen++;
  // The browser has made an empty file already, or emptied the one that was there.
  const isEmpty = (await handle.getFile()).size === 0;
  let writing: FileSystemWritableFileStream | undefined;
  try {
    const file = await Promise.race([make(), untilAborted(signal)]); // Making it can take long, and the empty file goes at once.
    signal.throwIfAborted();
    if (!file) throw new DOMException("Canceled", "AbortError");
    writing = await handle.createWritable();
    for (let start = 0; start < file.size; start += PART_BYTES) {
      signal.throwIfAborted();
      await writing.write(file.slice(start, start + PART_BYTES)); // The page never has these bytes.
      onProgress(Math.min(1, (start + PART_BYTES) / file.size));
    }
    signal.throwIfAborted();
    await writing.close(); // Only now it is at its place.
    signal.throwIfAborted();
    // A page can't change the name that the person chose.
    const advice = handle.name.toLowerCase().endsWith(COLLAGE_ENDING) ? "" : `. Add ${COLLAGE_ENDING} to its name, so that it can be opened again`;
    return { kind: "saved", where: `saved as “${handle.name}”${advice}`, copy: undefined };
  } catch (error) {
    await writing?.abort().catch(() => {});
    if (!isEmpty) throw error;
    await removeEmpty(handle);
    return { kind: "emptied chosen file", problem: error instanceof DOMException && error.name === "AbortError" ? "canceled" : problemOf(error) };
  }
}

/** The browser can refuse it for a moment after the writing was given up. */
const REMOVE_TRIES = 10;
const REMOVE_EVERY_MS = 200;

async function removeEmpty(handle: FileSystemFileHandle): Promise<void> {
  const place = placesChosen; // The next save can go to the same file.
  for (let i = 0; handle.remove && i < REMOVE_TRIES && place === placesChosen; i++) {
    try {
      return await handle.remove();
    } catch (error) {
      if (error instanceof DOMException && error.name === "NotFoundError") return;
      await new Promise((resolve) => setTimeout(resolve, REMOVE_EVERY_MS));
    }
  }
}

const untilAborted = (signal: AbortSignal) => new Promise<undefined>((resolve) => signal.addEventListener("abort", () => resolve(undefined), { once: true }));

async function saveToDownloads(file: File, signal: AbortSignal, onProgress: (part: number) => void, isToSend: boolean): Promise<Outcome> {
  if (!(await hasRoomToCopy(file.size))) return { kind: "no room" };
  await areFilesHeld;
  if (signal.aborted) return "canceled";
  const name = newPictureName();
  const copied = await copyToPrivateFiles({ file, name }, signal, onProgress);
  if (signal.aborted || "problem" in copied) {
    void removePicture(name);
    return "problem" in copied ? copied.problem : "canceled";
  }
  // Without private files the browser puts the parts together while it saves them.
  const { file: taken, release } = copied.isOnDisk ? await takePicture(name, file.type) : { file, release() {} };
  const copy = { file: new File([taken], file.name, { type: file.type }), release };
  if (signal.aborted) {
    release();
    return "canceled";
  }
  if (isToSend) return { kind: "saved", where: "ready to send", copy };
  await saveFile(copy.file, file.name, signal);
  return { kind: "saved", where: "now in Downloads", copy };
}

/** Settles when `signal` is aborted, too. */
async function copyToPrivateFiles(request: CopyRequest, signal: AbortSignal, onProgress: (part: number) => void): Promise<{ readonly isOnDisk: boolean } | { readonly problem: PictureProblem }> {
  const url = await Promise.race([collageFileWorker.load(), untilAborted(signal)]);
  if (!url || signal.aborted) return { isOnDisk: false };
  const worker = noteFailures(new Worker(url, { type: "module", name: "collage-file-worker" }));
  return new Promise<{ readonly isOnDisk: boolean } | { readonly problem: PictureProblem }>((resolve) => {
    signal.addEventListener("abort", () => resolve({ isOnDisk: false }), { once: true });
    worker.onerror = ({ message }) => resolve({ problem: { kind: "unknown", reason: message || "The worker for the file didn’t start" } });
    worker.onmessage = ({ data }: MessageEvent<CopyNews>) => ("progress" in data ? onProgress(data.progress) : resolve(data));
    worker.postMessage(request);
  }).finally(() => worker.terminate());
}

/** The browser's own word for it, so not exact. */
export async function hasRoomToCopy(bytes: number): Promise<boolean> {
  const { usage = 0, quota = Infinity } = (await navigator.storage?.estimate?.().catch(() => undefined)) ?? {};
  return quota - usage > bytes;
}
