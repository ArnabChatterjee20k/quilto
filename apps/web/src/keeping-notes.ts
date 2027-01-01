import type { CollageKeeping, OpenedWithPictures, StorageNews } from "./collage-keeping.ts";
import type { KeepingState, OpenedCollage, OpenedPicture } from "./keeping-worker.ts";
import { setText } from "./set-text.ts";
import { isShown } from "./shown.ts";

const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
const numbers = new Intl.NumberFormat("en");
/** Writing a change takes a moment. Only what takes longer is worth saying. */
const SAY_KEEPING_AFTER_MS = 1000;
const KEPT_MESSAGE_S = 6;
/** A file isn’t written again by itself. */
export const LATER_CHANGES = "Later changes stay on this device until you save the file again.";
/** That the last collage is back, when all is well. */
const BACK_MESSAGE_S = 8;
const QUITTING_HELPS = " Quit your browser completely and open it again. That usually helps.";

/** Says whether the collage is kept on this device, and what came back when it was opened. */
export interface KeepingNotes {
  /** `inFile` is what the last collage file has. */
  showState(state: KeepingState, inFile: CollageKeeping["inFile"]): void;
  /** Returns what to announce. */
  showOpened(opened: OpenedCollage & { readonly pictures: readonly OpenedPicture[]; readonly isNewCopy?: boolean; readonly isStillOpening?: boolean; readonly lostBackground?: string | undefined }): string;
  /** The storage answered, so the message that it hasn't yet goes. */
  hideWaiting(): void;
  /** What is made now goes into the second storage. Returns what to announce. */
  showSecond(about: NonNullable<OpenedWithPictures["inSecond"]>): string;
  /** Returns what to announce. */
  showStorage(news: StorageNews): string;
  /** The last collage could be opened after all, but the person has begun with something else. Returns what to announce. */
  offerLast(open: () => void): string;
  /** A collage can't be shown. Nothing works when none of the kept ones (`otherCount`) was found. Returns what to announce. */
  showFailed(otherCount: number, problem: string): string;
  /** Photos of the last collage that stay stored but can't be shown now. Returns what to announce. */
  showUnreadable(names: readonly string[], more?: string): string;
  /** Photos that were only in this window are kept at last. It goes by itself, unless it also offers the last collage. Returns what to announce. */
  showKept(): string;
  /** Returns what to announce. */
  showNotCopied(name: string, hasNoRoom: boolean): string;
  /** A message about photos goes with them, and comes back with them. */
  follow(hasPhotos: boolean): void;
  hideOpened(): void;
  /** Another background was chosen, so nothing more has to be said about the one that is missing. */
  noteBackground(): void;
  /** The person changed the collage, so a message that only says that it is back has done its work. */
  noteChange(): void;
  /** The program closes when everything is written and removed. Returns what to announce. */
  showClosing(hasPhotos: boolean): string;
  /** After the originals of anime photos were added of which only small copies were kept. `areDrawn` tells that they get their style again without a press. Returns what to announce. */
  showSourcesBack(count: number, incomplete: readonly string[], areDrawn: boolean): string;
  /** After files were added again. `absent` are names of photos of which nothing is here yet, `incomplete` of those that are still small copies, `hidden` of those that can't be shown at all. Returns what to announce. */
  showCompleted(count: number, absent: readonly string[], incomplete: readonly string[], hidden: readonly string[]): string;
}

