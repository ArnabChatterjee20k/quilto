import "@ui-sdk/web/dialog";
import "@ui-sdk/web/progress";
import { COLLAGE_ENDING, sizeText } from "./collage-file.ts";
import type { FileProblem } from "./collage-file.ts";
import type { CollageKeeping, ReadableCollageFile } from "./collage-keeping.ts";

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

export const isCollageFile = ({ name }: File) => name.toLowerCase().endsWith(COLLAGE_ENDING);

/**
 * Opens a collage file: it becomes one of the kept collages, and the page starts again with it. `leave` first makes sure that
 * the collage that is open is kept. Returns what opens a file that the page has. Before `isReady` ends, nothing opens.
 */
export function createCollageOpening(keeping: () => CollageKeeping, isReady: Promise<void>, leave: (leave: () => void) => Promise<void>, goTo: (collageId: string) => void, announce: (text: string) => void): (file: File) => Promise<void> {
  const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
  const dialog = element<HTMLElementTagNameMap["ui-dialog"]>("open-file-dialog");
  const progress = dialog.querySelector("ui-progress")!;
  const stop = element("stop-opening-file");
  /** Goes up with each file and each Cancel, so only the last one counts. */
  let attempt = 0;
  /** Ends when the storage is done with the file before. */
  let isReading: Promise<unknown> = Promise.resolve();

  const cancel = () => void attempt++;
  dialog.addEventListener("openchange", ({ detail }) => !detail.value && cancel()); // With Escape or a press beside it.
  stop.addEventListener("click", () => {
    cancel();
    dialog.open = false;
  });

  function show(title: string, text: string, isDone: boolean): void {
    element("open-file-title").textContent = title;
    element("open-file-text").textContent = text;
    progress.hidden = isDone;
    stop.textContent = isDone ? "OK" : "Cancel";
    dialog.open = true;
  }

  function showProblem(problem: FileProblem, size: number): void {
    show("This file can’t be opened", explanationOf(problem, size), true);
  }

  async function open(file: ReadableCollageFile): Promise<void> {
    await isReady;
    if (document.body.inert) return; // Quilto is closing.
    const mine = ++attempt;
    const read = async (start: number, end: number) => {
      const bytes = mine === attempt ? await file.read(start, end) : undefined;
      progress.value = file.size === 0 ? 0 : end / file.size;
      return bytes;
    };
    await isReading;
    if (mine !== attempt) return;
    const untilAnswered = keeping().untilAnswered;
    if (untilAnswered) {
      show("Waiting to open this file…", "It opens as soon as the storage on this device answers.", false);
      progress.hidden = true;
      await untilAnswered;
      if (mine !== attempt || document.body.inert) return;
      dialog.open = false;
    }
    const checking = keeping().checkFile({ size: file.size, read });
    isReading = checking;
    const checked = await checking;
    if (mine !== attempt) return;
    if ("problem" in checked) return showProblem(checked.problem, file.size);
    if (checked.keptId !== undefined && checked.keptId === keeping().collageId) {
      dialog.open = false; // It can still be about the file before.
      return announce("This collage is open already");
    }
    await leave(() => void (async () => {
      element<HTMLElementTagNameMap["ui-dialog"]>("leave-dialog").open = false; // "Leave anyway" was pressed.
      if (checked.keptId !== undefined) return goTo(checked.keptId);
      if (mine !== attempt) return;
      progress.value = 0;
      show("Opening the collage…", "Its photos are copied to this device.", false);
      const keepingFile = keeping().keepFile();
      isReading = keepingFile;
      const kept = await keepingFile;
      if (mine !== attempt) return "keptId" in kept ? keeping().removeKeptFile(kept.keptId) : undefined; // Canceled after the last photo was read.
      if ("problem" in kept) showProblem(kept.problem, file.size);
      else goTo(kept.keptId);
    })());
  }

  async function openGiven(): Promise<void> {
    await isReady;
    try {
      const file = await window.takeCollageFile!();
      if (file) await open(file);
    } catch {
      showProblem("unreadable", 0);
    }
  }

  const input = element<HTMLInputElement>("choose-collage-file");
  // A phone doesn't know what kind of file this is, so it would offer none. And for photos alone it has a better way to pick them.
  if (matchMedia("(pointer: coarse)").matches) input.accept = "";
  else element<HTMLInputElement>("choose-photos").accept += `,${COLLAGE_ENDING}`;
  element("open-collage-file").addEventListener("click", () => input.click());
  addEventListener("keydown", (event) => {
    if (event.key.toLowerCase() !== "o" || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
    event.preventDefault();
    if (![...document.querySelectorAll("ui-dialog")].some((each) => each.open)) input.click();
  });
  input.addEventListener("change", () => {
    const [file] = input.files ?? [];
    input.value = "";
    if (file) void openFile(file);
  });
  if (window.takeCollageFile) {
    window.openCollageFile = () => void openGiven();
    void openGiven();
  }

  const openFile = (file: File) => open({ size: file.size, read: async (start, end) => file.slice(start, end) });
  return openFile;
}

function explanationOf(problem: FileProblem, size: number): string {
  switch (problem) {
    case "foreign": return "It is no collage that was saved with Quilto.";
    case "damaged": return "It is damaged, or a part of it is missing.";
    case "newer": return `It was saved with a newer Quilto. ${window.takeCollageFile ? "Update Quilto" : "Load this page again"} to open it.`;
    case "unreadable": return "It can’t be read now. It may have been moved, deleted or changed.";
    case "no room": return `There isn’t enough room on this device: it needs ${sizeText(size)}. Free some space, then open it again.`;
    case "not kept": return `Quilto can’t keep collages on this device now, and it needs that to open one. ${window.takeCollageFile ? "Close Quilto and open it again" : "Load this page again"}.`;
  }
}
