import type { PictureProblem } from "./picture-problem.ts";
import { problemOf } from "./picture-problem.ts";
import { saveFile } from "./save-file.ts";

/** A folder that the person picked for several files. */
export interface ChosenFolder {
  readonly name: string;
  /** Under this name, or a similar one if there is a file with it already. Never replaces one. Rejects as `window.saveFile` does. */
  write(file: File, signal: AbortSignal, onProgress: (part: number) => void): Promise<void>;
}

declare global {
  interface Window {
    /** Set by a program that has its own way to save, as `saveFile` is. Gives nothing when the person changed their mind. */
    chooseFolder?: () => Promise<ChosenFolder | undefined>;
    /** Only Chromium has it. */
    showDirectoryPicker?: (options: { id: string; mode: "readwrite"; startIn: string }) => Promise<FileSystemDirectoryHandle>;
  }
}

/** Where a browser can't do that, several files are saved as one ZIP. */
export const canChooseFolder = () => Boolean(window.chooseFolder ?? window.showDirectoryPicker);

/** Call it right after a press, or a browser doesn't ask. Nothing when it can't, or doesn't allow it here, such as inside another page. */
export async function chooseFolder(): Promise<ChosenFolder | "canceled" | undefined> {
  try {
    if (window.chooseFolder) return (await window.chooseFolder()) ?? "canceled";
    const folder = await window.showDirectoryPicker?.({ id: "pages", mode: "readwrite", startIn: "pictures" });
    return folder && inBrowser(folder);
  } catch (error) {
    return error instanceof DOMException && error.name === "AbortError" ? "canceled" : undefined;
  }
}

const inBrowser = (folder: FileSystemDirectoryHandle): ChosenFolder => ({
  name: folder.name,
  async write(file, signal, onProgress) {
    const handle = await folder.getFileHandle(await freeName(folder, file.name), { create: true });
    let written = 0;
    try {
      const writing = await handle.createWritable();
      await file.stream().pipeThrough(new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
        transform(bytes, controller) {
          written += bytes.length;
          onProgress(written / file.size);
          controller.enqueue(bytes);
        },
      })).pipeTo(writing, { signal });
    } catch (error) {
      await folder.removeEntry(handle.name).catch(() => {}); // It is still empty.
      throw error;
    }
  },
});

/** Such as "Summer 2 (3).png". */
async function freeName(folder: FileSystemDirectoryHandle, name: string): Promise<string> {
  const [start, ending] = [name.slice(0, name.lastIndexOf(".")), name.slice(name.lastIndexOf("."))];
  for (let i = 1; ; i++) {
    const other = i === 1 ? name : `${start} (${i})${ending}`;
    const isFree = await folder.getFileHandle(other).then(() => false, (error: unknown) => {
      if (error instanceof DOMException && error.name === "NotFoundError") return true;
      if (error instanceof DOMException && error.name === "TypeMismatchError") return false; // A folder.
      throw error;
    });
    if (isFree) return other;
  }
}

export type FilesSaved =
  | { readonly kind: "saved"; readonly folder: string; readonly isZip: boolean }
  /** The first `count` are there. */
  | PartlySaved;
export interface PartlySaved {
  readonly kind: "partly saved";
  readonly folder: string;
  readonly count: number;
  readonly problem: PictureProblem;
}

/** Saves all into the folder, or without one as a ZIP. */
export async function saveFiles(files: readonly File[], folder: ChosenFolder | undefined, asZip: (signal: AbortSignal, onProgress: (part: number) => void) => Promise<File>, signal: AbortSignal, onProgress: (part: number) => void): Promise<FilesSaved | PictureProblem> {
  let count = 0;
  try {
    if (!folder) {
      const file = await asZip(signal, onProgress);
      signal.throwIfAborted();
      return { kind: "saved", folder: (await saveFile(file, file.name, signal))!, isZip: true };
    }
    for (const file of files) {
      signal.throwIfAborted();
      await folder.write(file, signal, (part) => onProgress((count + part) / files.length));
      count++;
    }
    return { kind: "saved", folder: folder.name, isZip: false };
  } catch (error) {
    const problem: PictureProblem = error instanceof DOMException && error.name === "NotAllowedError" ? { kind: "folder not writable" } : problemOf(error);
    return folder && count > 0 ? { kind: "partly saved", folder: folder.name, count, problem } : problem;
  }
}