export function createKeepingNotes(keepFocus: (change: () => void) => void): KeepingNotes {
  const note = element("kept-note");
  let timer: ReturnType<typeof setTimeout> | undefined;
  let problem = "";
  /** What the message says about a missing background, and whether that is all of its news. */
  let aboutBackground: { readonly text: string; readonly isAll: boolean } | undefined;
  /** A message that is only hidden while there are no photos. */
  let putAside = "";
  let hadPhotos = false;
  let shownNames: readonly string[] = [];
  let isAboutOpening = false;
  let openLast: (() => void) | undefined;
  let isOnlyBack = false;
  let leaving: ReturnType<typeof setInterval> | undefined;
  const openButton = element("open-last");

  function say(text: string, names: readonly string[] = []): void {
    clearInterval(leaving);
    isOnlyBack = false;
    putAside = "";
    shownNames = names;
    openLast = undefined;
    openButton.hidden = true;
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

  /** The message goes by itself after it was in sight for so long, but not while someone is at it. */
  function goAfter(seconds: number): void {
    let secondsLeft = seconds;
    leaving = setInterval(() => {
      if (document.hidden || (!note.hidden && !isShown(note)) || note.matches(":hover, :focus-within") || --secondsLeft > 0) return;
      goNow();
    }, 1000);
  }

  function goNow(): void {
    clearInterval(leaving);
    isOnlyBack = false;
    putAside = "";
    keepFocus(() => (note.hidden = true));
  }

  function showShort(text: string, isProblem = false): void {
    setText(element("keeping"), text);
    element("keeping").toggleAttribute("data-problem", isProblem);
  }

  element("dismiss-kept-note").addEventListener("click", () => keepFocus(() => {
    note.hidden = true;
    openLast = undefined;
  }));
  openButton.addEventListener("click", () => openLast?.());

  function showOpened({ choices, missing, notAdded = [], pictures, isRepaired, hasNewer, otherCount, hasFailed, isReload, isNewCopy, isStillOpening, lostBackground }: Parameters<KeepingNotes["showOpened"]>[0], cause: string): string {
    if (isStillOpening) return problem; // `showState` shows it.
    const partly = pictures.filter(({ id, file, isUnreadable, isAbsent }) => !file && !isUnreadable && !isAbsent && !id.startsWith("image-")).map(({ name }) => name);
    const image = pictures.find(({ id, file }) => !file && id.startsWith("image-"));
    const sentences = choices && !isReload ? [`Your last collage is back. It stays on this device.${otherCount > 0 ? " “New” leads to the others." : ""}`] : [];
    if (choices && isNewCopy) sentences.push("This is the copy. The first one stays in “Your collages”.");
    const allIsWell = sentences.length;
    if (hasFailed) sentences.push(otherCount > 0 ? `${cause} It is still kept on this device.` : "The storage on this device doesn’t answer. So your last collage can’t be shown, and a new one won’t be here next time. Close Quilto and open it again to try once more.");
    if (missing.length > 0) sentences.push(`${photos(missing.length)} couldn’t be brought back.`);
    if (notAdded.length > 0) sentences.push(`${photos(notAdded.length)} that you added here ${notAdded.length === 1 ? "wasn’t" : "weren’t"} kept, because the collage was changed in another tab. Add ${notAdded.length === 1 ? "it" : "them"} again.`);
    const absent = pictures.filter(({ isAbsent }) => isAbsent).map(({ name }) => name);
    if (absent.length > 0) sentences.push(`${photos(absent.length)} ${absent.length === 1 ? "is" : "are"} not here, because ${absent.length === 1 ? "it" : "they"} hadn’t arrived when the collage was saved. Add the same ${absent.length === 1 ? "file" : "files"} again, and ${absent.length === 1 ? "it takes its place" : "they take their places"}.`);
    if (partly.length > 0) sentences.push(partly.length === 1 ? "Of 1 photo only a small copy is here. Add the photo again to have it whole." : `Of ${photos(partly.length)} only small copies are here. Add the photos again to have them whole.`);
    if (image) sentences.push("The background image was not kept in full. Choose it again before you export.");
    const lost = `The background image “${lostBackground}” couldn’t be brought back. Choose it again.`;
    if (lostBackground !== undefined) sentences.push(lost);
    if (isRepaired) sentences.push("Some settings couldn’t be read and are back to normal.");
    if (hasNewer) sentences.push("There is also a collage from a newer Quilto. Reload the page to update.");
    if (sentences.length === 0) return "";
    isAboutOpening = !hasFailed || otherCount > 0; // Otherwise it is also about the next collage.
    say(sentences.join(" "), [...missing.filter((name) => name !== ""), ...notAdded, ...absent, ...partly]);
    if (lostBackground !== undefined) aboutBackground = { text: lost, isAll: sentences.length === allIsWell + 1 };
    if (sentences.length === allIsWell) {
      isOnlyBack = true;
      goAfter(BACK_MESSAGE_S);
    }
    return sentences.join(" ");
  }

  return {
    showState(state, inFile) {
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
      setText(where, [text, small].filter((part) => part !== "").join(" ") || `Quilto keeps the collage, only on this device.${window.saveFile ? "" : " A private or incognito window forgets it when you close it."}${inFile === "nothing" ? "" : ` ${LATER_CHANGES}`}`);
      showShort(text || small ? "Not all kept" : inFile === "earlier" ? "Kept on this device, not in your file" : "Kept on this device", Boolean(text || small));
      if (state.kind === "not kept") showShort(state.waiting ? "Not kept yet" : "Not kept", true);
      if (text === problem) return;
      problem = text;
      if (text) {
        isAboutOpening = false;
        // It is about photos that are gone by now, or that come with the next frame.
        if (state.kind === "kept" && !hadPhotos) putAside = text;
        else say(text);
      } else if (!isAboutOpening) note.hidden = true;
    },
    showOpened: (opened) => showOpened(opened, "Your collage couldn’t be opened."),
    hideWaiting() {
      problem = putAside = ""; // The storage says anew what is kept.
      keepFocus(() => (note.hidden = true));
    },
    showSecond({ wasUsed, quittingHelps }) {
      const text = `The storage on this device still doesn’t answer.${wasUsed ? " Your earlier collages can’t be opened right now, but nothing of them was overwritten." : ""} What you make now goes into a second one until it does.${quittingHelps ? QUITTING_HELPS : ""}`;
      isAboutOpening = false;
      say(text);
      return text;
    },
    showStorage(news) {
      const sentences = ["The storage on this device answers again."];
      if (news === "answers again") sentences.push("Load the page again to open your earlier collages.");
      else {
        const { count, leftOutCount, failedCount } = news;
        if (count > 0) sentences.push(`${count === 1 ? "The collage you made meanwhile is" : `${numbers.format(count)} collages you made meanwhile are`} in “Your collages” now.`);
        if (leftOutCount > 0) sentences.push(`There isn’t enough room to put ${leftOutCount === 1 ? "a collage" : `${numbers.format(leftOutCount)} collages`} from that time there. ${leftOutCount === 1 ? "It stays" : "They stay"} kept. Free some space, then load the page again.`);
        if (failedCount > 0) sentences.push(`${failedCount === 1 ? "A collage" : `${numbers.format(failedCount)} collages`} from that time couldn’t be put there. ${failedCount === 1 ? "It stays" : "They stay"} kept, and the next visit tries again.`);
      }
      isAboutOpening = false;
      say(sentences.join(" "));
      return sentences.join(" ");
    },
    offerLast(open) {
      const text = "Your last collage can be opened now.";
      say(text);
      openLast = open;
      openButton.hidden = false;
      return text;
    },
    showKept() {
      const text = element("kept-note-text");
      if (openLast && !note.hidden) return (text.textContent = "Your photos are kept. Your last collage can be opened now.");
      const words = "Your photos are kept now.";
      say(words);
      goAfter(KEPT_MESSAGE_S);
      return words;
    },
    showSourcesBack(count, incomplete, areDrawn) {
      isAboutOpening = true;
      const text = `${photos(count)} ${count === 1 ? "is" : "are"} back in ${count === 1 ? "its place" : "their places"}.${areDrawn ? "" : " Choose the anime style again in Filters and effects, then export."}${incomplete.length > 0 ? ` Of ${photos(incomplete.length)} there is still only a small copy.` : ""}`;
      say(text, incomplete);
      return text;
    },
    showCompleted(count, absent, incomplete, hidden) {
      isAboutOpening = true;
      const text = `${photos(count)} ${count === 1 ? "is" : "are"} complete again.${absent.length > 0 ? ` ${photos(absent.length)} ${absent.length === 1 ? "is" : "are"} still not here.` : ""}${incomplete.length > 0 ? ` Of ${photos(incomplete.length)} there is still only a small copy.` : ""}${hidden.length > 0 ? ` ${hiddenText(hidden.length, "still ")}` : ""}`;
      say(text, [...absent, ...incomplete, ...hidden]);
      return text;
    },
    showFailed: (otherCount, problem) => showOpened({ collageId: "", pictures: [], missing: [], isReload: false, isRepaired: false, hasNewer: false, otherCount, hasFailed: true }, problem),
    showUnreadable(names, more) {
      const text = [names.length > 0 && hiddenText(names.length), more].filter(Boolean).join(" ");
      isAboutOpening = true;
      say(note.hidden ? text : `${element("kept-note-text").textContent} ${text}`, note.hidden ? names : [...shownNames, ...names]);
      return text;
    },
    showNotCopied(name, hasNoRoom) {
      const text = hasNoRoom ? `There isn’t enough room on this device for a copy of “${name}”. Nothing was copied.` : `“${name}” couldn’t be copied.`;
      isAboutOpening = true;
      say(text);
      return text;
    },
    follow(hasPhotos) {
      if (hasPhotos === hadPhotos) return;
      hadPhotos = hasPhotos;
      if (openLast) return;
      if (hasPhotos && putAside) say(putAside);
      else if (!hasPhotos && !note.hidden && !isAboutOpening) {
        const text = element("kept-note-text").textContent!;
        note.hidden = true;
        putAside = text;
      }
    },
    showClosing(hasPhotos) {
      const text = `${hasPhotos ? "Saving the last changes." : "Removing the photos from this device."} Then Quilto closes.`;
      say(text);
      return text;
    },
    hideOpened() {
      if (isAboutOpening && !openLast) note.hidden = true;
      isAboutOpening = false;
    },
    noteBackground() {
      const about = aboutBackground;
      aboutBackground = undefined;
      const text = element("kept-note-text");
      if (!about || !text.textContent!.includes(about.text)) return; // It says something else by now.
      if (about.isAll) goNow();
      else text.textContent = text.textContent!.replace(about.text, () => "").replace("  ", " ").trim();
    },
    noteChange() {
      if (isOnlyBack) goNow();
    },
  };
}

function problemOf(state: Extract<KeepingState, { kind: "kept" | "not kept" }>): string {
  if (state.kind === "not kept" && state.waiting) {
    const { wasUsed, isLong, quittingHelps } = state.waiting;
    if (isLong) return `The storage on this device still doesn’t answer.${wasUsed ? " Your last collage can’t be opened right now, but nothing of it was overwritten." : ""} What you make now is only in this window, so save the picture before you close it.${quittingHelps ? QUITTING_HELPS : ""}`;
    return wasUsed
      ? "The storage on this device doesn’t answer, so your last collage can’t be shown yet. Quilto goes on waiting, and overwrites nothing. Photos you add are kept once it answers. Until then they are only in this window."
      : "The storage on this device doesn’t answer yet. Photos you add are kept once it does. Until then they are only in this window, so save the picture before you close it.";
  }
  if (state.kind === "not kept" && state.neverOpened) {
    const last = state.neverOpened.wasUsed ? ", so your last collage can’t be shown. Nothing of it was overwritten" : "";
    return `The storage on this device doesn’t answer${last}. What you make now is only in this window, so save the picture before you close it. Then open Quilto again to try once more.`;
  }
  if (state.kind === "not kept") return "This window doesn’t keep your collage. Save the picture before you close it.";
  if (state.partlyKept === 0) return "";
  if (state.hasNoRoom) return `There isn’t enough room on this device to keep ${photos(state.partlyKept)}. Next time, only small copies of them will be here. Export the collage before you close Quilto.${state.hasRoomLater ? " Photos you removed still take up room. Load the page again to free it, then add the same files again." : ""}`;
  const { stillComing } = state;
  const unreadable = state.partlyKept - stillComing;
  return [
    ...(unreadable > 0 ? [`${photos(unreadable)} couldn’t be kept in full, because the files can’t be read now. They may have been moved or changed. Next time, only small copies will be here.`] : []),
    ...(stillComing > 0 ? [`${photos(stillComing)} ${stillComing === 1 ? "hasn’t" : "haven’t"} arrived yet, for example from a cloud. Quilto goes on waiting. If you leave now, only small copies will be here.`] : []),
  ].join(" ");
}

/** What is gone after leaving the collage in this state, or nothing. */
export function lossIn(state: KeepingState): string {
  if (state.kind === "not kept" && state.waiting) return "The storage on this device doesn’t answer, so it would be gone. Export it first if you want to have it.";
  if (state.kind === "not kept") return "It can’t be kept on this device, so it would be gone. Export it first if you want to have it.";
  if (state.kind !== "kept" || state.partlyKept === 0) return "";
  return `Of ${photos(state.partlyKept)}, only a small copy could be kept. When you open this collage again, you would have to add the same files again.`;
}

/** Whether the next visit has everything. */
export const isAllKept = (state: KeepingState) => state.kind === "kept" && state.partlyKept === 0 && state.smallPhotoCount === 0 && !state.hasSmallImage;

/** The message about opening says this too, but it can be dismissed. */
function smallCopiesIn({ smallPhotoCount: count, hasSmallImage }: Extract<KeepingState, { kind: "kept" }>): string {
  const aboutPhotos = `Only a small copy of ${photos(count)} is kept. Add the same files again to complete ${count === 1 ? "it" : "them"}.`;
  return [count > 0 && aboutPhotos, hasSmallImage && "The background image is not kept in full. Choose it again before you export."].filter(Boolean).join(" ");
}

const hiddenText = (count: number, still = "") => `${photos(count)} ${still}can’t be shown now. ${count === 1 ? "It stays" : "They stay"} kept, and the next visit tries again.`;

function photos(count: number): string {
  return count === 1 ? "1 photo" : `${numbers.format(count)} photos`;
}
