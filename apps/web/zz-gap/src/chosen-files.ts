import { COLLAGE_TYPE } from "./collage-file.ts";

/** Asking whether a dropped item is a folder takes about 0.1 ms, so 1,000 photos would hold up the page. */
const MOST_ITEMS_ASKED = 100;

/** A dropped or pasted item, read while the browser allows it. */
interface GivenItem {
  readonly entry: FileSystemEntry | null;
  readonly file: File | null;
}

declare global {
  interface Window {
    /** The page itself holds what is chosen, dropped or pasted before the scripts are there, until `stop`. `source` is the input's. */
    readonly earlyFiles?: { readonly given: readonly { readonly source: "photos" | "folder" | "collage-file" | undefined; readonly items: readonly GivenItem[] }[]; stop(): void };
  }
}

/** A photo that a single file can be dropped on. */
export interface DropTargets {
  photoAt(event: DragEvent): string | undefined;
  /** What letting go now would replace. */
  show(photoId: string | undefined): void;
}

/** What the hint says while files are dragged. A single one that the browser gives no type is a collage, a folder or an unusual photo. */
type Dragged = "one photo" | "more" | "collage" | "unknown";

/**
 * Calls `onFiles` with files the person picks, drops anywhere on the page or pastes, in the order they gave them. The page itself opens
 * the choice, so that it works before the scripts are there.
 * One file that is dropped on a photo comes with that photo's id. `isFolder` if there are folders among them, which take a while.
 */
export function listenForFiles(targets: DropTargets, onFiles: (files: Promise<File[]>, chosen: { readonly droppedOn?: string | undefined; readonly isFolder?: boolean }) => void): void {
  const takePicked = (source: string, picked: readonly File[]) => {
    const files = picked.filter((file) => !pathInPickedFolder(file).some(isHidden));
    if (source === "folder") files.sort((a, b) => byName(a.webkitRelativePath, b.webkitRelativePath));
    onFiles(Promise.resolve(files), { isFolder: source === "folder" });
  };
  for (const source of ["photos", "folder"]) {
    const input = document.querySelector<HTMLInputElement>(`#choose-${source}`)!;
    input.addEventListener("change", () => {
      const files = [...(input.files ?? [])];
      input.value = ""; // So choosing the same files again counts as a change.
      takePicked(source, files);
    });
  }

  const early = window.earlyFiles;
  early?.stop();
  for (const { source, items } of early?.given ?? []) if (source !== "collage-file") queueMicrotask(() => {
    if (source) return takePicked(source, items.map(({ file }) => file!));
    const { files, isFolder } = filesOfItems(items);
    onFiles(files, { isFolder });
  });

  addEventListener("paste", (event) => {
    const files = [...(event.clipboardData?.files ?? [])];
    if (files.length === 0) return;
    event.preventDefault();
    onFiles(Promise.resolve(files), {});
  });

  const stopDragging = () => {
    delete document.body.dataset.draggingFiles;
    targets.show(undefined);
  };
  const filesOf = ({ dataTransfer }: DragEvent) => [...dataTransfer!.items].filter(({ kind }) => kind === "file");
  const isOneFile = (event: DragEvent) => filesOf(event).length === 1;
  const draggedIn = (event: DragEvent): Dragged => {
    const [{ type } = { type: "" }, ...others] = filesOf(event);
    if (others.length > 0) return "more";
    return type === "" ? "unknown" : type === COLLAGE_TYPE ? "collage" : "one photo";
  };
  // When something else comes under the mouse, the browser only asks with "dragenter", and refuses a drop at that moment without an answer.
  for (const type of ["dragenter", "dragover"] as const) addEventListener(type, (event) => {
    if (!event.dataTransfer?.types.includes("Files")) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    const dragged = draggedIn(event);
    document.body.dataset.draggingFiles = dragged;
    targets.show(dragged === "one photo" ? targets.photoAt(event) : undefined);
  });
  addEventListener("dragleave", (event) => {
    if (event.relatedTarget === null) stopDragging();
  });
  addEventListener("drop", (event) => {
    stopDragging();
    if (!event.dataTransfer?.types.includes("Files")) return;
    event.preventDefault();
    const isPhoto = isOneFile(event) && ![...event.dataTransfer.items].find(({ kind }) => kind === "file")!.webkitGetAsEntry()?.isDirectory;
    const { files, isFolder } = droppedFiles(event.dataTransfer);
    onFiles(files, { droppedOn: isPhoto ? targets.photoAt(event) : undefined, isFolder });
  });
}

