import type { CopyNews, CopyRequest } from "./collage-file-worker.ts";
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

type Outcome = SavedCollageFile | "canceled" | PictureProblem;

/** Where a collage file will be. */
export interface CollageFilePlace {
  /** Never the whole file in memory: 1,000 photos can have several GB. Aborting leaves nothing behind, and then the outcome has no meaning. */
  save(file: File, signal: AbortSignal, onProgress: (part: number) => void): Promise<Outcome>;
  /** When there will be no file. */
  giveUp(): Promise<void>;
}

const PART_BYTES = 16 * 1024 * 1024;
const nothing = async () => {};

/** Whether the browser first copies the file to its private files, which takes the room of the file once more. */
export const copiesFirst = () => !window.saveFile && !window.showSaveFilePicker;

/** Asks the person where the browser can write there. That has to come right after a press. Undefined when they changed their mind. */
export async function chooseCollageFilePlace(name: string): Promise<CollageFilePlace | undefined> {
  if (window.saveFile) return { save: saveWithProgram, giveUp: nothing };
  if (window.showSaveFilePicker) {
    try {
      const handle = await window.showSaveFilePicker({ suggestedName: name, startIn: "downloads", types: [{ description: "Quilto collage", accept: { "application/x-quilto": [".quilto"] } }] });
      return await chosenPlace(handle);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return undefined;
    } // Not allowed here, such as inside another page.
  }
  return { save: saveToDownloads, giveUp: nothing };
}

async function saveWithProgram(file: File, signal: AbortSignal, onProgress: (part: number) => void): Promise<Outcome> {
  try {
    const folder = await saveFile(file, file.name, signal, onProgress);
    return folder === undefined ? "canceled" : { kind: "saved", where: `now in ${folder}`, copy: undefined };
  } catch (error) {
    return problemOf(error);
  }
}

async function chosenPlace(handle: FileSystemFileHandle): Promise<CollageFilePlace> {
  // The browser has made an empty file already, or emptied the one that was there.
  const isEmpty = (await handle.getFile()).size === 0;
  const giveUp = async () => {
    if (isEmpty) await handle.remove?.().catch(() => {});
  };
  return {
    giveUp,
    async save(file, signal, onProgress) {
      let writing: FileSystemWritableFileStream | undefined;
      try {
        writing = await handle.createWritable();
        for (let start = 0; start < file.size; start += PART_BYTES) {
          signal.throwIfAborted();
          await writing.write(file.slice(start, start + PART_BYTES)); // The page never has these bytes.
          onProgress(Math.min(1, (start + PART_BYTES) / file.size));
        }
        signal.throwIfAborted();
        await writing.close(); // Only now it is at its place.
        signal.throwIfAborted();
        return { kind: "saved", where: `saved as “${handle.name}”`, copy: undefined };
      } catch (error) {
        await writing?.abort().catch(() => {});
        await giveUp();
        return problemOf(error);
      }
    },
  };
}

async function saveToDownloads(file: File, signal: AbortSignal, onProgress: (part: number) => void): Promise<Outcome> {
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
  await saveFile(copy.file, file.name, signal);
  return { kind: "saved", where: "now in Downloads", copy };
}

/** Settles when `signal` is aborted, too. */
function copyToPrivateFiles(request: CopyRequest, signal: AbortSignal, onProgress: (part: number) => void): Promise<{ readonly isOnDisk: boolean } | { readonly problem: PictureProblem }> {
  const worker = new Worker(new URL("./collage-file-worker.ts", import.meta.url), { type: "module" });
  return new Promise<{ readonly isOnDisk: boolean } | { readonly problem: PictureProblem }>((resolve) => {
    signal.addEventListener("abort", () => resolve({ isOnDisk: false }), { once: true });
    worker.onerror = () => resolve({ problem: { kind: "unknown" } });
    worker.onmessage = ({ data }: MessageEvent<CopyNews>) => ("progress" in data ? onProgress(data.progress) : resolve(data));
    worker.postMessage(request);
  }).finally(() => worker.terminate());
}

/** The browser's own word for it, so not exact. */
export async function hasRoomToCopy(bytes: number): Promise<boolean> {
  const { usage = 0, quota = Infinity } = (await navigator.storage?.estimate?.().catch(() => undefined)) ?? {};
  return quota - usage > bytes;
}
