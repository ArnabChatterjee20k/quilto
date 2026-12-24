import type { KeepingState, OpenedCollage, OpenedPicture, OtherCollage } from "./keeping-worker.ts";

const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
const numbers = new Intl.NumberFormat("en");
/** Writing a change takes a moment. Only what takes longer is worth saying. */
const SAY_KEEPING_AFTER_MS = 1000;

/** Says whether the collage is kept on this device, and what came back when it was opened. */
export interface KeepingNotes {
  showState(state: KeepingState): void;
  /** Returns what to announce. */
  showOpened(opened: OpenedCollage & { readonly pictures: readonly OpenedPicture[] }): string;
  /** A collage can't be shown and is one of `others` now. Returns what to announce. */
  showFailed(others: readonly OtherCollage[], problem: string): string;
  /** Photos of the last collage that stay stored but can't be shown now. Returns what to announce. */
  showUnreadable(names: readonly string[]): string;
  /** A message about photos goes with them, and comes back with them. */
  follow(hasPhotos: boolean): void;
  hideOpened(): void;
  /** The program closes when everything is written and removed. Returns what to announce. */
  showClosing(hasPhotos: boolean): string;
  /** After files were added again. `incomplete` are names of photos that are still small copies. Returns what to announce. */
  showCompleted(count: number, incomplete: readonly string[]): string;
  /** On the start screen, because the next visit would open one of them. */
  showOthers(others: readonly OtherCollage[], leftCount: number): void;
}

