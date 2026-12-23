/** Asking whether a dropped item is a folder takes about 0.1 ms, so 1,000 photos would hold up the page. */
const MOST_ITEMS_ASKED = 100;

/** Calls `onFiles` with files the person picks, drops anywhere on the page or pastes, in the order they gave them. */
export function listenForFiles(onFiles: (files: Promise<File[]>) => void): void {
  for (const source of ["photos", "folder"]) {
    const input = document.querySelector<HTMLInputElement>(`#choose-${source}`)!;
    for (const button of document.querySelectorAll(`[data-choose=${source}]`))
      button.addEventListener("click", () => input.click());
    input.addEventListener("change", () => {
      const files = [...(input.files ?? [])].filter((file) => !(file.webkitRelativePath || file.name).split("/").some(isHidden));
      if (source === "folder") files.sort((a, b) => byName(a.webkitRelativePath, b.webkitRelativePath));
      input.value = ""; // So choosing the same files again counts as a change.
      onFiles(Promise.resolve(files));
    });
  }

  addEventListener("paste", (event) => {
    const files = [...(event.clipboardData?.files ?? [])];
    if (files.length === 0) return;
    event.preventDefault();
    onFiles(Promise.resolve(files));
  });

  const setDragging = (isDragging: boolean) => document.body.toggleAttribute("data-dragging-files", isDragging);
  addEventListener("dragover", (event) => {
    if (!event.dataTransfer?.types.includes("Files")) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    setDragging(true);
  });
  addEventListener("dragleave", (event) => {
    if (event.relatedTarget === null) setDragging(false);
  });
  addEventListener("drop", (event) => {
    setDragging(false);
    if (!event.dataTransfer?.types.includes("Files")) return;
    event.preventDefault();
    onFiles(droppedFiles(event.dataTransfer));
  });
}

async function droppedFiles(dropped: DataTransfer): Promise<File[]> {
  const items = [...dropped.items].filter((item) => item.kind === "file");
  // Only a folder named like a photo has a type, so in a big drop an item with a type is taken for a file.
  const isTakenForFile = (item: DataTransferItem) => items.length > MOST_ITEMS_ASKED && item.type !== "";
  // Items are only readable before the first await.
  const sources = items.map((item) => (isTakenForFile(item) ? null : item.webkitGetAsEntry()) ?? item.getAsFile());
  const files = await Promise.all(sources.map((source) => (source === null || source instanceof File ? source : filesIn(source))));
  return files.flat().filter((file) => file !== null).filter((file) => !isHidden(file.name));
}

/** Every file in a dropped file or folder. Folders are read in name order. */
async function filesIn(entry: FileSystemEntry): Promise<File[]> {
  if (isHidden(entry.name)) return [];
  if (entry.isFile)
    return new Promise((resolve) => (entry as FileSystemFileEntry).file((file) => resolve([file]), () => resolve([unreadable(entry)])));
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  const entries: FileSystemEntry[] = [];
  for (;;) {
    // A folder is read in batches; an empty one means the end.
    const batch = await new Promise<FileSystemEntry[] | null>((resolve) => reader.readEntries(resolve, () => resolve(null)));
    if (batch === null) return [unreadable(entry)];
    if (batch.length === 0) break;
    entries.push(...batch);
  }
  entries.sort((a, b) => byName(a.name, b.name));
  return (await Promise.all(entries.map(filesIn))).flat();
}

/** An empty file, so the import lists it by name with the others it couldn't open. */
function unreadable(entry: FileSystemEntry): File {
  return new File([], entry.name);
}

const byName = new Intl.Collator(undefined, { numeric: true }).compare;

/** Such as .DS_Store, which people don't know is in their folder. */
function isHidden(name: string): boolean {
  return name.startsWith(".");
}
