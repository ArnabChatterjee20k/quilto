import "@ui-sdk/web/segmented-control";
import { adjustmentAmounts, adjustPixels, isSame, noAdjustments, photoLooks } from "@quilto/engine";
import type { PhotoAdjustments, Thumbnail } from "@quilto/engine";
import type { CollageChoices } from "./collage-choices.ts";
import type { Editing } from "./editing.ts";
import { showWithin, slider, summarize } from "./settings.ts";
import type { JoinDrags, SliderChanges } from "./settings.ts";

export interface PhotoColorsPanel {
  /** `sample` is a small copy of the photo that the looks are shown on. */
  show(choices: CollageChoices, sample: Thumbnail | undefined): void;
}

const original = { id: "original", name: "Original", adjustments: noAdjustments };
const sliders = { brightness: "Brightness", contrast: "Contrast", saturation: "Saturation", warmth: "Warmth", fade: "Fade" } as const satisfies Record<keyof PhotoAdjustments, string>;

/** The colors of all photos: ready looks, and sliders to go on from there. */
export function createPhotoColorsPanel(
  editing: Editing, joinDrags: JoinDrags, changesInDrags: SliderChanges,
  /** Runs when the section opens. */
  onOpen: () => void,
): PhotoColorsPanel {
  const section = document.querySelector<HTMLDetailsElement>("#photo-colors-section")!;
  const looks = section.querySelector<HTMLElementTagNameMap["ui-segmented-control"]>("#photo-looks")!;
  const noWarmth = section.querySelector<HTMLElement>("#no-warmth")!;
  const tiles = [original, ...photoLooks].map((look) => {
    const item = document.createElement("ui-segmented-control-item");
    item.value = look.id;
    const picture = document.createElement("canvas");
    item.append(picture, look.name);
    return { look, item, picture };
  });
  looks.append(...tiles.map(({ item }) => item));
  let sample: Thumbnail | undefined;
  let drawnSample: Thumbnail | undefined;

  joinDrags(looks, "Photo colors");
  looks.addEventListener("valuechange", (event) => {
    const { look } = tiles.find(({ item }) => item.value === event.detail.value)!;
    editing.change("Photo colors", { adjustments: look.adjustments });
  });
  const controls = (Object.keys(sliders) as (keyof PhotoAdjustments)[]).map((name) => {
    const control = slider(name);
    changesInDrags(control, sliders[name], (value) => ({ adjustments: { ...editing.choices.adjustments, [name]: value } }));
    return { name, control };
  });
  section.addEventListener("toggle", () => {
    if (section.open) onOpen();
    drawLooks();
  });

  function drawLooks(): void {
    if (!section.open || !sample || sample === drawnSample) return;
    drawnSample = sample;
    const { width, height, pixels } = sample;
    for (const { look, picture } of tiles) {
      const colors = new Uint8ClampedArray(pixels);
      const amounts = adjustmentAmounts(look.adjustments);
      if (amounts) adjustPixels(colors, width, 0, 0, amounts);
      picture.width = width;
      picture.height = height;
      // Not on the graphics card, which can lose it.
      picture.getContext("2d", { willReadFrequently: true })!.putImageData(new ImageData(colors, width, height), 0, 0);
    }
  }

  return {
    show({ adjustments }, nextSample) {
      sample = nextSample;
      drawLooks();
      const current = tiles.find(({ look }) => isSame(look.adjustments, adjustments))?.look;
      if (looks.value !== (current?.id ?? null)) looks.value = current?.id ?? null;
      const isGrey = adjustments.saturation === -100;
      noWarmth.hidden = !isGrey;
      for (const { name, control } of controls) {
        control.disabled = false; // A disabled slider ignores a new value.
        showWithin(control, adjustments[name], 100);
        control.style.setProperty("--place", `${50 + adjustments[name] / 2}%`);
        control.disabled = name === "warmth" && isGrey;
      }
      summarize("photo-colors", current?.name ?? "Your own");
    },
  };
}
