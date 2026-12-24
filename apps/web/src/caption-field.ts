import { captionLimits, usableCaption } from "@quilto/engine";
import { withCaption } from "./collage-choices.ts";
import type { Editing } from "./editing.ts";
import { isTyping } from "./text-panel.ts";

/** What the field needs to know about the collage. */
export interface CaptionedPhotos {
  /** Undefined while a text is picked too. */
  readonly pickedId: string | undefined;
  readonly isTextPicked: boolean;
  /** In the order of the collage. */
  readonly ids: readonly string[];
  /** Whether another photo lies on the caption, and there is no place where all of it can be seen. */
  isCovered(photoId: string): boolean;
  pick(photoId: string): void;
}

export interface CaptionField {
  /** Puts the caption of the picked photo in the field. */
  show(): void;
}

/** The field for the one line that a photo can have. All that is typed until the field is left is one undo step. */
export function createCaptionField(editing: Editing, photos: CaptionedPhotos, stopTyping: () => void): CaptionField {
  const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
  const [part, hint, covered] = [element("caption-part"), element("caption-hint"), element("caption-covered")];
  const field = element<HTMLInputElement>("caption-words");
  const nextButton = element<HTMLButtonElement>("next-caption");
  field.maxLength = captionLimits.length;
  let shownId: string | undefined;

  const captionOf = (photoId: string) => editing.choices.captions[photoId] ?? "";
  const nextId = () => photos.ids[photos.ids.indexOf(shownId!) + 1];

  field.addEventListener("input", () => {
    if (shownId === undefined) return;
    const { choices, history: { gesture } } = editing;
    const captions = withCaption(choices.captions, shownId, field.value);
    if (captions === choices.captions) return;
    let label = gesture?.label;
    if (!label || !isTyping(label)) {
      label = captionOf(shownId) ? "Edit caption" : "Add caption";
      editing.startDrag(label);
    }
    editing.change(label, { captions });
  });
  field.addEventListener("blur", () => {
    stopTyping();
    show(); // Without the spaces at the ends.
  });
  field.addEventListener("keydown", (event) => {
    if (!["Enter", "Escape"].includes(event.key) || event.isComposing) return;
    event.preventDefault();
    document.querySelector<HTMLElement>("#collage")!.focus({ preventScroll: true });
  });
  nextButton.addEventListener("click", () => {
    const next = nextId();
    if (next === undefined) return;
    stopTyping();
    photos.pick(next);
    show();
    field.focus({ preventScroll: true });
    field.select();
  });

  function show(): void {
    const { pickedId } = photos;
    if (pickedId !== shownId) {
      if (document.activeElement === field) stopTyping();
      shownId = pickedId;
    }
    part.hidden = pickedId === undefined;
    hint.hidden = pickedId !== undefined || photos.isTextPicked;
    covered.hidden = pickedId === undefined || !photos.isCovered(pickedId);
    if (pickedId === undefined) return;
    const caption = captionOf(pickedId);
    // While someone types, a space at the end stays.
    if (document.activeElement === field ? usableCaption(field.value) !== caption : field.value !== caption) field.value = caption;
    nextButton.disabled = nextId() === undefined;
  }

  return { show };
}
