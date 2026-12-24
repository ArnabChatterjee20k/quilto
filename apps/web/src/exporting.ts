import "@ui-sdk/web/dialog";
import "@ui-sdk/web/progress";
import "@ui-sdk/web/segmented-control";
import { isStandIn } from "./missing-originals.ts";
import { removeOldPictures } from "./picture-file.ts";
import { pictureDpi, pictureScales, pictureSize } from "./picture.ts";
import type { Picture, PictureFormat } from "./picture.ts";
import type { PictureProblem } from "./picture-worker.ts";
import { savePicture } from "./save-picture.ts";
import type { PictureSaving } from "./save-picture.ts";

/** What the export dialog needs to know about the collage. */
export interface ExportedCollage {
  /** The picture as it is now, or nothing while photos are still being added. */
  picture(): Picture | undefined;
  /** A name in `canvasSizes`. */
  readonly sizeName: string;
}

export interface Exporting {
  /** Whether there is something to export. */
  allow(isPossible: boolean): void;
  readonly isSaving: boolean;
}

type Outcome = "saved" | PictureProblem | { readonly kind: "only small copies"; readonly names: readonly string[] };

const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;

/** The export dialog, and the messages while a picture is being saved and after it. The collage can be edited meanwhile. */
export function createExporting(collage: ExportedCollage, announce: (text: string) => void, onSaving: () => void): Exporting {
  const button = element<HTMLButtonElement>("export");
  const dialog = document.querySelector("ui-dialog")!;
  const content = dialog.querySelector("ui-dialog-content")!;
  const format = element<HTMLElementTagNameMap["ui-segmented-control"]>("export-format");
  const scale = element<HTMLElementTagNameMap["ui-segmented-control"]>("export-scale");
  const saving = element("saving");
  const progress = saving.querySelector("ui-progress")!;
  const cancelButton = element<HTMLButtonElement>("cancel-saving");
  const result = element("saving-result");
  const names = element<HTMLDetailsElement>("unreadable-names");
  let isPossible = false;
  let current: PictureSaving | undefined;

  const showButton = () => (button.disabled = !isPossible || current !== undefined);
  const setCurrent = (saving: PictureSaving | undefined) => {
    current = saving;
    onSaving();
  };
  const showCredit = () => (element("jpeg-credit").hidden = format.value !== "jpeg");

  dialog.addEventListener("openchange", ({ detail }) => {
    const picture = detail.value ? collage.picture() : undefined;
    if (!picture) return;
    content.removeAttribute("final-focus");
    Object.values(pictureScales).forEach((scaleFor, i) => {
      const { width, height } = pictureSize(picture.collage, scaleFor(picture.collage.canvas));
      scale.querySelectorAll(".note")[i]!.textContent = `${width} × ${height}`;
    });
    showCredit();
  });
  format.addEventListener("valuechange", () => queueMicrotask(showCredit));
  element("save-picture").addEventListener("click", save);
  cancelButton.addEventListener("click", () => {
    current?.cancel();
    stop();
    announce("Export canceled");
  });
  element("dismiss-saving-result").addEventListener("click", () => {
    result.hidden = true;
    button.focus();
  });
  void removeOldPictures();

  async function save(): Promise<void> {
    const picture = collage.picture();
    if (!picture) {
      announce("Photos are still being added");
      return;
    }
    const incomplete = [...picture.photos, ...(picture.backgroundPhoto ? [picture.backgroundPhoto] : [])].filter(({ file }) => isStandIn(file));
    if (incomplete.length > 0) {
      dialog.open = false;
      showResult({ kind: "only small copies", names: [...new Set(incomplete.map(({ file }) => file.name))] });
      return;
    }
    const factor = pictureScales[scale.value as keyof typeof pictureScales](picture.collage.canvas);
    const thisSaving = savePicture(picture, { format: format.value as PictureFormat, scale: factor }, pictureDpi(collage.sizeName, factor), (part) => {
      progress.value = part;
      element("saving-percent").textContent = `${Math.floor(part * 100)}%`;
    });
    setCurrent(thisSaving);
    progress.value = 0;
    element("saving-percent").textContent = "0%";
    result.hidden = true;
    saving.hidden = false;
    content.setAttribute("final-focus", "#cancel-saving"); // The Export button is about to be off.
    dialog.open = false;
    showButton();
    announce("Saving your collage");
    const outcome = await thisSaving.result; // Never settles when it is canceled.
    stop();
    showResult(outcome);
  }

  function stop(): void {
    const hadFocus = saving.contains(document.activeElement);
    setCurrent(undefined);
    saving.hidden = true;
    showButton();
    if (hadFocus) button.focus();
  }

  function showResult(outcome: Outcome): void {
    const text = outcome === "saved" ? "Your collage is now in Downloads" : `Nothing was saved. ${explanationOf(outcome)}`;
    element("saving-result-text").textContent = text;
    const unreadable = typeof outcome === "object" && "names" in outcome ? outcome.names : [];
    names.hidden = unreadable.length < 2;
    names.open = false;
    names.querySelector("ul")!.replaceChildren(...unreadable.map((name) => {
      const item = document.createElement("li");
      item.textContent = name;
      return item;
    }));
    result.hidden = false;
    announce(text);
  }

  return {
    allow(nowPossible) {
      isPossible = nowPossible;
      showButton();
    },
    get isSaving() {
      return current !== undefined;
    },
  };
}

function explanationOf(problem: Exclude<Outcome, "saved">): string {
  switch (problem.kind) {
    case "unreadable photos": {
      const { names } = problem;
      return names.length === 1
        ? `The file ${names[0]} was moved, deleted or changed. Put it back or remove the photo, then export again.`
        : `The files of ${names.length} photos were moved, deleted or changed. Put them back or remove the photos, then export again.`;
    }
    case "only small copies": return `Only a small copy of ${problem.names.length === 1 ? problem.names[0] : `${problem.names.length} photos`} was kept. Add the same ${problem.names.length === 1 ? "file" : "files"} again, then export.`;
    case "no room": return "There isn’t enough free space on this device. Free some space or pick a smaller size.";
    case "unknown": return "Something went wrong. Try again, or pick a smaller size.";
  }
}
