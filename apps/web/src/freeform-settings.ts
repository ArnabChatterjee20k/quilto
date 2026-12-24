import "@ui-sdk/web/checkbox";
import type { Editing } from "./editing.ts";
import type { Freeform } from "./freeform.ts";
import { layoutNames } from "./settings.ts";
import type { Slider, SliderChanges } from "./settings.ts";

export interface FreeformSettings {
  /** Shows the picked photo's size and angle, or how to pick one. */
  show(pickedId: string | undefined): void;
}

/** What the Layout section has in Freeform instead of rows, columns and spaces. */
export function createFreeformSettings(editing: Editing, freeform: Freeform, changesInDrags: SliderChanges): FreeformSettings {
  const section = document.querySelector<HTMLElement>("#freeform-settings")!;
  const hint = section.querySelector("p")!;
  const pickedSliders = section.querySelector<HTMLElement>("#tile-shape")!;
  const [width, height, angle] = ["tile-width", "tile-height", "tile-angle"].map((id) => section.querySelector<Slider>(`#${id}`)!) as [Slider, Slider, Slider];
  const snapping = section.querySelector("ui-checkbox")!;
  const again = section.querySelector("button")!;
  let shownPicked: string | undefined;
  let shownChoices: unknown;

  width.format = height.format = (value) => `${value} %`;
  angle.format = (value) => `${value}°`;
  changesInDrags(width, "Resize photo", (value) => ({ arrangement: freeform.reshaped(shownPicked!, { width: value / 100 }) }));
  changesInDrags(height, "Resize photo", (value) => ({ arrangement: freeform.reshaped(shownPicked!, { height: value / 100 }) }));
  changesInDrags(angle, "Turn photo", (value) => ({ arrangement: freeform.reshaped(shownPicked!, { angle: value }) }));
  snapping.addEventListener("checkedchange", (event) => (freeform.snaps = event.detail.value === true));
  again.addEventListener("click", () => freeform.startAgain());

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
        : "Drag a photo to move it. Click one to resize or turn it.";
      again.textContent = `Start again from ${layoutNames[choices.layout.kind]}`;
      pickedSliders.hidden = shape === undefined;
      if (!shape) return;
      showNumber(width, shape.width * 100);
      showNumber(height, shape.height * 100);
      showNumber(angle, shape.angle === -180 ? 180 : shape.angle);
    },
  };
}

/** A drag can make a photo larger than the slider would. */
function showNumber(slider: Slider, exact: number): void {
  const value = Math.round(exact * 10) / 10;
  const max = Number(slider.dataset.max);
  if (slider.max !== Math.max(max, value)) slider.max = Math.max(max, value);
  if (slider.value !== value) slider.value = value;
}
