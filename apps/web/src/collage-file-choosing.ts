import type { ReadableCollageFile } from "./collage-keeping.ts";
import type { CollageOpening } from "./collage-opening.ts";

declare global {
  interface Window {
    /**
     * Set before the page starts by a program that opens collage files, as the desktop app does. Gives the file that the
     * person opened outside the page, such as with a double click, once. Rejects when it can't be read.
     */
    takeCollageFile?: () => Promise<ReadableCollageFile | undefined>;
    /** For that program to call when there is one. */
    openCollageFile?: () => void;
  }
}

export const ENDING = /\.quilto$/i;
export const isCollageFile = ({ name }: File) => ENDING.test(name);

/**
 * Lets the person choose a collage file. Returns what opens a file that the page has, which waits until `opening` is there.
 * `takesLook` says whether the file is a look and was used as one.
 */
export function createCollageFileChoosing(opening: () => Promise<CollageOpening>, takesLook: (file: File) => Promise<boolean>): (file: File) => Promise<void> {
  const openFile = async (file: File) => {
    if (!(await takesLook(file))) await (await opening()).open({ name: file.name, size: file.size, read: (start, end) => file.slice(start, end).arrayBuffer() });
  };
  const openGiven = async () => (await opening()).openGiven();

  const input = document.querySelector<HTMLInputElement>("#choose-collage-file")!;
  addEventListener("keydown", (event) => {
    if (event.key.toLowerCase() !== "o" || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
    event.preventDefault();
    if (![...document.querySelectorAll("ui-dialog")].some((each) => each.open)) input.click();
  });
  const takeFile = () => {
    const [file] = input.files ?? [];
    input.value = "";
    if (file) void openFile(file);
  };
  input.addEventListener("change", takeFile);
  if (input.files?.length) queueMicrotask(takeFile); // Chosen after `earlyFiles` stopped.
  for (const { source, items } of window.earlyFiles?.given ?? []) if (source === "collage-file") queueMicrotask(() => void openFile(items[0]!.file!));
  if (window.takeCollageFile) {
    window.openCollageFile = () => void openGiven();
    void openGiven();
  }
  return openFile;
}
