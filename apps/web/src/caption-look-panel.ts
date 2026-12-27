import type { TextFont } from "@quilto/engine";
import { captionsGoUnder } from "./collage-choices.ts";
import type { CaptionLook, CaptionSize } from "./collage-choices.ts";
import type { Editing } from "./editing.ts";
import { createFontChoice, showInFont } from "./font-choice.ts";
import { familiesFor } from "./text-fonts.ts";

/** What the panel needs to know about the captions as they are drawn. */
export interface DrawnCaptions {
  font(): TextFont;
  /** Not under circles and hexagons, or in a photomosaic. */
  canGoUnder(): boolean;
  pickedId(): string | undefined;
  hasNoRoomForSize(): boolean;
}

export interface CaptionLookPanel {
  show(): void;
}

/** The choices for all captions at once. */
export function createCaptionLookPanel(editing: Editing, drawn: DrawnCaptions): CaptionLookPanel {
  const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
  const [panel, sizeNote] = [element("caption-look"), element("caption-size-note")];
  const [place, size, font] = ["caption-place", "caption-size", "caption-font"].map((id) => element<HTMLElementTagNameMap["ui-segmented-control"]>(id)) as [HTMLElementTagNameMap["ui-segmented-control"], HTMLElementTagNameMap["ui-segmented-control"], HTMLElementTagNameMap["ui-segmented-control"]];
  const fontChoice = createFontChoice(font);

  /** On a small screen the captions on the collage are too small to read, so one is written here. */
  const sample = element("caption-sample");
  let sampleIsFor = "";
  function showSample(words: string, font: TextFont, ownLetters: true | undefined): void {
    const families = familiesFor({ font, words, ownLetters });
    if (sampleIsFor === `${families} ${words}`) return; // This runs in every frame.
    sampleIsFor = `${families} ${words}`;
    sample.textContent = words;
    showInFont(sample, font, families);
  }

  const change = (label: string, look: CaptionLook) => editing.change(label, { captionLook: { ...editing.choices.captionLook, ...look } });
  place.addEventListener("valuechange", ({ detail }) => change("Move captions", { place: detail.value as NonNullable<CaptionLook["place"]> }));
  size.addEventListener("valuechange", ({ detail }) => change("Caption size", { size: detail.value as CaptionSize }));
  font.addEventListener("valuechange", ({ detail }) => change("Caption font", { font: detail.value as TextFont }));

  return {
    show() {
      const { choices } = editing;
      panel.hidden = Object.keys(choices.captions).length === 0;
      if (panel.hidden) return;
      place.hidden = !drawn.canGoUnder();
      place.value = captionsGoUnder(choices) ? "under" : "photo";
      size.value = choices.captionLook?.size ?? ""; // None until something is changed in an older collage.
      sizeNote.hidden = !drawn.hasNoRoomForSize();
      fontChoice.show(drawn.font());
      const captionOf = (id: string | undefined) => (id === undefined ? undefined : choices.captions[id]?.words);
      showSample(captionOf(drawn.pickedId()) ?? captionOf(choices.photoIds.find(captionOf)) ?? "", drawn.font(), choices.captionLook?.ownLetters);
    },
  };
}
