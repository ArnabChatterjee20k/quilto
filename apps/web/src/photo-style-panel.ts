import "@ui-sdk/web/color-picker";
import "@ui-sdk/web/segmented-control";
import "@ui-sdk/web/slider";
import { isSame } from "@quilto/engine";
import type { PhotoFrame, PhotoShadow, Placements } from "@quilto/engine";
import { colorOf, hexOf } from "./background-choices.ts";
import { canvasSizes } from "./collage-choices.ts";
import type { CollageChoices } from "./collage-choices.ts";
import type { Editing } from "./editing.ts";
import { hidesShadows, shadowChoiceOf, widestUsefulFrame, withFrame, withShadow } from "./photo-style-choices.ts";
import type { FrameChoice, ShadowChoice } from "./photo-style-choices.ts";
import { showWithin, slider } from "./settings.ts";
import type { JoinDrags, SliderChanges } from "./settings.ts";

export interface PhotoStylePanel {
  /** Puts the shadow and the frame in the controls. */
  show(choices: CollageChoices, placements: Placements): void;
}

/** The shadow and the frame of all photos, in the Photo style section. */
export function createPhotoStylePanel(editing: Editing, joinDrags: JoinDrags, changesInDrags: SliderChanges): PhotoStylePanel {
  const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
  const [shadow, frame] = ["shadow", "frame"].map((id) => element<HTMLElementTagNameMap["ui-segmented-control"]>(id)) as [SegmentedControl, SegmentedControl];
  const width = slider("frame-width");
  const picker = element<HTMLElementTagNameMap["ui-color-picker"]>("frame-color");
  const note = element("shadow-note");
  /** The last frame of each kind, so that going back to one brings its width and color along. */
  const earlier = new Map<FrameChoice, PhotoFrame>();
  /** The shadow that came with a frame. It goes with that frame too, unless the person chose one meanwhile. */
  let broughtShadow: PhotoShadow | undefined;
  const current = () => editing.choices.photoStyle;

  joinDrags(shadow, "Shadow");
  shadow.addEventListener("valuechange", (event) => {
    broughtShadow = undefined;
    editing.change("Shadow", { photoStyle: withShadow(current(), event.detail.value as ShadowChoice) });
  });
  joinDrags(frame, "Frame");
  frame.addEventListener("valuechange", (event) => {
    const choice = event.detail.value as FrameChoice;
    const chosen = broughtShadow && isSame(current().shadow, broughtShadow) ? withShadow(current(), "none") : current();
    const photoStyle = withFrame(chosen, choice, editing.choices.background, earlier.get(choice));
    broughtShadow = chosen.shadow ? undefined : photoStyle.shadow;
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
    if (shown?.kind === "border" && hexOf(shown.color) !== hex) editing.change("Frame color", { photoStyle: { ...current(), frame: { ...shown, color: colorOf(hex) } } });
  });
  // The library has names of its own for these colors.
  for (const item of picker.querySelectorAll("ui-color-picker-swatch-item")) item.querySelector("button")!.setAttribute("aria-labelledby", item.id);

  return {
    show({ photoStyle, background, size }, placements) {
      const { frame: shown } = photoStyle;
      if (shown) earlier.set(shown.kind, shown);
      const [shadowChoice, frameChoice] = [shadowChoiceOf(photoStyle), shown?.kind ?? "none"];
      if (shadow.value !== shadowChoice) shadow.value = shadowChoice;
      if (frame.value !== frameChoice) frame.value = frameChoice;
      note.hidden = shadowChoice === "none" || shown !== undefined || !hidesShadows(background);
      width.hidden = !shown;
      if (shown) showWithin(width, shown.width, widestUsefulFrame(shown.kind, placements, canvasSizes[size]!.width));
      picker.hidden = shown?.kind !== "border";
      if (shown?.kind === "border" && picker.value.slice(0, 7).toLowerCase() !== hexOf(shown.color)) picker.value = hexOf(shown.color);
    },
  };
}

type SegmentedControl = HTMLElementTagNameMap["ui-segmented-control"];
