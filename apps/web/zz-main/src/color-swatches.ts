import type { PhotoColor } from "@quilto/engine";
import { hexOf } from "./background-choices.ts";
import type { Editing } from "./editing.ts";

export interface ColorSwatches {
  /** The photos have other colors than the swatches. */
  readonly isOutdated: boolean;
  /** Marks the one with this color, as "#rrggbb". Any other color shows as the person's own. */
  show(hex: string): void;
}

/** Colors to choose one from: `plain` ones, those of the photos, and any other. `label` names the undo step while the window for any other is open. */
export function createColorSwatches(
  swatches: HTMLElement, plain: readonly (readonly [name: string, hex: string])[], photoColors: () => readonly PhotoColor[], editing: Editing, label: () => string, choose: (hex: string) => void,
): ColorSwatches {
  const own = swatches.querySelector<HTMLInputElement>("[type=color]")!;
  let shownPhotoColors: readonly PhotoColor[] | undefined;

  function build(): void {
    shownPhotoColors = photoColors();
    const fromPhotos = shownPhotoColors.map(({ color }, i) => [`Color ${i + 1} from your photos`, hexOf(color)] as const);
    swatches.replaceChildren(...[...plain, ...fromPhotos].map(([name, hex]) => {
      const label = document.createElement("label");
      label.title = name;
      const input = document.createElement("input");
      Object.assign(input, { type: "radio", name: swatches.id, ariaLabel: name, value: hex });
      const swatch = document.createElement("i");
      swatch.style.background = hex;
      input.addEventListener("change", () => choose(hex));
      label.append(input, swatch);
      return label;
    }), own.parentElement!);
  }
  // It tells every step while its window is open, and `change` when it is closed.
  own.addEventListener("input", () => {
    if (!editing.history.gesture) editing.startDrag(label());
    choose(own.value);
  });
  own.addEventListener("change", () => editing.endDrag());

  return {
    get isOutdated() {
      return shownPhotoColors !== photoColors();
    },
    show(hex) {
      if (shownPhotoColors !== photoColors()) build();
      let isListed = false;
      for (const input of swatches.querySelectorAll<HTMLInputElement>("[type=radio]")) isListed = (input.checked = input.value === hex && !isListed) || isListed;
      own.value = hex;
      own.parentElement!.toggleAttribute("data-chosen", !isListed);
    },
  };
}
