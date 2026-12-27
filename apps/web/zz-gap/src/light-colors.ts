import { isSame } from "@quilto/engine";
import type { Color } from "@quilto/engine";
import { colorOf, hexOf } from "./background-choices.ts";
import type { Editing } from "./editing.ts";

/** As it is in the sun, ready colors, and any other. */
const ready = {
  light: { usual: "linear-gradient(135deg, #fffdf6, #ffeec2)", first: "#ffd79a", colors: { Warm: "#ffb35c", Cool: "#8fc4ff", Pink: "#ff8fc0" } },
  shadow: { usual: "linear-gradient(135deg, #6c7480, #2f343d)", first: "#4a5a8c", colors: { Warm: "#7a4a30", Cool: "#2f4fa8", Pink: "#a03a78" } },
} as const;

export interface LightColorsRow {
  show(color: Color | undefined): void;
}

/** The colors of the light, or of its shadow. `change` runs with each one, and `label` names the undo step. */
export function createLightColorsRow(editing: Editing, of: keyof typeof ready, label: string, change: (label: string, color: Color | undefined) => void): LightColorsRow {
  const { usual, first, colors } = ready[of];
  const inputs: { readonly input: HTMLInputElement; readonly color: Color | undefined }[] = [];
  const choice = (name: string, picture: string, color: Color | undefined): HTMLElement => {
    const around = document.createElement("label"), input = document.createElement("input"), shown = document.createElement("i");
    around.title = name;
    Object.assign(input, { type: "radio", name: `${of}-color`, ariaLabel: name });
    shown.style.background = picture;
    input.addEventListener("change", () => change(label, color));
    around.append(input, shown);
    inputs.push({ input, color });
    return around;
  };
  const own = document.createElement("label"), field = document.createElement("input");
  own.title = field.ariaLabel = "Your own color";
  own.className = "own-color";
  field.type = "color";
  // It tells every step while its window is open, and `change` when it is closed.
  field.addEventListener("input", () => {
    if (!editing.history.gesture) editing.startDrag(label);
    change(editing.history.gesture!.label, colorOf(field.value));
  });
  field.addEventListener("change", () => editing.endDrag());
  own.append(field, document.createElement("i"));
  document.querySelector(`#${of}-color`)!.replaceChildren(choice("As it is", usual, undefined), ...Object.entries(colors).map(([name, hex]) => choice(name, hex, colorOf(hex))), own);
  return {
    show(color) {
      let isListed = false;
      for (const { input, color: listed } of inputs) {
        input.checked = listed && color ? isSame(hexOf(listed), hexOf(color)) : listed === color;
        isListed ||= input.checked;
      }
      const hex = color ? hexOf(color) : first;
      if (field.value !== hex) field.value = hex;
      own.toggleAttribute("data-chosen", !isListed);
      own.style.setProperty("--own", isListed ? null : hex);
    },
  };
}
