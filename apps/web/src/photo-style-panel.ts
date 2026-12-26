import "@ui-sdk/web/color-picker";
import "@ui-sdk/web/segmented-control";
import "@ui-sdk/web/slider";
import type { PhotoFrame, PhotoShadow, Placements } from "@quilto/engine";
import { colorOf, hexOf } from "./background-choices.ts";
import { canvasOf } from "./collage-choices.ts";
import type { CollageChoices } from "./collage-choices.ts";
import type { Editing } from "./editing.ts";
import { hidesShadows, isLostOn, shadowChoiceOf, widestUsefulFrame, withFrame, withShadow } from "./photo-style-choices.ts";
import type { FrameChoice, ShadowChoice } from "./photo-style-choices.ts";
import { showWithin, slider } from "./settings.ts";
import type { JoinDrags, SliderChanges } from "./settings.ts";

export interface PhotoStylePanel {
  /** Puts the shadow and the frame in the controls. */
  show(choices: CollageChoices, placements: Placements, shape?: "Circles" | "Hexagons", isCut?: boolean): void;
}

/** The shadow and the frame of all photos, in the Photo style section. */
export function createPhotoStylePanel(editing: Editing, joinDrags: JoinDrags, changesInDrags: SliderChanges): PhotoStylePanel {
  const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
  const [shadow, frame] = ["shadow", "frame"].map((id) => element<HTMLElementTagNameMap["ui-segmented-control"]>(id)) as [SegmentedControl, SegmentedControl];
  const width = slider("frame-width");
  const picker = element<HTMLElementTagNameMap["ui-color-picker"]>("frame-color");
  const note = element("shadow-note");
  const lostNote = element("frame-note");
  /** The last frame of each kind, so that going back to one brings its width and color along. */
  const earlier = new Map<FrameChoice, PhotoFrame>();
  /** Shadows that came with a frame and go with it. Undo and redo bring back the same objects, so a chosen one is never among them. */
  const broughtShadows = new WeakSet<PhotoShadow>();
  const current = () => editing.choices.photoStyle;

  joinDrags(shadow, "Shadow");
  shadow.addEventListener("valuechange", (event) => editing.change("Shadow", { photoStyle: withShadow(current(), event.detail.value as ShadowChoice) }));
  joinDrags(frame, "Frame");
  frame.addEventListener("valuechange", (event) => {
    const choice = event.detail.value as FrameChoice;
    const { shadow: shown } = current();
    const chosen = shown && broughtShadows.has(shown) ? withShadow(current(), "none") : current();
    let photoStyle = withFrame(chosen, choice, editing.choices.background, earlier.get(choice));
    if (photoStyle.shadow && !chosen.shadow) {
      photoStyle = { ...photoStyle, shadow: { ...photoStyle.shadow } };
      broughtShadows.add(photoStyle.shadow!);
    }
    editing.change("Frame", { photoStyle });
  });
  changesInDrags(width, "Frame width", (value) => {
    const { frame: shown } = current();
    return shown ? { photoStyle: { ...current(), frame: { ...shown, width: value } } } : {};
  });
  joinDrags(picker, "Frame color");
  picker.addEventListener("valuechange", (event) => {
    const { frame: shown } = current();
    const hex = event.detail.value.slice(0, 7).toLowerCase();
    if (shown && "color" in shown && hexOf(shown.color) !== hex) editing.change("Frame color", { photoStyle: { ...current(), frame: { ...shown, color: colorOf(hex) } } });
  });
  // The library has names of its own for these colors.
  for (const item of picker.querySelectorAll("ui-color-picker-swatch-item")) item.querySelector("button")!.setAttribute("aria-labelledby", item.id);

  return {
    show({ photoStyle, background, size }, placements, shape, isCut = false) {
      const { frame: shown } = photoStyle;
      if (shown) earlier.set(shown.kind, shown);
      const [shadowChoice, frameChoice] = [shadowChoiceOf(photoStyle), shown?.kind ?? "none"];
      if (shadow.value !== shadowChoice) shadow.value = shadowChoice;
      if (frame.value !== frameChoice) frame.value = frameChoice;
      shadow.hidden = isCut;
      note.hidden = !isCut && (shadowChoice === "none" || shown !== undefined || !hidesShadows(background));
      note.textContent = isCut ? "Photos that form a shape have no shadows, because its edge cuts them. The other layouts do." : "A shadow hardly shows on this dark background. A frame lifts the photos more.";
      const isLost = isLostOn(background, photoStyle);
      const plain = shown && (shape !== undefined || isCut) ? leftOut[shown.kind as keyof typeof leftOut] : undefined;
      const isPlain = plain !== undefined && (isCut || shown?.kind === "film" || shown?.kind === "tape");
      lostNote.hidden = !isLost && !isPlain;
      const help = [...(shown && "color" in shown && shown.kind !== "tape" ? ["another color"] : []), ...(hidesShadows(background) || isCut ? [] : ["a shadow"])].join(" or ");
      lostNote.textContent = isPlain && !isLost ? (isCut ? `This frame needs photos with four corners. In a shape it is plain, without ${plain}.` : `${shape} have this frame without ${plain}. Photos with straight sides have ${shown!.kind === "film" ? "them" : "it"}.`)
        : `This frame hardly shows on this background. ${help[0]?.toUpperCase()}${help.slice(1)} lifts it.`;
      width.hidden = !shown;
      if (shown) showWithin(width, shown.width, widestUsefulFrame(shown.kind, placements, canvasOf(size).width));
      picker.hidden = !shown || !("color" in shown);
      if (shown && "color" in shown && picker.value.slice(0, 7).toLowerCase() !== hexOf(shown.color)) picker.value = hexOf(shown.color);
    },
  };
}

/** What a frame doesn't have around photos without four corners. */
const leftOut = { film: "holes", tape: "tape", stamp: "teeth", torn: "a torn edge" };

type SegmentedControl = HTMLElementTagNameMap["ui-segmented-control"];
