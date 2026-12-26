import { effectColorCounts, isSame, photoEffects } from "@quilto/engine";
import type { Color, PhotoAdjustments, PhotoEffectKind } from "@quilto/engine";
import { colorOf, hexOf } from "./background-choices.ts";
import type { Editing } from "./editing.ts";

interface Swatch {
  readonly name: string;
  readonly colors: readonly Color[];
}

const swatch = (name: string, ...hexes: string[]): Swatch => ({ name, colors: hexes.map(colorOf) });
const single: readonly Swatch[] = [
  swatch("Blue", "#2f7bff"), swatch("Turquoise", "#17c3c9"), swatch("Green", "#3fc65a"), swatch("Violet", "#8a4dff"), swatch("Red", "#ff3b30"), swatch("Gold", "#ffb52e"),
];
/** What is dark and what is light. */
const pairs: readonly Swatch[] = [
  swatch("Navy and peach", "#16204f", "#ffc79a"), swatch("Plum and gold", "#47105a", "#ffd166"), swatch("Forest and mint", "#0b3d2e", "#c9f7d8"),
  swatch("Night and sky", "#1d1560", "#9fe3ff"), swatch("Wine and rose", "#5c0a2e", "#ffc4d6"), swatch("Violet and lemon", "#3a1a8c", "#fff27a"),
];
const PAIR = 2;
/** How an effect looks without a chosen color. A glow and dots have those of the photo. */
const OF_PHOTO = "linear-gradient(135deg, #7fb4d8, #e9d8b4 50%, #d9825b)";
const own: Readonly<Partial<Record<PhotoEffectKind, { readonly picture: string; readonly first: readonly string[] }>>> = {
  "warm-light": { picture: "linear-gradient(135deg, #ffb84d, #ff541f)", first: ["#ff541f"] }, "pink-light": { picture: "linear-gradient(135deg, #ffc780, #ff4d5c 50%, #9e33c7)", first: ["#ff4d5c"] },
  "soft-lights": { picture: "linear-gradient(135deg, #ffd699, #ff9e38)", first: ["#ff9e38"] }, glow: { picture: OF_PHOTO, first: ["#e9d8b4"] }, dots: { picture: OF_PHOTO, first: ["#d9825b"] },
  "two-colors": { picture: "linear-gradient(135deg, #21145c 20%, #db4a75 50%, #ffe6bd 80%)", first: ["#21145c", "#ffe6bd"] },
};

const isSameColors = (one: readonly Color[] | undefined, other: readonly Color[]) => one !== undefined && isSame(one.map(hexOf), other.map(hexOf));

/** What the effect is called. Light in another color is no longer pink. */
export function effectName({ effect, effectColors }: PhotoAdjustments): string | undefined {
  if (effectColors && (effect === "pink-light" || effect === "warm-light")) {
    const listed = single.find(({ colors }) => isSameColors(effectColors, colors));
    return listed ? `${listed.name} light` : "Light in your color";
  }
  return photoEffects.find(({ id }) => id === effect)?.name;
}

export interface EffectColorsRow {
  show(adjustments: PhotoAdjustments): void;
}

/** The colors for the effect that is chosen: its own, ready ones, and any other. `change` runs with the new colors and the name of the undo step. */
export function createEffectColorsRow(editing: Editing, now: () => PhotoAdjustments, change: (label: string, adjustments: PhotoAdjustments) => void): EffectColorsRow {
  const row = document.querySelector<HTMLElement>("#effect-colors")!, swatches = row.querySelector<HTMLElement>(".swatches")!;
  let builtFor: PhotoEffectKind | undefined;
  let choices: { readonly input: HTMLInputElement; readonly colors: readonly Color[] | undefined }[] = [];
  let fields: HTMLInputElement[] = [];

  const withColors = (colors: readonly Color[] | undefined): PhotoAdjustments => {
    const { effectColors: _, ...others } = now();
    return { ...others, ...(colors && { effectColors: colors }) };
  };
  const labelOf = (adjustments: PhotoAdjustments) => (adjustments.effect === "pink-light" || adjustments.effect === "warm-light" ? effectName(adjustments)! : "Color of the effect");
  function choose(colors: readonly Color[] | undefined): void {
    const changed = withColors(colors);
    change(labelOf(changed), changed);
  }

  function choice(name: string, picture: string, colors: readonly Color[] | undefined): HTMLElement {
    const label = document.createElement("label"), input = document.createElement("input"), shown = document.createElement("i");
    label.title = name;
    Object.assign(input, { type: "radio", name: "effect-color", ariaLabel: name });
    shown.style.background = picture;
    input.addEventListener("change", () => choose(colors));
    label.append(input, shown);
    choices.push({ input, colors });
    return label;
  }

  function field(name: string, caption?: string): HTMLElement {
    const label = document.createElement("label"), input = document.createElement("input");
    label.title = name;
    label.className = "own-color";
    Object.assign(input, { type: "color", ariaLabel: name });
    // It tells every step while its window is open, and `change` when it is closed.
    input.addEventListener("input", () => {
      const changed = withColors(fields.map(({ value }) => colorOf(value)));
      if (!editing.history.gesture) editing.startDrag(labelOf(changed));
      change(editing.history.gesture!.label, changed);
    });
    input.addEventListener("change", () => editing.endDrag());
    label.append(input, document.createElement("i"));
    if (caption) label.append(Object.assign(document.createElement("span"), { textContent: caption }));
    fields.push(input);
    return label;
  }

  function build(kind: PhotoEffectKind, count: number): void {
    builtFor = kind;
    choices = [];
    fields = [];
    const ready = count === PAIR ? pairs : single;
    swatches.replaceChildren(
      choice("Its own color", own[kind]!.picture, undefined),
      ...ready.map(({ name, colors }) => choice(name, count === PAIR ? `linear-gradient(135deg, ${hexOf(colors[0]!)} 50%, ${hexOf(colors[1]!)} 50%)` : hexOf(colors[0]!), colors)),
      ...(count === PAIR ? [field("Your own color for what is dark", "Dark"), field("Your own color for what is light", "Light")] : [field("Your own color")]),
    );
  }

  return {
    show({ effect, effectColors }) {
      const count = effect === "none" ? undefined : effectColorCounts[effect];
      row.hidden = !count;
      if (effect === "none" || !count) return;
      if (builtFor !== effect) build(effect, count);
      let isListed = false;
      for (const { input, colors } of choices) {
        input.checked = colors ? isSameColors(effectColors, colors) : !effectColors;
        isListed ||= input.checked;
      }
      fields.forEach((input, i) => {
        const hex = effectColors ? hexOf(effectColors[i]!) : own[effect]!.first[i]!;
        if (input.value !== hex) input.value = hex;
        input.parentElement!.toggleAttribute("data-chosen", !isListed);
        input.parentElement!.style.setProperty("--own", isListed ? null : hex);
      });
    },
  };
}
