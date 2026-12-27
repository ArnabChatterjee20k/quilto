import "@ui-sdk/web/checkbox";
import type { CanvasSize } from "@quilto/engine";
import { canvasOf, drawnLayout, insideOf, sheetOf } from "./collage-choices.ts";
import type { CollageChoices } from "./collage-choices.ts";
import type { Editing } from "./editing.ts";
import type { Freeform, TileShape } from "./freeform.ts";
import { CM_PER_INCH, unitsFor } from "./own-size.ts";
import { setText } from "./set-text.ts";
import { fieldOf, layoutNames } from "./settings.ts";
import type { JoinDrags, Slider, SliderChanges } from "./settings.ts";
import { createTypedNumber, showNumberIn } from "./typed-number.ts";
import type { Units } from "./written-number.ts";

const percent = { style: "unit", unit: "percent", useGrouping: false } as const;
/** How many times the collage's side a photo's can be. Only a drag makes it larger. */
const LARGEST = 1.2;
/** What a tap on the unit goes through. */
const UNITS = ["cm", "in", "%"] as const;
type PhotoUnit = (typeof UNITS)[number];
/** Typed numbers keep this much. Only what is shown is rounded. */
const TYPED_STEP = 1e-6;
const unitNames = { cm: "cm", in: "inches", "%": "percent" } as const;

export interface FreeformSettings {
  /** Shows the picked photo's size and angle, or how to pick one. */
  show(pickedId: string | undefined, isZoomedIn: boolean): void;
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
  let shownZoomedIn: boolean | undefined;
  let shownChoices: unknown;

