import "@ui-sdk/web/segmented-control";
import { adjustmentAmounts, adjustPixels, isSame, noAdjustments, photoLooks } from "@quilto/engine";
import type { PhotoAdjustments, Thumbnail } from "@quilto/engine";
import { entriesWithout } from "./collage-choices.ts";
import type { CollageChoices } from "./collage-choices.ts";
import type { Editing } from "./editing.ts";
import { sayAdjusted, showFromTop, showWithin, slider, summarize } from "./settings.ts";
import type { JoinDrags, SliderChanges } from "./settings.ts";

export interface PhotoColorsPanel {
  /** Puts the colors in the controls: those of the picked photo if the person chose to change only that one. */
  show(pickedId: string | undefined): void;
  /** Also when nothing changed, because a refused change has to leave its control again. */
  putBack(): void;
}

const original = { id: "original", name: "Original", adjustments: noAdjustments };
const sliders = { brightness: "Brightness", contrast: "Contrast", saturation: "Saturation", warmth: "Warmth", fade: "Fade" } as const satisfies Record<keyof PhotoAdjustments, string>;

/**
 * The colors of all photos or of the picked one: ready looks, and sliders to go on from there. `sampleOf` gives a small
 * copy of a photo, which the looks are shown on. `openSettings` shows the settings where they aren't always in sight.
 */
export function createPhotoColorsPanel(
  editing: Editing, joinDrags: JoinDrags, changesInDrags: SliderChanges, sampleOf: (photoId: string) => Thumbnail | undefined, openSettings: () => void,
  /** Runs when the section opens. */
  onOpen: () => void,
): PhotoColorsPanel {
  const section = document.querySelector<HTMLDetailsElement>("#photo-colors-section")!;
  const colorsFor = section.querySelector<HTMLElementTagNameMap["ui-segmented-control"]>("#colors-for")!;
  const looks = section.querySelector<HTMLElementTagNameMap["ui-segmented-control"]>("#photo-looks")!;
  const sameButton = section.querySelector<HTMLButtonElement>("#same-colors")!;
  const note = section.querySelector<HTMLElement>("#own-colors-note")!;
  const noWarmth = section.querySelector<HTMLElement>("#no-warmth")!;
  const tiles = [original, ...photoLooks].map((look) => {
    const item = document.createElement("ui-segmented-control-item");
    item.value = look.id;
    const picture = document.createElement("canvas");
    item.append(picture, look.name);
    return { look, item, picture };
  });
  looks.append(...tiles.map(({ item }) => item));
  let picked: string | undefined;
  let isForOne = false;
  let drawnSample: Thumbnail | undefined;
  /** What the controls were last set for. Most frames change nothing of it, and each write to the page would cost them time. */
  let last: readonly unknown[] = [];

  const ownNow = () => (isForOne && picked !== undefined ? editing.choices.ownAdjustments[picked] : undefined);
  const shownNow = () => ownNow() ?? editing.choices.adjustments;

  function changedTo(adjustments: PhotoAdjustments): Partial<CollageChoices> {
    last = []; // The control shows the change already. Undo can take it back before the next frame.
    if (!isForOne || picked === undefined) return { adjustments };
    return { ownAdjustments: { ...editing.choices.ownAdjustments, [picked]: adjustments } };
  }

  colorsFor.addEventListener("valuechange", (event) => showFor(event.detail.value === "one"));
  document.querySelector("#photo-toolbar [data-photo=colors]")!.addEventListener("click", () => {
    showFor(true);
    section.open = true;
    openSettings();
    showFromTop(section); // It can be open already, but scrolled away.
  });
  sameButton.addEventListener("click", () => {
    editing.change("Same colors as the collage", { ownAdjustments: entriesWithout(editing.choices.ownAdjustments, new Set([picked!])) });
    show();
    colorsFor.querySelector<HTMLElement>("[data-checked]")?.focus(); // The button can't be used now.
  });
  joinDrags(looks, "Photo colors");
  looks.addEventListener("valuechange", (event) => editing.change("Photo colors", changedTo(tiles.find(({ item }) => item.value === event.detail.value)!.look.adjustments)));
  const controls = (Object.keys(sliders) as (keyof PhotoAdjustments)[]).map((name) => {
    const control = slider(name);
    changesInDrags(control, sliders[name], (value) => changedTo({ ...shownNow(), [name]: value }));
    return { name, control };
  });
  section.addEventListener("toggle", () => {
    if (section.open) onOpen();
    show();
  });

  function showFor(one: boolean): void {
    isForOne = one;
    show();
  }

  function show(): void {
    const { adjustments, ownAdjustments } = editing.choices;
    if (picked === undefined) isForOne = false;
    colorsFor.hidden = picked === undefined;
    if (colorsFor.value !== (isForOne ? "one" : "all")) colorsFor.value = isForOne ? "one" : "all";
    sameButton.hidden = !isForOne;
    sameButton.disabled = ownNow() === undefined;
    const ownCount = Object.keys(ownAdjustments).length;
    note.hidden = isForOne || ownCount === 0;
    note.textContent = ownCount === 1 ? "One photo has its own colors and keeps them." : `${ownCount} photos have their own colors and keep them.`;

    const shown = shownNow();
    const nameOf = (colors: PhotoAdjustments) => tiles.find(({ look }) => isSame(look.adjustments, colors))?.look;
    const current = nameOf(shown);
    if (looks.value !== (current?.id ?? null)) looks.value = current?.id ?? null;
    const isGrey = shown.saturation === -100;
    noWarmth.hidden = !isGrey;
    for (const { name, control } of controls) {
      control.disabled = false; // A disabled slider ignores a new value.
      showWithin(control, shown[name], 100);
      control.style.setProperty("--place", `${50 + shown[name] / 2}%`);
      control.disabled = name === "warmth" && isGrey;
    }
    // A look that is marked says it all.
    sayAdjusted(section.querySelector("#photo-adjustments")!, current ? [] : controls.filter(({ name }) => shown[name] !== 0).map(({ control }) => control));
    summarize("photo-colors", nameOf(adjustments)?.name ?? "Your own");
    const sample = sampleNow();
    if (sample) drawLooks(sample);
    last = [picked, adjustments, ownAdjustments, sample];
  }

  function sampleNow(): Thumbnail | undefined {
    if (section.open) return isForOne && picked !== undefined ? sampleOf(picked) : firstSample(editing.choices.photoIds);
  }

  function firstSample(photoIds: readonly string[]): Thumbnail | undefined {
    for (const id of photoIds) {
      const sample = sampleOf(id);
      if (sample) return sample;
    }
  }

  function drawLooks(sample: Thumbnail): void {
    if (sample === drawnSample) return;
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
    show(pickedId) {
      const { adjustments, ownAdjustments } = editing.choices;
      if ([pickedId, adjustments, ownAdjustments, sampleNow()].every((one, i) => one === last[i])) return;
      picked = pickedId;
      show();
    },
    putBack: show,
  };
}
