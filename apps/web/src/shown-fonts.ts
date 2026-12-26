import { textFonts } from "@quilto/engine";
import type { TextFont } from "@quilto/engine";
import { fontShapes, loadTextFonts } from "./text-fonts.ts";

type SegmentedControl = HTMLElementTagNameMap["ui-segmented-control"];

export const LETTERS_ON_BUTTONS = "Aa";

/** The fonts to choose from, each shown in its own letters. */
export function showFontsIn(control: SegmentedControl, fonts: readonly TextFont[] = textFonts): void {
  for (const name of fonts) {
    const item = document.createElement("ui-segmented-control-item");
    item.value = name;
    item.textContent = "Aa";
    item.ariaLabel = item.title = fontShapes[name].name;
    showInFont(item, name);
    control.append(item);
  }
}

/** In all fonts letters look about as large. */
export function showInFont({ style }: HTMLElement, font: TextFont): void {
  const { fallback, weight, size } = fontShapes[font];
  style.fontFamily = `quilto-${font}, ${fallback}`;
  style.fontWeight = `${weight}`;
  style.fontSize = `${size * 22}px`;
}

/** Until then, and if it fails, the buttons show the device's fonts. */
export function loadShownFonts(retries: boolean, words = ""): void {
  void loadTextFonts(textFonts.map((font) => ({ font, words: LETTERS_ON_BUTTONS + words })), retries).catch(() => undefined);
}