interface GivenFiles {
  readonly files: Promise<File[]>;
  readonly isFolder: boolean;
}

function droppedFiles(dropped: DataTransfer): GivenFiles {
  const items = [...dropped.items].filter((item) => item.kind === "file");
  // Only a folder named like a photo has a type, so in a big drop an item with a type is taken for a file.
  const isTakenForFile = (item: DataTransferItem) => items.length > MOST_ITEMS_ASKED && item.type !== "";
  // Items are only readable before the first await.
  return filesOfItems(items.map((item) => {
    const entry = isTakenForFile(item) ? null : item.webkitGetAsEntry();
    return { entry, file: !entry || entry.isFile ? item.getAsFile() : null };
  }));
}

function filesOfItems(items: readonly GivenItem[]): GivenFiles {
  const files = items.map(({ entry, file }) => {
    if ((!entry && !file) || (!entry?.isDirectory && isHidden((entry ?? file)!.name))) return [];
    // In WebKit, the entry of a file that isn't on the disk can't be read, but the file can.
    return entry ? filesIn(entry, entry.isFile ? file : null) : [file!];
  });
  return { files: Promise.all(files).then((all) => all.flat()), isFolder: items.some(({ entry }) => entry?.isDirectory) };
}

/** The folders and name that lead to a chosen file, without the folder the person picked: they want that one even if it is hidden. */
function pathInPickedFolder(file: File): string[] {
  return file.webkitRelativePath === "" ? [file.name] : file.webkitRelativePath.split("/").slice(1);
}

/** Every file in a dropped file or folder, except hidden ones inside a folder. Folders are read in name order. `otherwise` is for a file whose entry can't be read. */
async function filesIn(entry: FileSystemEntry, otherwise: File | null = null): Promise<File[]> {
  if (entry.isFile)
    return new Promise((resolve) => (entry as FileSystemFileEntry).file((file) => resolve([file]), () => resolve([otherwise ?? unreadable(entry)])));
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  const entries: FileSystemEntry[] = [];
  for (;;) {
    // A folder is read in batches; an empty one means the end.
    const batch = await new Promise<FileSystemEntry[] | null>((resolve) => reader.readEntries(resolve, () => resolve(null)));
    if (batch === null) {
      const folder = unreadable(entry);
      unreadFolders.add(folder);
      return [folder];
    }
    if (batch.length === 0) break;
    entries.push(...batch);
  }
  const shown = entries.filter(({ name }) => !isHidden(name)).sort((a, b) => byName(a.name, b.name));
  return (await Promise.all(shown.map((one) => filesIn(one)))).flat();
}

/** An empty file, so the import lists it by name with the others it couldn't open. */
function unreadable(entry: FileSystemEntry): File {
  return new File([], entry.name);
}

const unreadFolders = new WeakSet<File>();

/** A folder that the browser couldn't read stands among the files with its name. */
export const isUnreadFolder = (file: File): boolean => unreadFolders.has(file);

const byName = new Intl.Collator(undefined, { numeric: true }).compare;

/** What other programs put beside photos, and other common files, for where the browser doesn't know their type. */
const OTHER_ENDING = /\.(aae|csv|db|docx?|gpx|html?|ini|json|lnk|log|m4a|md|mov|mp[34]|pdf|quilto|txt|url|xlsx?|xmp|zip)$/i;

/** Whether it is worth trying to open: a video would be read into memory as a whole. True when only opening it can tell. */
export function mayBePhoto(file: File): boolean {
  if (isUnreadFolder(file)) return false;
  const { name, type } = file;
  return type === "" ? !OTHER_ENDING.test(name) : type.startsWith("image/");
}

/** Such as .DS_Store, which people don't know is in their folder. */
function isHidden(name: string): boolean {
  return name.startsWith(".");
}
