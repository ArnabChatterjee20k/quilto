/** Where a picture is written until it is complete. */
export interface PictureFile {
  write(bytes: Uint8Array<ArrayBuffer>): void;
  /** Nothing can be written afterwards. The picture itself when it is in memory. On disk, `takeFinishedPicture` gives it. */
  finish(type: string): Promise<Blob | undefined>;
  /** Gives the space back. */
  discard(): Promise<void>;
}

/** TypeScript doesn't know these yet. Only workers have the second one. */
interface WorkerFileHandle extends FileSystemFileHandle {
  move(name: string): Promise<void>;
  createSyncAccessHandle(): Promise<{ write(bytes: Uint8Array<ArrayBuffer>): number; truncate(size: number): void; flush(): void; close(): void }>;
}

/** Several, so that a new picture doesn't replace one that a download may still be copying. */
const NAMES = ["picture-1", "picture-2", "picture-3", "picture-4"];
/** Until it is complete, a picture has a name of its own that starts like this. */
const UNFINISHED = "unfinished-";
/** A busy browser can take most of a second to let go of the file of a stopped worker. */
const REMOVE_TRIES = 50;
const REMOVE_EVERY_MS = 200;

export function newUnfinishedName(): string {
  return `${UNFINISHED}${Date.now()}-${Math.random()}`;
}

/** On disk, in the browser's private storage for this site. In memory where there is none, as in a private window. */
export async function openPictureFile(unfinishedName: string): Promise<PictureFile> {
  return (await openOnDisk(unfinishedName)) ?? inMemory();
}

/**
 * Removes the pictures that `isSpare` picks by when they were last written. A saved
 * picture stays on disk for a while, because no browser says when a download has copied it.
 */
export async function removePictures(isSpare: (writtenAt: number) => boolean): Promise<void> {
  const folder = await privateFolder();
  if (!folder) return;
  for (const name of NAMES) {
    const writtenAt = await writtenAtIn(folder, name);
    if (writtenAt !== undefined && isSpare(writtenAt)) await folder.removeEntry(name).catch(() => {});
  }
}

/** Removes what stopped workers left behind. Files that another tab is writing now can't be removed. */
export async function removeUnfinishedPictures(): Promise<void> {
  const folder = (await privateFolder()) as (FileSystemDirectoryHandle & { keys(): AsyncIterable<string> }) | undefined;
  if (!folder) return;
  const names: string[] = [];
  for await (const name of folder.keys()) if (name.startsWith(UNFINISHED)) names.push(name);
  for (const name of names) await folder.removeEntry(name).catch(() => {});
}

/** Removes the file of a worker that was just stopped. It may still be in use, or not even be there yet. */
export async function removeUnfinishedPicture(name: string): Promise<void> {
  const folder = await privateFolder();
  if (!folder) return;
  for (let i = 0; i < REMOVE_TRIES; i++) {
    if (await folder.removeEntry(name).then(() => true, () => false)) return;
    await new Promise((resolve) => setTimeout(resolve, REMOVE_EVERY_MS));
  }
}

async function writtenAtIn(folder: FileSystemDirectoryHandle, name: string): Promise<number | undefined> {
  try {
    return (await (await folder.getFileHandle(name)).getFile()).lastModified;
  } catch {
    return undefined; // It isn't there.
  }
}

async function privateFolder(): Promise<FileSystemDirectoryHandle | undefined> {
  try {
    return await navigator.storage.getDirectory();
  } catch {
    return undefined;
  }
}

async function openOnDisk(unfinishedName: string): Promise<PictureFile | undefined> {
  const folder = await privateFolder();
  if (!folder) return undefined;
  let handle: WorkerFileHandle;
  let disk: Awaited<ReturnType<WorkerFileHandle["createSyncAccessHandle"]>>;
  try {
    handle = (await folder.getFileHandle(unfinishedName, { create: true })) as WorkerFileHandle;
    disk = await handle.createSyncAccessHandle();
  } catch {
    return undefined;
  }
  return {
    write(bytes) {
      if (disk.write(bytes) < bytes.length) throw new DOMException("The disk is full", "QuotaExceededError");
    },
    async finish() {
      disk.flush();
      disk.close();
      return undefined;
    },
    async discard() {
      disk.close();
      await folder.removeEntry(unfinishedName).catch(() => {});
    },
  };
}

/**
 * Gives a complete picture the name that was unused for longest. For the page, not the worker: until the page takes it,
 * Cancel can still remove it.
 */
export async function takeFinishedPicture(unfinishedName: string, type: string): Promise<Blob> {
  const folder = (await privateFolder())!;
  const handle = (await folder.getFileHandle(unfinishedName)) as WorkerFileHandle;
  await replaceOldest(folder, handle);
  return (await handle.getFile()).slice(undefined, undefined, type);
}

async function replaceOldest(folder: FileSystemDirectoryHandle, handle: WorkerFileHandle): Promise<void> {
  const writtenAt = await Promise.all(NAMES.map(async (name) => ({ name, at: (await writtenAtIn(folder, name)) ?? 0 })));
  for (const { name } of writtenAt.sort((a, b) => a.at - b.at)) {
    try {
      await folder.removeEntry(name).catch(() => {}); // It isn't there.
      return await handle.move(name);
    } catch {
      // Another tab just took this name. Tries the next one.
    }
  }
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
