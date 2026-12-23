import "@ui-sdk/web/color-picker";
import "@ui-sdk/web/segmented-control";
import "@ui-sdk/web/slider";
import type { Layout } from "@quilto/engine";
import { hexOf, mostSpacing, solid } from "./collage-choices.ts";
import type { CollageChoices } from "./collage-choices.ts";
import type { Editing } from "./editing.ts";
import { scrollOverSliders } from "./touch-scroll.ts";

const MOST_ROWS_OR_COLUMNS = 60;
/** The keys that move a slider. */
const SLIDER_KEYS = /^(Arrow|Page|Home|End)/;

type LayoutKind = Layout["kind"];

/** `name` is on the layout's button. `counts` is what its slider sets, if it has one. */
const layouts: Record<LayoutKind, { name: string; counts?: "Rows" | "Columns"; withCount(count: number | "auto"): Layout }> = {
  grid: { name: "Grid", counts: "Columns", withCount: (columns) => ({ kind: "grid", columns }) },
  justified: { name: "Rows", counts: "Rows", withCount: (rows) => ({ kind: "justified", rows }) },
  masonry: { name: "Columns", counts: "Columns", withCount: (columns) => ({ kind: "masonry", columns }) },
  mosaic: { name: "Mosaic", withCount: () => ({ kind: "mosaic", seed: 3 }) },
};

export interface Settings {
  /**
   * Puts the choices in the controls. `drawnCount` is the rows or columns in the picture. Every slider stops
   * where a bigger number would no longer change it.
   */
  show(choices: CollageChoices, photoCount: number, drawnCount: number): void;
}

/** The settings panel. Every step of a slider drag changes the collage, and the whole drag is one undo step. */
export function createSettings(editing: Editing): Settings {
  const [layout, size] = ["layout", "size"].map((id) => document.querySelector<HTMLElementTagNameMap["ui-segmented-control"]>(`#${id}`)!) as [SegmentedControl, SegmentedControl];
  const background = document.querySelector("ui-color-picker")!;
  const count = slider("count");
  const gap = slider("gap");
  const margin = slider("margin");
  const corners = slider("corners");
  const countLabel = document.querySelector<HTMLElement>("#count-label")!;
  const swatches = [...background.querySelectorAll<HTMLElementTagNameMap["ui-color-picker-swatch-item"]>("ui-color-picker-swatch-item")];
  // The library calls Sand "light grayish yellow".
  for (const swatch of swatches) swatch.querySelector("button")!.setAttribute("aria-labelledby", swatch.id);
  let shownCount = "";
  /** The key that began the current drag. */
  let heldKey: string | undefined;

  layout.addEventListener("valuechange", (event) => {
    const { name, withCount } = layouts[event.detail.value as LayoutKind];
    editing.change(`${name} layout`, { layout: withCount("auto") });
  });
  size.addEventListener("valuechange", (event) => editing.change("Size", { size: String(event.detail.value) }));

  changesInDrags(count, "Rows or columns", (value) => ({ layout: layouts[editing.choices.layout.kind].withCount(value || "auto") }));
  changesInDrags(gap, "Space between photos", (value) => ({ gap: value }));
  changesInDrags(margin, "Space around the edge", (value) => ({ margin: value }));
  changesInDrags(corners, "Rounded corners", (value) => ({ corners: value }));
  joinDrags(background, "Background");
  background.addEventListener("valuechange", (event) => editing.change("Background", { background: solid(event.detail.value.slice(0, 7).toLowerCase()) }));
  // The picker says nothing when the color it already has is chosen, but a preset can have replaced it.
  for (const swatch of swatches) swatch.addEventListener("click", () => editing.change("Background", { background: solid(swatch.value!) }));
  scrollOverSliders(document.querySelectorAll<HTMLElement>("ui-slider-control, ui-color-picker-slider, ui-color-picker-area"));

  function changesInDrags(control: Slider, label: string, changed: (value: number) => Partial<CollageChoices>): void {
    joinDrags(control, label);
    control.addEventListener("valuechange", (event) => editing.change(label, changed(Number(event.detail.value))));
  }

  /** Everything between pressing and letting go is one undo step, also for a key that is held down. */
  function joinDrags(control: HTMLElement, label: string): void {
    control.addEventListener("pointerdown", () => {
      heldKey = undefined;
      editing.startDrag(label);
    }, { capture: true });
    control.addEventListener("keydown", (event) => {
      if (event.repeat || editing.history.gesture || !SLIDER_KEYS.test(event.key) || !(event.target as HTMLElement).matches("[type=range], [role=slider]")) return;
      heldKey = event.key;
      editing.startDrag(label);
    }, { capture: true });
  }
  for (const end of ["pointerup", "pointercancel"] as const) addEventListener(end, () => editing.endDrag());
  addEventListener("keyup", (event) => {
    if (event.key === heldKey) editing.endDrag();
  });
  addEventListener("blur", () => setTimeout(() => editing.endDrag())); // The slider sends its last change on blur too.

  return {
    show(choices, photoCount, drawnCount) {
      const { name, counts } = layouts[choices.layout.kind];
      if (layout.value !== choices.layout.kind) layout.value = choices.layout.kind;
      if (size.value !== choices.size) size.value = choices.size;
      const color = choices.background.kind === "solid" ? hexOf(choices.background.color) : undefined;
      if (color && background.value.slice(0, 7).toLowerCase() !== color) background.value = color;

      count.hidden = counts === undefined;
      if (counts) {
        const chosen = "columns" in choices.layout ? choices.layout.columns : "rows" in choices.layout ? choices.layout.rows : "auto";
        const text = chosen === "auto" ? (photoCount > 1 ? `Auto (${drawnCount})` : "Auto") : `${drawnCount}`;
        countLabel.textContent = counts;
        count.querySelector("ui-slider-thumb")!.ariaLabel = counts;
        if (text !== shownCount) count.format = () => text;
        shownCount = text;
        count.disabled = false; // A disabled slider ignores a new value.
        const value = chosen === "auto" ? 0 : drawnCount;
        showWithin(count, value, Math.max(2, Math.min(MOST_ROWS_OR_COLUMNS, Math.floor(photoCount / 2)), value));
        count.disabled = photoCount < 2;
      }
      const most = mostSpacing(choices, photoCount);
      showWithin(gap, choices.gap, most.gap);
      showWithin(margin, choices.margin, margin.max ?? 140);
      showWithin(corners, choices.corners, most.corners);

      summarize("layout", `${name}, gap ${Math.min(choices.gap, most.gap)}`);
      summarize("size", choices.size);
      summarize("background", color ? (swatches.find((swatch) => swatch.value === color)?.ariaLabel ?? color) : "From a preset");
      summarize("photo-style", `Corners ${Math.min(choices.corners, most.corners)}`);
      const swatch = document.querySelector<HTMLElement>("#background-swatch")!;
      swatch.hidden = !color;
      swatch.style.background = color ?? "";
    },
  };
}

type Slider = HTMLElementTagNameMap["ui-slider"];
type SegmentedControl = HTMLElementTagNameMap["ui-segmented-control"];

function slider(id: string): Slider {
  return document.querySelector<Slider>(`ui-slider#${id}`)!;
}

/** The current value, next to a section's title. */
function summarize(section: string, text: string): void {
  document.querySelector(`#${section}-summary`)!.textContent = text;
}

function showWithin(control: Slider, value: number, max: number): void {
  const shown = Math.min(value, max);
  if (control.max !== max) control.max = max;
  if (control.value !== shown) control.value = shown;
}
