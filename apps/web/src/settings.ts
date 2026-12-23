import "@ui-sdk/web/color-picker";
import "@ui-sdk/web/segmented-control";
import "@ui-sdk/web/slider";
import "@ui-sdk/web/switch";
import type { CanvasSize, Collage } from "@quilto/engine";

const CANVAS_SIZES: Record<string, CanvasSize> = {
  "1:1": { width: 2160, height: 2160 },
  "4:5": { width: 2160, height: 2700 },
  "3:2": { width: 3240, height: 2160 },
  "16:9": { width: 3840, height: 2160 },
  "9:16": { width: 2160, height: 3840 },
};
const MOST_COLUMNS = 60;
const WIDEST_GAP = 160;

export interface Settings {
  readonly collage: Collage;
  /**
   * Fits the controls to the placed photos: automatic columns show the count in use,
   * and the gap and corners stop where a bigger number would no longer change the picture.
   */
  showPlaced(photoCount: number, columns: number): void;
}

/** The settings panel. `onChange` runs on every step of a drag. */
export function createSettings(onChange: () => void): Settings {
  const autoColumns = document.querySelector("ui-switch")!;
  const canvasSize = document.querySelector("ui-segmented-control")!;
  const background = document.querySelector("ui-color-picker")!;
  const columns = slider("columns");
  const gap = slider("gap");
  const margin = slider("margin");
  const corners = slider("corners");

  let collage: Collage = {
    canvas: CANVAS_SIZES["1:1"]!,
    layout: { kind: "grid", columns: "auto" },
    gap: 12,
    margin: 48,
    cornerRadius: 6,
    background: [1, 1, 1, 1],
  };
  const change = (changed: Partial<Collage>) => {
    collage = { ...collage, ...changed };
    onChange();
  };

  autoColumns.addEventListener("checkedchange", (event) =>
    change({ layout: { kind: "grid", columns: event.detail.value ? "auto" : Number(columns.value) } }),
  );
  columns.addEventListener("valuechange", (event) => {
    autoColumns.checked = false;
    change({ layout: { kind: "grid", columns: Number(event.detail.value) } });
  });
  for (const length of [gap, margin, corners]) length.format = { style: "unit", unit: "pixel" };
  gap.addEventListener("valuechange", (event) => change({ gap: Number(event.detail.value) }));
  margin.addEventListener("valuechange", (event) => change({ margin: Number(event.detail.value) }));
  corners.addEventListener("valuechange", (event) => change({ cornerRadius: Number(event.detail.value) }));
  canvasSize.addEventListener("valuechange", (event) => {
    const canvas = CANVAS_SIZES[String(event.detail.value)];
    if (canvas) change({ canvas });
  });
  background.addEventListener("valuechange", (event) => change({ background: rgbaFromHex(event.detail.value) }));

  return {
    get collage() {
      return collage;
    },
    showPlaced(photoCount, columnsInUse) {
      const { canvas } = collage;
      const halfCell = Math.sqrt((canvas.width * canvas.height) / photoCount) / 2;
      showWithin(columns, collage.layout.columns === "auto" ? columnsInUse : collage.layout.columns, Math.max(2, Math.min(MOST_COLUMNS, photoCount)));
      showWithin(gap, collage.gap, Math.min(WIDEST_GAP, Math.floor(halfCell)));
      showWithin(corners, collage.cornerRadius, Math.min(WIDEST_GAP, Math.floor(halfCell)));
    },
  };
}

type Slider = HTMLElementTagNameMap["ui-slider"];

function slider(id: string): Slider {
  return document.querySelector<Slider>(`ui-slider#${id}`)!;
}

function showWithin(control: Slider, value: number, max: number): void {
  const shown = Math.min(value, max);
  if (control.max !== max) control.max = max;
  if (control.value !== shown) control.value = shown;
}

function rgbaFromHex(hex: string): Collage["background"] {
  const channel = (start: number) => parseInt(hex.slice(start, start + 2), 16) / 255;
  return [channel(1), channel(3), channel(5), 1];
}