export function createKeepingNotes(removeOthers: (others: readonly OtherCollage[]) => void, keepFocus: (change: () => void) => void): KeepingNotes {
  const note = element("kept-note");
  const removeButton = element("remove-others");
  let timer: ReturnType<typeof setTimeout> | undefined;
  let problem = "";
  /** A message that is only hidden while there are no photos. */
  let putAside = "";
  let hadPhotos = false;
  let shownNames: readonly string[] = [];
  let isAboutOpening = false;
  const dismissButton = element("dismiss-kept-note");
  /** What the message is about, and what the start screen is about. Only these are deleted. */
  const offered: Record<"note" | "start", readonly OtherCollage[]> = { note: [], start: [] };
  /** Where the person was asked whether to really delete them. */
  let askedIn: "note" | "start" | undefined;

  function say(text: string, names: readonly string[] = []): void {
    if (askedIn === "note") askedIn = undefined;
    dismissButton.textContent = "Dismiss";
    putAside = "";
    shownNames = names;
    element("kept-note-text").textContent = text;
    element("kept-note-names").hidden = names.length === 0;
    element("kept-note-names").querySelector("ul")!.replaceChildren(
      ...names.map((name) => {
        const item = document.createElement("li");
        item.textContent = name;
        return item;
      }),
    );
    note.hidden = false;
  }

  function showShort(text: string, isProblem = false): void {
    element("keeping").textContent = text;
    element("keeping").toggleAttribute("data-problem", isProblem);
  }

  function showStart(): void {
    const others = offered.start;
    element("kept-others").hidden = others.length === 0;
    element("kept-others-text").textContent = askedIn === "start" ? questionAbout(others) : `${others.length === 1 ? "Another collage is" : `${numbers.format(others.length)} other collages are`} still kept on this device.`;
    element("open-kept-other").hidden = askedIn === "start";
    element("open-kept-other").textContent = others.length === 1 ? "Open it" : "Open the latest";
    element("keep-others").hidden = askedIn !== "start";
    element("remove-kept-others").textContent = askedIn === "start" ? answerFor(others) : others.length === 1 ? "Delete it" : "Delete them";
  }

  /** Asks first, then deletes. The second click of a double click is no answer. */
  function pressDelete(where: "note" | "start", { detail }: MouseEvent): void {
    if (askedIn !== where) {
      const others = offered[where];
      if (where === "note") {
        say(questionAbout(others));
        removeButton.textContent = answerFor(others);
        dismissButton.textContent = "Keep";
      }
      askedIn = where;
      showStart();
      return;
    }
    if (detail > 1) return;
    askedIn = undefined;
    removeOthers(offered[where]);
    keepFocus(() => {
      if (where === "note") note.hidden = true;
      showStart();
    });
  }

  dismissButton.addEventListener("click", () => keepFocus(() => {
    if (askedIn === "note") askedIn = undefined;
    note.hidden = true;
  }));
  removeButton.addEventListener("click", (event) => pressDelete("note", event));
  element("remove-kept-others").addEventListener("click", (event) => pressDelete("start", event));
  element("keep-others").addEventListener("click", () => keepFocus(() => {
    askedIn = undefined;
    showStart();
  }));

  function showOpened({ choices, missing, pictures, isRepaired, hasNewer, others, hasFailed, isReload }: Parameters<KeepingNotes["showOpened"]>[0], problem: string): string {
    const partly = pictures.filter(({ id, file, isUnreadable }) => !file && !isUnreadable && !id.startsWith("image-")).map(({ name }) => name);
    const image = pictures.find(({ id, file }) => !file && id.startsWith("image-"));
    const sentences = choices && !isReload ? ["Your last collage is back. It stays on this device until you start over."] : [];
    if (hasFailed) sentences.push(others.length > 0 ? problem : "The storage on this device doesn’t answer. So your last collage can’t be shown, and a new one won’t be here next time. Close Quilto and open it again to try once more.");
    if (missing.length > 0) sentences.push(`${photos(missing.length)} couldn’t be brought back.`);
    if (partly.length > 0) sentences.push(`Only a small copy of ${photos(partly.length)} was kept: Quilto was closed too soon or ran out of room. Add the same files again to complete ${partly.length === 1 ? "it" : "them"}.`);
    if (image) sentences.push("The background image was not kept in full. Choose it again before you export.");
    if (isRepaired) sentences.push("Some settings couldn’t be read and are back to normal.");
    if (hasNewer) sentences.push("There is also a collage from a newer Quilto. Reload the page to update.");
    if (others.length > 0) sentences.push(hasFailed
      ? `${others.length === 1 ? "It is" : `${numbers.format(others.length)} collages are`} still kept on this device.`
      : `${others.length === 1 ? "Another collage is" : `${numbers.format(others.length)} other collages are`} kept here too. A new tab opens ${others.length === 1 ? "it" : "the latest"}.`);
    offered.note = others;
    removeButton.hidden = others.length === 0;
    if (sentences.length === 0) return "";
    isAboutOpening = !hasFailed || others.length > 0; // Otherwise it is also about the next collage.
    removeButton.textContent = hasFailed ? "Delete" : others.length === 1 ? "Delete the other" : "Delete the others";
    say(sentences.join(" "), [...missing.filter((name) => name !== ""), ...partly]);
    return sentences.join(" ");
  }

  return {
    showState(state) {
      clearTimeout(timer);
      const where = element("keeping-where");
      if (state.kind === "keeping") {
        if (state.hasNewPictures) showShort("Keeping a copy…");
        else timer = setTimeout(showShort, SAY_KEEPING_AFTER_MS, "Keeping a copy…");
        return;
      }
      if (state.kind === "empty") {
        problem = putAside = ""; // Bringing the photos back finds out anew.
        return showShort("");
      }
      const text = problemOf(state);
      const small = state.kind === "kept" ? smallCopiesIn(state) : "";
      where.textContent = [text, small].filter((part) => part !== "").join(" ") || "Quilto keeps the collage, only on this device. Start over removes it, at the latest at your next visit.";
      showShort(text || small ? "Not all kept" : "Kept on this device", Boolean(text || small));
      if (state.kind === "not kept") showShort("Not kept", true);
      if (text === problem) return;
      problem = text;
      if (text) {
        isAboutOpening = false;
        removeButton.hidden = true;
        say(text);
      } else if (!isAboutOpening) note.hidden = true;
    },
    showOpened: (opened) => showOpened(opened, "Your last collage couldn’t be opened."),
    showCompleted(count, incomplete) {
      isAboutOpening = true;
      removeButton.hidden = true;
      const text = `${photos(count)} ${count === 1 ? "is" : "are"} complete again.${incomplete.length > 0 ? ` Of ${photos(incomplete.length)} there is still only a small copy.` : ""}`;
      say(text, incomplete);
      return text;
    },
    showOthers(others, leftCount) {
      if (askedIn === "start" && !isSame(offered.start, others)) askedIn = undefined; // The question was about others.
      offered.start = others;
      showStart();
      if (leftCount === 0) return;
      isAboutOpening = true;
      removeButton.hidden = true;
      say(`${leftCount === 1 ? "A collage was" : `${numbers.format(leftCount)} collages were`} opened or changed meanwhile, so nothing of ${leftCount === 1 ? "it" : "them"} was deleted.`);
    },
    showFailed: (others, problem) => showOpened({ collageId: "", pictures: [], missing: [], isReload: false, isRepaired: false, hasNewer: false, others, hasFailed: true }, problem),
    showUnreadable(names) {
      const text = `${photos(names.length)} can’t be shown now. ${names.length === 1 ? "It stays" : "They stay"} kept, and the next visit tries again.`;
      if (note.hidden) removeButton.hidden = true;
      isAboutOpening = true;
      say(note.hidden ? text : `${element("kept-note-text").textContent} ${text}`, note.hidden ? names : [...shownNames, ...names]);
      return text;
    },
    follow(hasPhotos) {
      if (hasPhotos === hadPhotos) return;
      hadPhotos = hasPhotos;
      if (hasPhotos && putAside) say(putAside);
      else if (!hasPhotos && !note.hidden && !isAboutOpening && askedIn !== "note") {
        const text = element("kept-note-text").textContent!;
        note.hidden = true;
        putAside = text;
      }
    },
    showClosing(hasPhotos) {
      removeButton.hidden = true;
      const text = `${hasPhotos ? "Saving the last changes." : "Removing the photos from this device."} Then Quilto closes.`;
      say(text);
      return text;
    },
    hideOpened() {
      if (isAboutOpening) note.hidden = true;
      isAboutOpening = false;
    },
  };
}

