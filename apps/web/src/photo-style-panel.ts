import "@ui-sdk/web/segmented-control";
import type { PhotoFrame } from "@quilto/engine";
import type { CollageChoices } from "./collage-choices.ts";
import type { Editing } from "./editing.ts";
import { hasColor, hidesShadows, isLostOn, withFrame } from "./photo-style-choices.ts";
import type { FrameChoice } from "./photo-style-choices.ts";
import { setText } from "./set-text.ts";
import type { JoinDrags } from "./settings.ts";

export interface PhotoStylePanel {
  /** Marks the frame. */
  show(choices: CollageChoices, shape?: "Circles" | "Hexagons", isCut?: boolean): void;
}

/** The kinds of frames around each photo, in the section Frames. Their width and color are in Adjust. */
export function createPhotoStylePanel(editing: Editing, joinDrags: JoinDrags): PhotoStylePanel {
  const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
  const frame = element<SegmentedControl>("frame");
  const lostNote = element("frame-note"), toBorder = element("to-border");
  /** The last frame of each kind, so that going back to one brings its width and color along. */
  const earlier = new Map<FrameChoice, PhotoFrame>();
  joinDrags(frame, "Photo frame");
  frame.addEventListener("valuechange", (event) => {
    const choice = event.detail.value as FrameChoice;
    editing.change("Photo frame", { photoStyle: withFrame(editing.choices.photoStyle, choice, editing.choices.background, earlier.get(choice)) });
  });

  return {
    show({ photoStyle, background }, shape, isCut = false) {
      const { frame: shown } = photoStyle;
      if (shown) earlier.set(shown.kind, shown);
      const frameChoice = shown?.kind ?? "none";
      if (frame.value !== frameChoice) frame.value = frameChoice;
      toBorder.hidden = !shown;
      if (shown) setText(toBorder.querySelector("span")!, hasColor(shown) ? "Width and color" : "Width");
      const isLost = isLostOn(background, photoStyle);
      const plain = shown && (shape !== undefined || isCut) ? leftOut[shown.kind as keyof typeof leftOut] : undefined;
      const isPlain = plain !== undefined && (isCut || shown?.kind === "film" || shown?.kind === "tape" || shown?.kind === "magnet");
      lostNote.hidden = !isLost && !isPlain;
      const help = [...(shown && "color" in shown && shown.kind !== "tape" && shown.kind !== "magnet" ? ["another color"] : []), ...(hidesShadows(background) || isCut ? [] : ["a shadow"])].join(" or ");
      setText(lostNote, isPlain && !isLost ? (isCut ? `This photo frame needs photos with four corners. In a shape it is plain, without ${plain}.` : `${shape} have this photo frame without ${plain}. Photos with straight sides have ${shown!.kind === "film" ? "them" : "it"}.`)
        : `This photo frame hardly shows on this background. ${help[0]?.toUpperCase()}${help.slice(1)} lifts it.`);
    },
  };
}

/** What a frame doesn't have around photos without four corners. */
const leftOut = { film: "holes", tape: "tape", magnet: "a magnet", stamp: "teeth", torn: "a torn edge" };

type SegmentedControl = HTMLElementTagNameMap["ui-segmented-control"];
