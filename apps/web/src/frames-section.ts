import "@ui-sdk/web/segmented-control";
import { frameIn, photomosaicIn } from "./collage-choices.ts";
import type { CollageChoices } from "./collage-choices.ts";
import { onOpenOrClose } from "./section-opening.ts";
import { scrollInRow } from "./settings.ts";
import { isShown } from "./shown.ts";

/** What a frame is around. */
export type FramesOf = "photos" | "collage";

export interface FramesSection {
  /** Opens the section at this side. */
  open(side: FramesOf): void;
  readonly isCollageShown: boolean;
  /** Calls back whenever the frames around the collage come into sight. */
  onCollageShown(act: () => void): void;
  show(choices: CollageChoices): void;
}

/** The section Frames: those around each photo and the one around the whole collage. One of the two shows at a time. */
export function createFramesSection(): FramesSection {
  const section = document.querySelector<HTMLDetailsElement>("#frames-section")!;
  const choice = section.querySelector<HTMLElementTagNameMap["ui-segmented-control"]>("#frames-of")!;
  const parts = { photos: section.querySelector<HTMLElement>("#photo-style-section")!, collage: section.querySelector<HTMLElement>("#collage-frame-section")! };
  const [photosSaid, between, collageSaid, aroundIt] = section.querySelector("#frames-summary")!.children as unknown as [HTMLElement, HTMLElement, HTMLElement, HTMLElement];
  const acts: (() => void)[] = [];
  let side: FramesOf = "photos";
  let isOnlyAroundCollage = false;

  function showSide(now: FramesOf): void {
    side = now;
    if (choice.value !== side) choice.value = side;
    parts.photos.hidden = side !== "photos";
    parts.collage.hidden = side !== "collage";
    if (!section.open) return;
    if (side === "collage") for (const act of acts) act();
    else {
      // On a phone they are in one row.
      const chosen = parts.photos.querySelector<HTMLElement>("[data-checked]");
      if (chosen && isShown(chosen)) scrollInRow(chosen.closest<HTMLElement>(".tiles")!, chosen);
    }
  }

  choice.addEventListener("valuechange", ({ detail }) => detail.value !== side && showSide(detail.value as FramesOf));
  onOpenOrClose(section, () => section.open && showSide(isOnlyAroundCollage ? "collage" : side));
  return {
    open(wanted) {
      isOnlyAroundCollage &&= wanted === "collage"; // Until the next change: this was asked for.
      side = wanted;
      section.open = true;
      showSide(wanted);
    },
    get isCollageShown() {
      return section.open && side === "collage";
    },
    onCollageShown: (act) => void acts.push(act),
    show(choices) {
      const [photos, collage] = [photomosaicIn(choices) ? undefined : choices.photoStyle.frame, frameIn(choices)];
      isOnlyAroundCollage = !photos && !!collage;
      photosSaid.hidden = isOnlyAroundCollage;
      between.hidden = !photos || !collage;
      collageSaid.hidden = !collage;
      aroundIt.hidden = !isOnlyAroundCollage;
    },
  };
}
