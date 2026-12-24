import "@ui-sdk/web/checkbox";
import { canvasOf, drawnLayout, sheetOf } from "./collage-choices.ts";
import type { ChosenSize } from "./collage-choices.ts";
import type { Editing } from "./editing.ts";
import type { Freeform, TileShape } from "./freeform.ts";
import { unitsFor } from "./own-size.ts";
import { layoutNames } from "./settings.ts";
import type { JoinDrags, Slider, SliderChanges } from "./settings.ts";
import { createTypedNumber } from "./typed-number.ts";
import type { NumberField } from "./typed-number.ts";
import type { Units } from "./written-number.ts";

const percent = { style: "unit", unit: "percent", useGrouping: false } as const;
/** How many times the collage's side a photo's can be. Only a drag makes it larger. */
const LARGEST = 1.2;

export interface FreeformSettings {
  /** Shows the picked photo's size and angle, or how to pick one. */
  show(pickedId: string | undefined): void;
}

/** What the Layout section has in Freeform instead of rows, columns and spaces. */
export function createFreeformSettings(editing: Editing, freeform: Freeform, changesInDrags: SliderChanges, joinDrags: JoinDrags): FreeformSettings {
  const section = document.querySelector<HTMLElement>("#freeform-settings")!;
  const hint = section.querySelector("p")!;
  const pickedSliders = section.querySelector<HTMLElement>("#tile-shape")!;
  const [width, height, angle] = ["tile-width", "tile-height", "tile-angle"].map((id) => section.querySelector<Slider>(`#${id}`)!) as [Slider, Slider, Slider];
  const shapeLock = section.querySelector<HTMLButtonElement>("#keep-shape")!;
  const snapping = section.querySelector("ui-checkbox")!;
  const again = section.querySelector<HTMLButtonElement>("#start-again")!;
  let shownPicked: string | undefined;
  let shownChoices: unknown;

  let whole = wholeOf(undefined);
  joinNumber(width, percent, () => unitsOf("width"), "Resize photo", (value) => ({ width: value / whole.width }));
  joinNumber(height, percent, () => unitsOf("height"), "Resize photo", (value) => ({ height: value / whole.height }));
  joinNumber(angle, { style: "unit", unit: "degree", unitDisplay: "narrow" }, () => ({ "°": 1, deg: 1, degrees: 1 }), "Turn photo", (value) => ({ angle: value }));
  shapeLock.addEventListener("click", () => shapeLock.setAttribute("aria-pressed", String(!keepsShape())));
  snapping.addEventListener("checkedchange", (event) => (freeform.snaps = event.detail.value === true));
  again.addEventListener("click", () => freeform.startAgain());

  function keepsShape(): boolean {
    return shapeLock.getAttribute("aria-pressed") === "true";
  }

  /** The slider and the field above it change the same number. */
  function joinNumber(slider: Slider, format: Intl.NumberFormatOptions, units: () => Units, label: string, shape: (value: number) => Partial<TileShape>): void {
    const reshaped = (value: number) => {
      shownChoices = undefined; // The control moved by itself, so undo has to put it back even before the next frame.
      return freeform.reshaped(shownPicked!, shape(value), keepsShape());
    };
    const field = fieldOf(slider);
    slider.format = format; // For screen readers.
    changesInDrags(slider, label, (value) => ({ arrangement: reshaped(value) }));
    // At the smallest size nothing changes, so no frame would bring the slider back. It takes its new number after this event.
    slider.addEventListener("valuechange", () => queueMicrotask(showShape));
    joinDrags(field, label);
    createTypedNumber(field, format, units, (value) => {
      const arrangement = reshaped(value);
      const [before, after] = [freeform.arrangement, arrangement].map(({ tiles }) => tiles.find(({ photoId }) => photoId === shownPicked));
      const isSame = before?.width === after?.width && before?.height === after?.height && before?.angle === after?.angle;
      if (!isSame) editing.change(label, { arrangement });
      showShape(); // A side has a smallest size, and 270° is -90°.
    });
  }

  /** What can be typed for a side. */
  function unitsOf(side: "width" | "height"): Units {
    const percent = whole[side] / 100;
    return { ...(whole.unit && unitsFor(whole.unit)), "%": percent, percent, px: whole[side] / canvasOf(editing.choices.size)[side] };
  }

  /** The sides count in cm or inches when the collage's size does. */
  function showUnit(): void {
    const next = wholeOf(editing.choices.size);
    if (next.unit === whole.unit && next.width === whole.width && next.height === whole.height) return;
    whole = next;
    const { unit, steps } = whole;
    const format = unit ? ({ style: "unit", unit: unit === "cm" ? "centimeter" : "inch", maximumFractionDigits: 2, useGrouping: false } as const) : percent;
    for (const [slider, side] of [[width, "width"], [height, "height"]] as const) {
      const rounded = (value: number) => Math.max(1, Math.round(value * steps)) / steps;
      const [min, max, step] = [rounded(whole[side] / 100), rounded(whole[side] * LARGEST), 1 / steps];
      slider.dataset.max = `${max}`;
      const field = fieldOf(slider);
      Object.assign(slider, { format, min, max, step });
      Object.assign(field, { format, min, max, step, smallStep: step });
      field.querySelector("input")!.ariaLabel = `Photo ${side} in ${unit === "in" ? "inches" : unit ?? "percent"}`;
    }
  }

  function showShape(): void {
    const shape = shownPicked === undefined ? undefined : freeform.placeOf(shownPicked);
    if (!shape) return;
    showNumber(width, shape.width * whole.width, whole.steps);
    showNumber(height, shape.height * whole.height, whole.steps);
    showNumber(angle, shape.angle === -180 ? 180 : shape.angle, 10);
  }

  return {
    show(pickedId) {
      const { choices } = editing;
      if (pickedId === shownPicked && choices === shownChoices) return;
      shownPicked = pickedId;
      shownChoices = choices;
      section.hidden = !choices.isFreeform;
      if (section.hidden) return;
      showUnit();
      const isLocked = pickedId !== undefined && choices.lockedPhotoIds.includes(pickedId);
      const shape = pickedId === undefined || isLocked ? undefined : freeform.placeOf(pickedId);
      hint.textContent = isLocked ? "This photo is locked. Unlock it to move it."
        : shape ? "Corners resize. Sides change the shape. The top handle turns it."
        : "Drag a photo to move it. Pick one to resize or turn it.";
      again.textContent = `Start again from ${layoutNames[drawnLayout(choices).kind]}`;
      pickedSliders.hidden = shape === undefined;
      if (shape) showShape();
    },
  };
}

/** The collage's sides in the unit that a photo's are shown in: cm, inches, or percent without one. `steps` is how many there are to one. */
function wholeOf(size: ChosenSize | undefined): { readonly width: number; readonly height: number; readonly steps: number; readonly unit?: "cm" | "in" } {
  if (typeof size === "object" && size.unit === "in") return { width: size.width, height: size.height, steps: 100, unit: "in" };
  const sheet = size && sheetOf(size);
  return sheet ? { width: sheet.width, height: sheet.height, steps: 10, unit: "cm" } : { width: 100, height: 100, steps: 10 };
}

function fieldOf(slider: Slider): NumberField {
  return slider.parentElement!.querySelector("ui-number-input")!;
}

/** A drag can make a photo larger than the slider would. */
function showNumber(slider: Slider, exact: number, steps: number): void {
  const value = Math.round(exact * steps) / steps || 0; // Not -0, which the field would show.
  const field = fieldOf(slider);
  const max = Number(slider.dataset.max);
  if (slider.max !== Math.max(max, value)) slider.max = Math.max(max, value);
  if (slider.value !== value) slider.value = value;
  if (slider.id !== "tile-angle") field.max = slider.max; // An angle goes around.
  if (field.value !== value) field.value = value;
}
