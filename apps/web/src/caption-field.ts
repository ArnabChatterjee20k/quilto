import { captionLimits, usableCaption } from "@quilto/engine";
import { writeOnButton } from "./button-words.ts";
import { withCaption, withCaptionSide } from "./collage-choices.ts";
import type { CaptionProblem } from "./caption-layer.ts";
import type { CaptionPhoto } from "./caption-photo.ts";
import type { CaptionSide } from "./captions.ts";
import type { Editing } from "./editing.ts";
import { setText } from "./set-text.ts";
import { isTyping } from "./text-panel.ts";

/** What the field needs to know about the collage. */
export interface CaptionedPhotos {
  /** Undefined while a text is picked too. */
  readonly pickedId: string | undefined;
  readonly isTextPicked: boolean;
  /** In the order of the collage. */
  readonly ids: readonly string[];
  /** No captions are shown in a photomosaic and in a shape. */
  readonly isMosaic: boolean;
  readonly isInShape: boolean;
  /** Whether the photo's caption is on a strip under it. */
  isUnder(photoId: string): boolean;
  /** Whether captions are on the photos and could go on strips under them. */
  canGoUnder(): boolean;
  problemOf(photoId: string): CaptionProblem | undefined;
  pick(photoId: string): void;
}

export interface CaptionField {
  /** Puts the caption of the picked photo in the field. */
  show(): void;
}

/** The field for the one line that a photo can have. All that is typed until the field is left is one undo step. */
export function createCaptionField(editing: Editing, photos: CaptionedPhotos, photo: CaptionPhoto, stopTyping: () => void, showTexts: () => void): CaptionField {
  const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
  const [part, hint, hidden] = [element("caption-part"), element("caption-hint"), element("caption-hidden")];
  const field = element<HTMLInputElement>("caption-words");
  const nextButton = element<HTMLButtonElement>("next-caption");
  const side = element<HTMLElementTagNameMap["ui-segmented-control"]>("caption-side");
  const underButton = element<HTMLButtonElement>("captions-under");
  const section = element<HTMLDetailsElement>("text-section");
  field.maxLength = captionLimits.length;
  let shownId: string | undefined;

  const captionOf = (photoId: string) => editing.choices.captions[photoId]?.words ?? "";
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
    if (event.repeat) return;
    if (event.key === "Enter") goOn();
    else finish();
  });
  nextButton.addEventListener("click", goOn);
  side.addEventListener("valuechange", ({ detail }) => {
    editing.change("Move caption", { captions: withCaptionSide(editing.choices.captions, shownId!, detail.value === "auto" ? undefined : (detail.value as CaptionSide)) });
  });
  underButton.addEventListener("click", () => {
    editing.change("Move captions", { captionLook: { ...editing.choices.captionLook, place: "under" } });
    field.focus({ preventScroll: true }); // The button is gone then.
  });
  document.querySelector("#photo-toolbar [data-photo=caption]")!.addEventListener("click", () => {
    showTexts();
    section.open = true;
    show();
    startTyping();
  });

  const finish = () => document.querySelector<HTMLElement>("#collage")!.focus({ preventScroll: true });

  /** To the next photo, or out of the field after the last one. */
  function goOn(): void {
    const next = nextId();
    if (next === undefined) return finish();
    stopTyping();
    photos.pick(next);
    show();
    startTyping();
  }

  function startTyping(): void {
    field.focus({ preventScroll: true });
    field.select();
    part.scrollIntoView({ block: "nearest" });
  }

  function show(): void {
    const { pickedId } = photos;
    if (pickedId !== shownId) {
      if (document.activeElement === field) stopTyping();
      shownId = pickedId;
    }
    part.hidden = pickedId === undefined;
    hint.hidden = pickedId !== undefined || photos.isTextPicked;
    const { isMosaic, isInShape } = photos;
    const problem = pickedId === undefined ? undefined : photos.problemOf(pickedId);
    hidden.hidden = pickedId === undefined || !(isMosaic || isInShape || problem);
    setText(hidden, isMosaic ? "A photomosaic shows no captions, because its photos are too small. The other layouts do."
      : isInShape ? "Photos that form a shape show no captions, because its edge would cut them. The other layouts do."
      : problem === "cut" ? "The last words don’t fit and are left out. Fewer words or a larger photo help."
      : problem === "face" ? "This caption covers a part of a face, because there is no other place for it on this photo."
      : problem === "small" ? "This caption is too small to read in the picture. A larger photo helps."
      : problem === "on next page" ? "This caption is on the next page, because this half of the photo has no good place for it."
      : "This caption is hidden, because there is no place on its photo where all of it can be seen.");
    underButton.hidden = hidden.hidden || isMosaic || isInShape || problem === "on next page" || !photos.canGoUnder();
    photo.show(document.activeElement === field && document.body.hasAttribute("data-keyboard") ? pickedId : undefined);
    if (pickedId === undefined) return;
    const caption = captionOf(pickedId);
    // While someone types, a space at the end stays.
    if (document.activeElement === field ? usableCaption(field.value) !== caption : field.value !== caption) field.value = caption;
    writeOnButton(nextButton, nextId() === undefined ? "Done" : "Next photo");
    side.hidden = caption === "" || isMosaic || isInShape || photos.isUnder(pickedId);
    side.value = editing.choices.captions[pickedId]?.side ?? "auto";
  }

  return { show };
}