function problemOf(state: Extract<KeepingState, { kind: "kept" | "not kept" }>): string {
  if (state.kind === "not kept") return "Quilto can’t keep the collage here, so it won’t be here next time. Export it before you close Quilto.";
  if (state.partlyKept === 0) return "";
  return state.hasNoRoom
    ? `There isn’t enough room on this device to keep ${photos(state.partlyKept)}. Next time, only small copies of them will be here. Export the collage before you close Quilto.`
    : `${photos(state.partlyKept)} couldn’t be kept in full, because the files were moved or changed. Next time, only small copies will be here.`;
}

/** The message about opening says this too, but it can be dismissed. */
function smallCopiesIn({ smallPhotoCount: count, hasSmallImage }: Extract<KeepingState, { kind: "kept" }>): string {
  const aboutPhotos = `Only a small copy of ${photos(count)} is kept. Add the same files again to complete ${count === 1 ? "it" : "them"}.`;
  return [count > 0 && aboutPhotos, hasSmallImage && "The background image is not kept in full. Choose it again before you export."].filter(Boolean).join(" ");
}

function photos(count: number): string {
  return count === 1 ? "1 photo" : `${numbers.format(count)} photos`;
}

function questionAbout(others: readonly OtherCollage[]): string {
  return `Delete ${others.length === 1 ? "the other collage" : `${numbers.format(others.length)} other collages`} with ${photos(photoCountOf(others))} from this device? This can’t be undone.`;
}

function answerFor(others: readonly OtherCollage[]): string {
  return `Delete ${photos(photoCountOf(others))}`;
}

function photoCountOf(others: readonly OtherCollage[]): number {
  return others.reduce((sum, { photoCount }) => sum + photoCount, 0);
}

function isSame(some: readonly OtherCollage[], others: readonly OtherCollage[]): boolean {
  return JSON.stringify(some) === JSON.stringify(others);
}
