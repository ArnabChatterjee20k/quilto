/** Where a picture is written until it is complete. */
export interface PictureFile {
  write(bytes: Uint8Array<ArrayBuffer>): void;
  /** Nothing can be written afterwards. The picture itself when it is in memory. On disk, `takePicture` gives it. */
  finish(type: string): Promise<Blob | undefined>;
  /** Gives the space back. */
  discard(): Promise<void>;
}

/** TypeScript doesn't know this yet. Only workers have it. */
interface WorkerFileHandle extends FileSystemFileHandle {
  createSyncAccessHandle(): Promise<{ write(bytes: Uint8Array<ArrayBuffer>): number; truncate(size: number): void; flush(): void; close(): void }>;
}

/** Long enough for a download to have started copying its file. No browser says when. */
const DOWNLOAD_MS = 60_000;
/** The same when the page closes, where a picture that stays can stay for good. A copy that has begun is finished anyway. */
const DOWNLOAD_BEFORE_LEAVING_MS = 10_000;
/** A busy browser can take most of a second to let go of the file of a stopped worker. */
const REMOVE_TRIES = 50;
const REMOVE_EVERY_MS = 200;

/** Every page load has its own files and holds a lock while it is open, so other tabs leave them alone. */
export const page = `${Date.now()}-${Math.random()}`;
/** A page holds it while it is open. */
export const lockName = (ofPage: string) => `quilto-pictures-${ofPage}`;
let pictureCount = 0;

export interface TakenPicture {
  readonly file: Blob;
  /** Nobody starts to copy the file from now on. It goes once copies that have begun had their time. */
  release(): void;
}

/** Resolves when the files of this page are safe from other tabs. Call it before writing any. */
export function holdPictureFiles(): Promise<void> {
  return new Promise((resolve) => {
    if (!navigator.locks) return resolve();
    navigator.locks.request(lockName(page), () => {
      resolve();
      return new Promise(() => {}); // Until the page is gone.
    }).catch(() => resolve());
  });
}

export function newPictureName(): string {
  return `picture_${page}_${pictureCount++}`;
}

/** On disk, in the browser's private storage for this site. In memory where there is none, as in a private window. */
export async function openPictureFile(name: string): Promise<PictureFile> {
  return (await openOnDisk(name)) ?? inMemory();
}

/** Removes what earlier visits left behind, also when they crashed. Pictures of tabs that are open stay, and new ones until their download had its time. */
export async function removeOldPictures(): Promise<void> {
  const folder = (await privateFolder()) as (FileSystemDirectoryHandle & { keys(): AsyncIterable<string> }) | undefined;
  if (!folder) return;
  const names: string[] = [];
  for await (const name of folder.keys()) if (/^(picture|unfinished)/.test(name)) names.push(name);
  let soonest = Infinity;
  for (const name of names) {
    const owner = name.split("_")[1] ?? name;
    await navigator.locks.request(lockName(owner), { ifAvailable: true }, async (lock) => {
      if (!lock) return;
      const age = Date.now() - (await writtenAtIn(folder, name));
      if (age >= 0 && age < DOWNLOAD_MS) soonest = Math.min(soonest, DOWNLOAD_MS - age);
      else await folder.removeEntry(name).catch(() => {});
    });
  }
  if (soonest < Infinity) setTimeout(removeOldPictures, soonest);
}

/** Tries for a while: the file of a worker that was just stopped may still be in use, or not even be there yet. */
export async function removePicture(name: string): Promise<void> {
  const folder = await privateFolder();
  if (!folder) return;
  for (let i = 0; i < REMOVE_TRIES; i++) {
    if (await folder.removeEntry(name).then(() => true, () => false)) return;
    await new Promise((resolve) => setTimeout(resolve, REMOVE_EVERY_MS));
  }
}

/** For a program that saves by itself, so nothing needs them once it closes. Tries as long as `removePicture`. */
export async function removeOwnPictures(): Promise<void> {
  const folder = (await privateFolder()) as (FileSystemDirectoryHandle & { keys(): AsyncIterable<string> }) | undefined;
  if (!folder || pictureCount === 0) return;
  for (let i = 0; i < REMOVE_TRIES; i++) {
    const names: string[] = [];
    for await (const name of folder.keys()) if (name.split("_")[1] === page) names.push(name);
    if (names.length === 0) return;
    await Promise.all(names.map((name) => folder.removeEntry(name).catch(() => {})));
    if (i > 0) await new Promise((resolve) => setTimeout(resolve, REMOVE_EVERY_MS));
  }
}

/** A complete picture, for a download or for sharing. */
export async function takePicture(name: string, type: string): Promise<TakenPicture> {
  const folder = (await privateFolder())!;
  const file = await (await folder.getFileHandle(name)).getFile();
  const takenAt = Date.now();
  const leave = () => {
    if (Date.now() - takenAt >= DOWNLOAD_BEFORE_LEAVING_MS) void folder.removeEntry(name).catch(() => {});
  };
  addEventListener("pagehide", leave);
  let isReleased = false;
  return {
    file: file.slice(undefined, undefined, type),
    release() {
      if (isReleased) return;
      isReleased = true;
      setTimeout(() => {
        removeEventListener("pagehide", leave);
        void removePicture(name);
      }, DOWNLOAD_MS);
    },
  };
}

/** 0 when it isn't there any more. */
async function writtenAtIn(folder: FileSystemDirectoryHandle, name: string): Promise<number> {
  try {
    return (await (await folder.getFileHandle(name)).getFile()).lastModified;
  } catch {
    return 0;
  }
}

async function privateFolder(): Promise<FileSystemDirectoryHandle | undefined> {
  try {
    return await navigator.storage.getDirectory();
  } catch {
    return undefined;
  }
}

/** Undefined where there are no private files, as in some private windows. */
export async function openOnDisk(name: string): Promise<PictureFile | undefined> {
  const folder = await privateFolder();
  if (!folder) return undefined;
  let handle: WorkerFileHandle;
  let disk: Awaited<ReturnType<WorkerFileHandle["createSyncAccessHandle"]>>;
  try {
    handle = (await folder.getFileHandle(name, { create: true })) as WorkerFileHandle;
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
      await folder.removeEntry(name).catch(() => {});
    },
  };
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
