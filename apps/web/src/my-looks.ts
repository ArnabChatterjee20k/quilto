import type { Editing } from "./editing.ts";
import { saveFile } from "./save-file.ts";
import { isFromNewer, isStoredLooks, keepLooks, lookFile, lookFrom, lookToSave, MOST_LOOKS, namedOf, renamed, savedLooks, usableName } from "./saved-looks.ts";
import type { SavedLook } from "./saved-looks.ts";
import { ignoreSecondTap } from "./second-tap.ts";

const MESSAGE_MS = 12_000;
const KEEPS = "Keeps the look, not your photos or words.";
const lists = new Intl.ListFormat("en");
const numbers = new Intl.NumberFormat("en");

export interface MyLooks {
  readonly looks: readonly SavedLook[];
  /** For the end of the row, and for the time when nothing is saved. */
  readonly save: HTMLButtonElement;
  readonly hint: HTMLElement;
  readonly open: HTMLButtonElement;
  /** Whether a name is being given to the collage as it looks now. Its picture is drawn like those of the presets. */
  readonly isSaving: boolean;
  /** The picture beside the name. */
  readonly picture: HTMLCanvasElement;
  /** Shows Edit for the look with this id, if it is one of these. */
  showChosen(id: string | null): void;
  /** On the start page, the look waits for the first photos. */
  openFile(file: File): Promise<void>;
  /** The look that waits for photos, if it is still there. It waits no longer. */
  takeWaiting(): string | undefined;
}

