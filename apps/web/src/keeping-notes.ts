import type { KeepingState, OpenedCollage, OpenedPicture } from "./keeping-worker.ts";

const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
const numbers = new Intl.NumberFormat("en");
/** Writing a change takes a moment. Only what takes longer is worth saying. */
const SAY_KEEPING_AFTER_MS = 1000;

/** Says whether the collage is kept on this device, and what came back when it was opened. */
export interface KeepingNotes {
  showState(state: KeepingState): void;
  /** Returns what to announce. */
  showOpened(opened: OpenedCollage & { readonly pictures: readonly OpenedPicture[] }): string;
  hideOpened(): void;
}

export function createKeepingNotes(removeOthers: () => void, keepFocus: (change: () => void) => void): KeepingNotes {
  const note = element("kept-note");
  const removeButton = element("remove-others");
  let timer: ReturnType<typeof setTimeout> | undefined;
  let problem = "";
  let isAboutOpening = false;

  function say(text: string, names: readonly string[] = []): void {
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

  element("dismiss-kept-note").addEventListener("click", () => keepFocus(() => {
    note.hidden = true;
  }));
  removeButton.addEventListener("click", () => {
    removeOthers();
    keepFocus(() => {
      note.hidden = true;
    });
  });

  return {
    showState(state) {
      clearTimeout(timer);
      const where = element("keeping-where");
      if (state.kind === "keeping") {
        if (state.hasNewPictures) showShort("Keeping a copy…");
        else timer = setTimeout(showShort, SAY_KEEPING_AFTER_MS, "Keeping a copy…");
        return;
      }
      if (state.kind === "empty") return showShort("");
      const text = problemOf(state);
      where.textContent = text || "This browser keeps the collage, only on this device. Start over removes it.";
      showShort(text ? "Not all kept" : "Kept on this device", text !== "");
      if (state.kind === "not kept") showShort("Not kept", true);
      if (text === problem) return;
      problem = text;
      if (text) {
        isAboutOpening = false;
        removeButton.hidden = true;
        say(text);
      } else if (!isAboutOpening) note.hidden = true;
    },
    showOpened({ choices, missing, pictures, isRepaired, hasNewer, otherCount, isReload }) {
      const partly = pictures.filter(({ file }) => !file).map(({ name }) => name);
      const sentences = choices && !isReload ? ["Your last collage is back. Only this browser has it, until you start over."] : [];
      if (missing.length > 0) sentences.push(`${photos(missing.length)} couldn’t be brought back.`);
      if (partly.length > 0) sentences.push(`Of ${photos(partly.length)} there is only a small copy, because Quilto was closed too soon. To export, remove or add ${partly.length === 1 ? "it" : "them"} again.`);
      if (isRepaired) sentences.push("Some settings couldn’t be read and are back to normal.");
      if (hasNewer) sentences.push("There is also a collage from a newer Quilto. Reload the page to update.");
      if (otherCount > 0) sentences.push(`${otherCount === 1 ? "Another collage is" : `${numbers.format(otherCount)} other collages are`} kept here too. A new tab opens ${otherCount === 1 ? "it" : "the latest"}.`);
      removeButton.hidden = otherCount === 0;
      removeButton.textContent = otherCount === 1 ? "Delete the other" : "Delete the others";
      if (sentences.length === 0) return "";
      isAboutOpening = true;
      say(sentences.join(" "), [...missing.filter((name) => name !== ""), ...partly]);
      return sentences.join(" ");
    },
    hideOpened() {
      if (isAboutOpening) note.hidden = true;
      isAboutOpening = false;
    },
  };
}

function problemOf(state: Extract<KeepingState, { kind: "kept" | "not kept" }>): string {
  if (state.kind === "not kept") return "This browser can’t keep the collage, so it won’t be here next time. Export it before you close this page.";
  if (state.partlyKept === 0) return "";
  return state.hasNoRoom
    ? `There isn’t enough room to keep ${photos(state.partlyKept)}. Next time, only small copies of them will be here. Export the collage before you close this page.`
    : `${photos(state.partlyKept)} couldn’t be kept in full, because the files were moved or changed. Next time, only small copies will be here.`;
}

function photos(count: number): string {
  return count === 1 ? "1 photo" : `${numbers.format(count)} photos`;
}
