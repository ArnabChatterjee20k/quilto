/** Where a picture is written until it is complete. */
export interface PictureFile {
  write(bytes: Uint8Array<ArrayBuffer>): void;
  /** The finished file. Nothing can be written afterwards. */
  finish(type: string): Promise<Blob>;
  /** Gives the space back. */
  discard(): Promise<void>;
}

/** Only workers have this, and TypeScript only knows it there. */
interface WorkerFileHandle extends FileSystemFileHandle {
  createSyncAccessHandle(): Promise<{ write(bytes: Uint8Array<ArrayBuffer>): number; truncate(size: number): void; flush(): void; close(): void }>;
}

const NAMES = ["picture-1", "picture-2", "picture-3", "picture-4"];
/** On disk, in the browser's private storage for this site. In memory where there is none, as in a private window. */
export async function openPictureFile(): Promise<PictureFile> {
  return (await openOnDisk()) ?? inMemory();
}

/**
 * Removes the pictures that `isSpare` picks by when they were last written, except those being written now. A saved
 * picture stays on disk for a while, because no browser says when a download has copied it.
 */
export async function removePictures(isSpare: (writtenAt: number) => boolean): Promise<void> {
  const folder = await privateFolder();
  if (!folder) return;
  for (const name of NAMES) {
    try {
      const { lastModified } = await (await folder.getFileHandle(name)).getFile();
      if (isSpare(lastModified)) await folder.removeEntry(name);
    } catch {
      // It isn't there, or another tab is writing it.
    }
  }
}

async function privateFolder(): Promise<FileSystemDirectoryHandle | undefined> {
  try {
    return await navigator.storage.getDirectory();
  } catch {
    return undefined;
  }
}

async function openOnDisk(): Promise<PictureFile | undefined> {
  const folder = await privateFolder();
  if (!folder) return undefined;
  for (const name of NAMES) {
    try {
      const handle = (await folder.getFileHandle(name, { create: true })) as WorkerFileHandle;
      const disk = await handle.createSyncAccessHandle(); // Fails while another tab writes this one.
      disk.truncate(0);
      return {
        write(bytes) {
          if (disk.write(bytes) < bytes.length) throw new DOMException("The disk is full", "QuotaExceededError");
        },
        async finish(type) {
          disk.flush();
          disk.close();
          return (await handle.getFile()).slice(undefined, undefined, type);
        },
        async discard() {
          disk.close();
          await folder.removeEntry(name).catch(() => {});
        },
      };
    } catch {
      // Tries the next one.
    }
  }
  return undefined;
}

function inMemory(): PictureFile {
  let parts: BlobPart[] = [];
  return {
    write: (bytes) => void parts.push(bytes),
    finish: async (type) => new Blob(parts, { type }),
    async discard() {
      parts = [];
    },
  };
}
