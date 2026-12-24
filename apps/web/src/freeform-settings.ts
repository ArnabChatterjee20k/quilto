import "@ui-sdk/web/checkbox";
import type { Editing } from "./editing.ts";
import type { Freeform, TileShape } from "./freeform.ts";
import { layoutNames } from "./settings.ts";
import type { JoinDrags, Slider, SliderChanges } from "./settings.ts";
import { createTypedNumber } from "./typed-number.ts";
import type { NumberField } from "./typed-number.ts";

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

  const percent = { style: "unit", unit: "percent" } as const;
  joinNumber(width, percent, "Resize photo", (value) => ({ width: value / 100 }));
  joinNumber(height, percent, "Resize photo", (value) => ({ height: value / 100 }));
  joinNumber(angle, { style: "unit", unit: "degree", unitDisplay: "narrow" }, "Turn photo", (value) => ({ angle: value }));
  shapeLock.addEventListener("click", () => shapeLock.setAttribute("aria-pressed", String(!keepsShape())));
  snapping.addEventListener("checkedchange", (event) => (freeform.snaps = event.detail.value === true));
  again.addEventListener("click", () => freeform.startAgain());

  function keepsShape(): boolean {
    return shapeLock.getAttribute("aria-pressed") === "true";
  }

  /** The slider and the field above it change the same number. */
  function joinNumber(slider: Slider, format: Intl.NumberFormatOptions, label: string, shape: (value: number) => Partial<TileShape>): void {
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
    createTypedNumber(field, format, (value) => {
      const arrangement = reshaped(value);
      const [before, after] = [freeform.arrangement, arrangement].map(({ tiles }) => tiles.find(({ photoId }) => photoId === shownPicked));
      const isSame = before?.width === after?.width && before?.height === after?.height && before?.angle === after?.angle;
      if (!isSame) editing.change(label, { arrangement });
      showShape(); // A side has a smallest size, and 270° is -90°.
    });
  }

  function showShape(): void {
    const shape = shownPicked === undefined ? undefined : freeform.placeOf(shownPicked);
    if (!shape) return;
    showNumber(width, shape.width * 100);
    showNumber(height, shape.height * 100);
    showNumber(angle, shape.angle === -180 ? 180 : shape.angle);
  }

  return {
    show(pickedId) {
      const { choices } = editing;
      if (pickedId === shownPicked && choices === shownChoices) return;
      shownPicked = pickedId;
      shownChoices = choices;
      section.hidden = !choices.isFreeform;
      if (section.hidden) return;
      const isLocked = pickedId !== undefined && choices.lockedPhotoIds.includes(pickedId);
      const shape = pickedId === undefined || isLocked ? undefined : freeform.placeOf(pickedId);
      hint.textContent = isLocked ? "This photo is locked. Unlock it to move it."
        : shape ? "Corners resize. Sides change the shape. The top handle turns it."
        : "Drag a photo to move it. Pick one to resize or turn it.";
      again.textContent = `Start again from ${layoutNames[choices.layout.kind]}`;
      pickedSliders.hidden = shape === undefined;
      if (shape) showShape();
    },
  };
}

function fieldOf(slider: Slider): NumberField {
  return slider.parentElement!.querySelector("ui-number-input")!;
}

/** A drag can make a photo larger than the slider would. */
function showNumber(slider: Slider, exact: number): void {
  const value = Math.round(exact * 10) / 10 || 0; // Not -0, which the field would show.
  const field = fieldOf(slider);
  const max = Number(slider.dataset.max);
  if (slider.max !== Math.max(max, value)) slider.max = Math.max(max, value);
  if (slider.value !== value) slider.value = value;
  if (slider.id !== "tile-angle") field.max = slider.max; // An angle goes around.
  if (field.value !== value) field.value = value;
}