/** The person's own looks: saving, naming, sharing and deleting them, beside the presets. `onChange` runs when there are others, `showMine` brings them into sight, `pictureOf` gives the preview of one. */
export function createMyLooks(editing: Editing, announce: (text: string) => void, onChange: () => void, showMine: (id: string) => void, pictureOf: (id: string) => HTMLCanvasElement | undefined): MyLooks {
  const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
  const [strip, edit, form, note, buttons, message, undo] = [element("preset-strip"), element("edit-look"), element<HTMLFormElement>("own-look-form"), element("own-look-note"), element("own-look-actions"), element("own-look-message"), element("undo-look")];
  const input = element<HTMLInputElement>("own-look-name");
  const submit = form.querySelector<HTMLButtonElement>("[type=submit]")!;
  const picture = form.querySelector("canvas")!;
  const chooser = element<HTMLInputElement>("choose-look");
  const [save, open] = ["save-look", "open-look"].map((id) => Object.assign(document.createElement("button"), { type: "button", id })) as [HTMLButtonElement, HTMLButtonElement];
  const [plus, saveText] = [document.createElement("span"), document.createElement("span")];
  plus.ariaHidden = "true";
  plus.textContent = "+";
  saveText.textContent = "Save this look";
  save.append(plus, saveText);
  open.textContent = "Open a look…";
  const hint = document.createElement("p");
  hint.id = "own-look-hint";
  hint.textContent = "Keep a look you like and use it with other photos.";

  let looks = savedLooks();
  let chosen: SavedLook | undefined;
  /** What the open form is about. */
  let task: { readonly kind: "saving" } | { readonly kind: "editing"; readonly look: SavedLook } | undefined;
  let deleted: { readonly look: SavedLook; readonly at: number } | undefined;
  let messageTimer: number | undefined;
  let waitingId: string | undefined;
  const startNote = element("before-start");

  /** Looks from another tab stay, as this always starts with what is stored. */
  function change(changed: (looks: readonly SavedLook[]) => readonly SavedLook[]): boolean {
    const next = changed(savedLooks());
    if (!keepLooks(next)) return false;
    looks = next;
    onChange();
    return true;
  }

  function say(text: string, canUndo = false): void {
    if (editing.choices.photoIds.length === 0) { // The presets are not in sight.
      startNote.textContent = text;
      return announce(text);
    }
    message.firstElementChild!.textContent = text;
    undo.hidden = !canUndo;
    if (!canUndo) deleted = undefined;
    message.hidden = false;
    clearTimeout(messageTimer);
    messageTimer = window.setTimeout(() => {
      if (message.contains(document.activeElement)) save.focus();
      message.hidden = true;
      deleted = undefined;
    }, MESSAGE_MS);
    announce(text);
  }

  const newName = () => {
    const taken = new Set(looks.map(({ name }) => name));
    for (let i = 1; ; i++) if (!taken.has(`My look ${i}`)) return `My look ${i}`;
  };

  const noRoom = `There is room for ${numbers.format(MOST_LOOKS)} looks. Delete one, then save this.`;

  function openForm(next: NonNullable<typeof task>): void {
    task = next;
    const isNew = next.kind === "saving";
    message.hidden = true;
    form.hidden = false;
    strip.inert = true;
    document.querySelector("#presets")!.toggleAttribute("data-naming", true);
    [buttons.hidden, note.hidden] = [isNew, !isNew];
    note.removeAttribute("role");
    note.textContent = KEEPS;
    submit.textContent = isNew ? "Save" : "Done";
    input.value = isNew ? newName() : next.look.name;
    [picture.width, picture.height] = [0, 0];
    const drawn = isNew ? undefined : pictureOf(next.look.id);
    if (drawn && drawn.width > 0 && drawn.height > 0) {
      [picture.width, picture.height] = [drawn.width, drawn.height];
      picture.getContext("2d")!.drawImage(drawn, 0, 0);
    }
    input.focus({ preventScroll: true });
    input.select();
    if (isNew) onChange(); // Its picture is still to be drawn.
  }

  function closeForm(goTo: HTMLElement = task?.kind === "editing" && !edit.hidden ? edit : save): void {
    if (!task) return;
    const hadFocus = form.contains(document.activeElement);
    task = undefined;
    form.hidden = true;
    strip.inert = false;
    document.querySelector("#presets")!.toggleAttribute("data-naming", false);
    ignoreSecondTap(); // Something else comes under the pointer.
    if (hadFocus) goTo.focus({ preventScroll: true });
  }

  function sayInForm(text: string): void {
    [note.hidden, buttons.hidden] = [false, true];
    note.role = "alert";
    note.textContent = text;
  }

  function finish(): void {
    if (!task) return;
    const name = usableName(input.value);
    if (task.kind === "saving") {
      if (savedLooks().length >= MOST_LOOKS) return sayInForm(noRoom);
      const look = lookToSave(editing.choices, name || newName());
      if (!change((all) => [look, ...all])) return sayInForm("This browser doesn’t let Quilto keep looks now.");
      closeForm();
      // As in Freeform, a collage can look otherwise than the look that was made from it.
      const { isFreeform, presetId } = editing.choices;
      if (!isFreeform && presetId !== look.id) editing.correct((choices) => ({ ...choices, presetId: look.id }));
      showMine(look.id);
      announce(`Saved the look “${look.name}”`);
    } else {
      const { look } = task;
      if (name && name !== look.name && !change((all) => all.map((each) => (each.id === look.id ? renamed(each, name) : each)))) return sayInForm("This browser doesn’t let Quilto keep looks now.");
      closeForm();
    }
  }

  async function share(look: SavedLook): Promise<void> {
    const file = lookFile(look);
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file] }).catch((error: unknown) => {
        if ((error as DOMException).name !== "AbortError") return download(file);
      });
    } else await download(file);
  }
  async function download(file: File): Promise<void> {
    try {
      const folder = await saveFile(file, file.name, new AbortController().signal);
      if (folder) say(`Saved “${file.name}” in ${folder}`);
    } catch {
      say("The look couldn’t be saved as a file. Try again.");
    }
  }

  function remove(look: SavedLook): void {
    const at = looks.findIndex(({ id }) => id === look.id);
    if (!change((all) => all.filter(({ id }) => id !== look.id))) return sayInForm("This browser doesn’t let Quilto change looks now.");
    closeForm(save);
    save.scrollIntoView({ inline: "nearest", block: "nearest" });
    say(`Deleted “${look.name}”`, true);
    deleted = { look, at };
  }

  save.addEventListener("click", () => (savedLooks().length < MOST_LOOKS ? openForm({ kind: "saving" }) : say(noRoom)));
  edit.addEventListener("click", () => chosen && openForm({ kind: "editing", look: chosen }));
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    finish();
  });
  element("cancel-look").addEventListener("click", () => closeForm());
  form.addEventListener("keydown", (event) => {
    event.stopPropagation(); // Its letters are no commands.
    if (event.key === "Escape") closeForm();
  });
  element("share-look").addEventListener("click", () => task?.kind === "editing" && void share(task.look));
  element("delete-look").addEventListener("click", () => task?.kind === "editing" && remove(task.look));
  undo.addEventListener("click", () => {
    if (!deleted) return;
    const { look, at } = deleted;
    if (!change((all) => [...all.slice(0, at), look, ...all.slice(at)])) return;
    message.hidden = true;
    deleted = undefined;
    showMine(look.id);
    save.focus({ preventScroll: true });
    announce(`“${look.name}” is back`);
  });
  open.addEventListener("click", () => chooser.click());
  chooser.addEventListener("change", () => {
    const [file] = chooser.files ?? [];
    chooser.value = "";
    if (file) void openFile(file);
  });
  addEventListener("storage", (event) => {
    if (!isStoredLooks(event)) return;
    looks = savedLooks();
    onChange();
  });

  async function openFile(file: File): Promise<void> {
    const look = await lookFrom(file);
    if (!look || Object.keys(look.choices).length === 0) return say(`“${file.name}” is no look that Quilto can open.`);
    if (savedLooks().length >= MOST_LOOKS) return say(`There is room for ${numbers.format(MOST_LOOKS)} looks. Delete one, then open this again.`);
    if (!change((all) => [look, ...all])) return say("This browser doesn’t let Quilto keep looks now.");
    const { name, lost } = look;
    if (editing.choices.photoIds.length === 0) {
      waitingId = look.id;
      say(`“${name}” is in your presets now${lost.length > 0 ? `, without its ${lists.format(namedOf(lost))}` : ""}. Choose photos to use it.`);
      return document.querySelector<HTMLElement>("#empty [data-choose=photos]")!.focus();
    }
    showMine(look.id);
    say(lost.length > 0 ? `Added “${name}” to your looks. This Quilto can’t use its ${lists.format(namedOf(lost))}, so your collage keeps its own.`
      : isFromNewer(look) ? `Added “${name}” to your looks. It comes from a newer Quilto and can look a little different here.` : `Added “${name}” to your looks. Choose it to use it.`);
  }

  return {
    get looks() {
      return looks;
    },
    get isSaving() {
      return task?.kind === "saving";
    },
    save, hint, open, picture, openFile,
    takeWaiting() {
      const id = looks.find(({ id }) => id === waitingId)?.id;
      waitingId = undefined;
      startNote.textContent = "";
      return id;
    },
    showChosen(id) {
      chosen = looks.find((look) => look.id === id);
      if (edit.contains(document.activeElement) && !chosen) save.focus({ preventScroll: true });
      edit.hidden = !chosen;
      if (task?.kind === "editing" && !looks.some(({ id }) => id === (task as { look: SavedLook }).look.id)) closeForm(save); // Deleted in another tab.
    },
  };
}
