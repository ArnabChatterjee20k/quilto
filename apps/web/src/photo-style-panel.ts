import "@ui-sdk/web/color-picker";
import "@ui-sdk/web/segmented-control";
import "@ui-sdk/web/slider";
import { magnetColors } from "@quilto/engine";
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
  const mixed = element("magnet-mixed");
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
    if (shown && hasColor(shown) && (!shown.color || hexOf(shown.color) !== hex)) editing.change("Frame color", { photoStyle: { ...current(), frame: { ...shown, color: colorOf(hex) } } });
  });
  mixed.addEventListener("click", () => {
    const { frame: shown } = current();
    if (shown?.kind === "magnet") editing.change("Frame color", { photoStyle: { ...current(), frame: { kind: "magnet", width: shown.width } } });
    frame.focus({ preventScroll: true }); // The button is gone then.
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
      const isPlain = plain !== undefined && (isCut || shown?.kind === "film" || shown?.kind === "tape" || shown?.kind === "magnet");
      lostNote.hidden = !isLost && !isPlain;
      const help = [...(shown && "color" in shown && shown.kind !== "tape" && shown.kind !== "magnet" ? ["another color"] : []), ...(hidesShadows(background) || isCut ? [] : ["a shadow"])].join(" or ");
      lostNote.textContent = isPlain && !isLost ? (isCut ? `This frame needs photos with four corners. In a shape it is plain, without ${plain}.` : `${shape} have this frame without ${plain}. Photos with straight sides have ${shown!.kind === "film" ? "them" : "it"}.`)
        : `This frame hardly shows on this background. ${help[0]?.toUpperCase()}${help.slice(1)} lifts it.`;
      width.hidden = !shown;
      if (shown) showWithin(width, shown.width, widestUsefulFrame(shown.kind, placements, canvasOf(size).width));
      picker.hidden = !shown || !hasColor(shown);
      mixed.hidden = shown?.kind !== "magnet" || !shown.color;
      if (!shown || !hasColor(shown)) return;
      const hex = hexOf(shown.color ?? magnetColors[0]!); // The red isn't among the swatches, so none of them is marked.
      if (picker.value.slice(0, 7).toLowerCase() !== hex) picker.value = hex;
    },
  };
}

/** Also a magnet, before one color is chosen for all. */
const hasColor = (frame: PhotoFrame): frame is Extract<PhotoFrame, { readonly color?: unknown }> => "color" in frame || frame.kind === "magnet";

/** What a frame doesn't have around photos without four corners. */
const leftOut = { film: "holes", tape: "tape", magnet: "a magnet", stamp: "teeth", torn: "a torn edge" };

type SegmentedControl = HTMLElementTagNameMap["ui-segmented-control"];
