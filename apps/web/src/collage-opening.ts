import "@ui-sdk/web/dialog";
import "@ui-sdk/web/progress";
import { isClosing } from "./closing.ts";
import { sizeText } from "./collage-file.ts";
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

const CHECKING = "Quilto checks it first.";
const ENDING = /\.quilto$/i;
const shownName = (name: string) => name.replace(ENDING, "") || name;
export const isCollageFile = ({ name }: File) => ENDING.test(name);

/**
 * Opens a collage file: it becomes one of the kept collages, and the page starts again with it. `leave` first makes sure that
 * the collage that is open is kept. Returns what opens a file that the page has. Before `isReady` ends, nothing opens. `takesLook` says whether the file is a look and was used as one.
 */
export function createCollageOpening(keeping: () => CollageKeeping, isReady: Promise<void>, leave: (leave: () => void) => Promise<void>, goTo: (collageId: string) => void, announce: (text: string) => void, takesLook: (file: File) => Promise<boolean>): (file: File) => Promise<void> {
  const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
  const dialog = element<HTMLElementTagNameMap["ui-dialog"]>("open-file-dialog");
  const progress = dialog.querySelector("ui-progress")!;
  const stop = element("stop-opening-file");
  /** Goes up with each file and each Cancel, so only the last one counts. */
  let attempt = 0;
  /** Ends when the storage is done with the file before. */
  let isReading: Promise<unknown> = Promise.resolve();

  const cancel = () => void attempt++;
  dialog.addEventListener("openchange", ({ detail }) => !detail.value && cancel()); // With Escape, or also a press beside it once nothing is being opened.
  stop.addEventListener("click", () => {
    cancel();
    dialog.open = false;
  });

  function show(title: string, text: string, isDone: boolean): void {
    element("open-file-title").textContent = title;
    element("open-file-text").textContent = text;
    progress.hidden = isDone;
    stop.textContent = isDone ? "OK" : "Cancel";
    dialog.closeOnOutsidePress = isDone; // Opening can take a minute, and somebody who comes back from another program presses anywhere.
    dialog.open = true;
  }

  function showProblem(problem: FileProblem, size: number, name = "This file"): void {
    show(`${shownName(name)} can’t be opened`, explanationOf(problem, size), true);
  }

  function showOpening(name: string, text: string): void {
    progress.value = null;
    show(`Opening ${shownName(name)}…`, text, false);
  }

  async function open(file: ReadableCollageFile): Promise<void> {
    if (isClosing()) return; // Quilto is closing.
    const mine = ++attempt;
    showOpening(file.name, CHECKING);
    await isReady;
    if (mine !== attempt) return;
    const read = async (start: number, end: number) => {
      const part = mine === attempt ? await file.read(start, end) : undefined;
      if (mine === attempt) progress.value = file.size === 0 ? 0 : end / file.size;
      return part;
    };
    await isReading;
    if (mine !== attempt) return;
    const untilAnswered = keeping().untilAnswered;
    if (untilAnswered) {
      show("Waiting to open this file…", "It opens as soon as the storage on this device answers.", false);
      progress.hidden = true;
      await untilAnswered;
      if (mine !== attempt || isClosing()) return;
      showOpening(file.name, CHECKING);
    }
    const checking = keeping().checkFile({ ...file, read });
    isReading = checking;
    const checked = await checking;
    if (mine !== attempt) return;
    if ("problem" in checked) return showProblem(checked.problem, file.size, file.name);
    dialog.open = false; // Leaving can have a question. This doesn't cancel: that is only said when the person closes it.
    if (checked.keptId !== undefined && checked.keptId === keeping().collageId) return announce("This collage is open already");
    await leave(() => void (async () => {
      element<HTMLElementTagNameMap["ui-dialog"]>("leave-dialog").open = false; // "Leave anyway" was pressed.
      if (checked.keptId !== undefined) return goTo(checked.keptId);
      if (mine !== attempt) return;
      showOpening(file.name, "Its photos are copied to this device.");
      const keepingFile = keeping().keepFile();
      isReading = keepingFile;
      const kept = await keepingFile;
      if (mine !== attempt) return "keptId" in kept ? keeping().removeKeptFile(kept.keptId) : undefined; // Canceled after the last photo was read.
      if ("problem" in kept) showProblem(kept.problem, file.size, file.name);
      else goTo(kept.keptId);
    })());
  }

  async function openGiven(): Promise<void> {
    try {
      const file = await window.takeCollageFile!();
      if (file) await open(file);
    } catch {
      await isReady;
      showProblem("unreadable", 0);
    }
  }

  const input = element<HTMLInputElement>("choose-collage-file");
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

  const openFile = async (file: File) => {
    if (!(await takesLook(file))) await open({ name: file.name, size: file.size, read: (start, end) => file.slice(start, end).arrayBuffer() });
  };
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