  /** Chosen with a tap. Without one, it is the collage's own. */
  let chosenUnit: PhotoUnit | undefined;
  let whole = wholeOf(undefined, undefined);
  joinNumber(width, percent, () => unitsOf("width"), "Resize photo", (value) => ({ width: value / whole.width }));
  joinNumber(height, percent, () => unitsOf("height"), "Resize photo", (value) => ({ height: value / whole.height }));
  joinNumber(angle, { style: "unit", unit: "degree", unitDisplay: "narrow" }, () => ({ "°": 1, deg: 1, degrees: 1 }), "Turn photo", (value) => ({ angle: value }));
  const unitButtons = pickedSliders.querySelectorAll<HTMLButtonElement>(".unit");
  for (const button of unitButtons) button.addEventListener("click", () => {
    chosenUnit = UNITS[(UNITS.indexOf(whole.unit) + 1) % UNITS.length]!;
    showUnit();
    showShape();
  });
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
    for (const [type, isPressed] of [["keydown", true], ["keyup", false], ["focusout", false]] as const)
      field.addEventListener(type, ({ key }: Partial<KeyboardEvent>) => (field.step = isPressed && /^(Arrow|Page)/.test(key ?? "") ? slider.step : TYPED_STEP), { capture: true });
    createTypedNumber(field, { ...format, maximumFractionDigits: 6 }, units, (value) => {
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
    const { sheet } = whole;
    const lengths = whole.unit !== "%" ? unitsFor(whole.unit) : sheet && Object.fromEntries(Object.entries(unitsFor("cm")).map(([name, cm]) => [name, (cm / sheet[side]) * 100]));
    return { ...lengths, "%": percent, percent, px: whole[side] / insideOf(editing.choices)[side] };
  }

  /** The sides count in cm or inches when the collage's size does, until another unit is chosen. */
  function showUnit(): void {
    const next = wholeOf(editing.choices, chosenUnit);
    if (next.unit === whole.unit && next.width === whole.width && next.height === whole.height && !next.sheet === !whole.sheet) return;
    whole = next;
    const { unit, steps, sheet } = whole;
    for (const button of unitButtons) {
      button.hidden = !sheet;
      button.textContent = unit;
      button.ariaLabel = `Unit: ${unitNames[unit]}. Change it`;
    }
    const format = unit === "%" ? percent : ({ style: "unit", unit: unit === "cm" ? "centimeter" : "inch", maximumFractionDigits: 2, useGrouping: false } as const);
    for (const [slider, side] of [[width, "width"], [height, "height"]] as const) {
      const rounded = (value: number) => Math.max(1, Math.round(value * steps)) / steps;
      const [min, max, step] = [rounded(whole[side] / 100), rounded(whole[side] * LARGEST), 1 / steps];
      slider.dataset.max = `${max}`;
      const field = fieldOf(slider);
      Object.assign(slider, { format, min, max, step });
      Object.assign(field, { format: { ...(sheet ? { useGrouping: false } : format), maximumFractionDigits: 6 }, min, max, step: TYPED_STEP, smallStep: step });
      field.querySelector("input")!.ariaLabel = `Photo ${side} in ${unitNames[unit]}`;
    }
  }

  function showShape(): void {
    const shape = shownPicked === undefined ? undefined : freeform.placeOf(shownPicked);
    if (!shape) return;
    showNumber(width, shape.width * whole.width, whole.steps);
    showNumber(height, shape.height * whole.height, whole.steps);
    const degrees = Math.round(shape.angle * 10) / 10;
    showNumber(angle, Math.abs(degrees) < 180 ? degrees : Number(angle.value) === -180 ? -180 : 180, 10); // Half around is at both ends.
  }

  return {
    show(pickedId, isZoomedIn) {
      const { choices } = editing;
      if (pickedId === shownPicked && choices === shownChoices && isZoomedIn === shownZoomedIn) return;
      shownZoomedIn = isZoomedIn;
      shownPicked = pickedId;
      shownChoices = choices;
      section.hidden = !choices.isFreeform;
      if (section.hidden) return;
      showUnit();
      const isLocked = pickedId !== undefined && choices.lockedPhotoIds.includes(pickedId);
      const shape = pickedId === undefined || isLocked ? undefined : freeform.placeOf(pickedId);
      setText(hint, isLocked ? "This photo is locked. Unlock it to move it."
        : shape ? "Corners resize. Sides change the shape. The top handle turns it."
        : isZoomedIn ? "Pick a photo first, then drag it to move it. Its corners resize it."
        : "Drag a photo to move it. Pick one to resize or turn it.");
      setText(again, `Start again from ${layoutNames[drawnLayout(choices).kind]}`);
      pickedSliders.hidden = shape === undefined;
      if (shape) showShape();
    },
  };
}

interface Whole {
  readonly width: number;
  readonly height: number;
  /** How many steps there are to one. */
  readonly steps: number;
  readonly unit: PhotoUnit;
  /** In cm, when the collage has a real size. */
  readonly sheet: CanvasSize | undefined;
}

/** The collage's sides in the unit that a photo's are shown in. Without a real size that is percent. */
function wholeOf(choices: CollageChoices | undefined, chosen: PhotoUnit | undefined): Whole {
  const size = choices?.size;
  const paper = size === undefined ? undefined : sheetOf(size);
  const sheet = paper && insideOnPaper(choices!, paper);
  const unit = !sheet ? "%" : chosen ?? (typeof size === "object" && size.unit === "in" ? "in" : "cm");
  if (!sheet || unit === "%") return { width: 100, height: 100, steps: 10, unit, sheet };
  const cm = unit === "cm" ? 1 : CM_PER_INCH;
  return { width: sheet.width / cm, height: sheet.height / cm, steps: unit === "cm" ? 10 : 100, unit, sheet };
}

/** A frame takes some of the paper. */
function insideOnPaper(choices: CollageChoices, paper: CanvasSize): CanvasSize {
  const [canvas, inside] = [canvasOf(choices.size), insideOf(choices)];
  return { width: (paper.width * inside.width) / canvas.width, height: (paper.height * inside.height) / canvas.height };
}

/** A drag can make a photo larger than the slider would. */
function showNumber(slider: Slider, exact: number, steps: number): void {
  const value = Math.round(exact * steps) / steps || 0; // Not -0, which the field would show.
  const field = fieldOf(slider);
  const max = Number(slider.dataset.max);
  if (slider.max !== Math.max(max, value)) slider.max = Math.max(max, value);
  if (slider.value !== value) slider.value = value;
  if (slider.id !== "tile-angle") field.max = slider.max; // An angle goes around.
  showNumberIn(field, value);
}
