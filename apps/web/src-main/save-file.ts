/**
 * A file that is still to be made is asked for once the person picked where it goes. When there is none, nothing is saved.
 * Aborting the signal stops the writing and leaves an earlier file as it was. What it settles with then has no meaning.
 */
type SaveFile = (file: Blob | (() => Promise<Blob | undefined>), name: string, signal: AbortSignal, onProgress?: (part: number) => void) => Promise<string | undefined>;

declare global {
  interface Window {
    /**
     * Set before the page starts by a program that has its own way to save, as the desktop app does. Gives the name of the
     * folder the person picked, or nothing when they changed their mind. Rejects with a DOMException named
     * QuotaExceededError when the disk is full, and NoModificationAllowedError when the folder can't be written to.
     */
    saveFile?: SaveFile;
  }
}

/** Gives the name of the folder that has the file now, or nothing when the person changed their mind. A browser puts it in Downloads. */
export const saveFile: SaveFile = async (file, name, signal, onProgress) => {
  if (window.saveFile) return window.saveFile(file, name, signal, onProgress);
  const made = typeof file === "function" ? await file() : file;
  if (!made) return undefined;
  const link = document.createElement("a");
  link.href = URL.createObjectURL(made);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  return "Downloads";
};
