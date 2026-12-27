import { onOpenOrClose } from "./section-opening.ts";
import { scrollInRow } from "./settings.ts";

const element = <Kind extends HTMLElement>(selector: string) => document.querySelector<Kind>(selector)!;

export interface FilterParts {
  /** The section that belongs to the part that shows now. */
  readonly section: HTMLDetailsElement;
  /** Before something shows the colors of a photo. */
  leaveFrames(): void;
}

/** On a narrow screen, the filters, effects, frames and adjustments share one tab, and one of them shows at a time. Elsewhere this only follows. */
export function createFilterParts(): FilterParts {
  const parts = element<HTMLElementTagNameMap["ui-segmented-control"]>("#filter-parts");
  const colors = element<HTMLDetailsElement>("#photo-colors-section"), style = element<HTMLDetailsElement>("#photo-style-section");
  let now = "filters"; // The control still has the last value while it says that it changes.
  const sectionNow = () => (now === "frames" ? style : colors);

  function show(part: string): void {
    now = part;
    colors.dataset.part = part;
    if (part === "adjust") element<HTMLDetailsElement>("#photo-adjustments").open = true;
    sectionNow().open = true;
    element("aside").scrollTop = 0;
    for (const row of sectionNow().querySelectorAll<HTMLElement>(".tiles, .tabs")) {
      const chosen = row.querySelector<HTMLElement>("[data-checked]");
      if (chosen?.checkVisibility()) scrollInRow(row, chosen);
    }
  }

  function showInstead(part: string): void {
    parts.value = part;
    if (now !== part) show(part);
  }

  parts.addEventListener("valuechange", ({ detail }) => show(detail.value ?? "filters"));
  // Other things open them, too.
  onOpenOrClose(colors, () => colors.open && now === "frames" && showInstead("filters"));
  onOpenOrClose(style, () => style.open && now !== "frames" && showInstead("frames"));
  return {
    get section() { return sectionNow(); },
    leaveFrames: () => {
      if (now === "frames") showInstead("filters");
    },
  };
}
