import { textFonts } from "@quilto/engine";
import type { TextFont } from "@quilto/engine";
import { captionsGoUnder } from "./collage-choices.ts";
import type { CaptionLook } from "./collage-choices.ts";
import type { Editing } from "./editing.ts";
import { fontButton } from "./text-panel.ts";

/** What the panel needs to know about the captions as they are drawn. */
export interface DrawnCaptions {
  font(): TextFont;
  /** Not under circles and hexagons, or in a photomosaic. */
  canGoUnder(): boolean;
}

export interface CaptionLookPanel {
  show(): void;
}

/** The choices for all captions at once. */
export function createCaptionLookPanel(editing: Editing, drawn: DrawnCaptions): CaptionLookPanel {
  const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
  const panel = element("caption-look");
  const [place, font] = ["caption-place", "caption-font"].map((id) => element<HTMLElementTagNameMap["ui-segmented-control"]>(id)) as [HTMLElementTagNameMap["ui-segmented-control"], HTMLElementTagNameMap["ui-segmented-control"]];
  // One in handwriting comes right after the usual one.
  font.append(...["montserrat" as const, "caveat" as const, ...textFonts.filter((name) => name !== "montserrat" && name !== "caveat")].map(fontButton));

  const change = (label: string, look: CaptionLook) => editing.change(label, { captionLook: { ...editing.choices.captionLook, ...look } });
  place.addEventListener("valuechange", ({ detail }) => change("Move captions", { place: detail.value as NonNullable<CaptionLook["place"]> }));
  font.addEventListener("valuechange", ({ detail }) => change("Caption font", { font: detail.value as TextFont }));

  return {
    show() {
      const { choices } = editing;
      panel.hidden = Object.keys(choices.captions).length === 0;
      if (panel.hidden) return;
      place.hidden = !drawn.canGoUnder();
      place.value = captionsGoUnder(choices) ? "under" : "photo";
      font.value = drawn.font();
    },
  };
}
