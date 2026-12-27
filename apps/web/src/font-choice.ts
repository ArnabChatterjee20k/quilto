import "@ui-sdk/web/segmented-control";
import { textFonts } from "@quilto/engine";
import type { TextFont } from "@quilto/engine";
import { writeOnButton } from "./button-words.ts";
import { familiesFor, fontShapes } from "./text-fonts.ts";

/** A plain one, one with serifs, one by hand and a loud one. */
const usualFonts: readonly TextFont[] = ["montserrat", "fraunces", "caveat", "anton"];

export interface FontChoice {
  show(font: TextFont): void;
  /** Those that can be seen, on their buttons or in use. */
  readonly shown: readonly TextFont[];
}

/** Four fonts, and a button below them that shows the others after them. They stay open for the visit. */
export function createFontChoice(control: HTMLElementTagNameMap["ui-segmented-control"], onOpen?: () => void): FontChoice {
  const items = [...usualFonts, ...textFonts.filter((font) => !usualFonts.includes(font))].map((font) => {
    const item = document.createElement("ui-segmented-control-item");
    item.value = font;
    item.textContent = "Aa";
    item.ariaLabel = item.title = fontShapes[font].name;
    showInFont(item, font);
    return item;
  });
  control.append(...items);
  const more = document.createElement("button");
  more.type = "button";
  more.className = "more-fonts quiet";
  const [words, name] = [document.createElement("span"), document.createElement("span")];
  words.textContent = "More fonts";
  more.append(words, " ", name);
  more.setAttribute("aria-controls", control.id);
  control.after(more);

  let [isOpen, inUse] = [false, "montserrat" as TextFont];
  function showItems(): void {
    for (const item of items) item.hidden = item.disabled = !isOpen && !usualFonts.includes(item.value as TextFont); // Keys go past a disabled one.
    more.setAttribute("aria-expanded", `${isOpen}`);
  }
  function mark(): void {
    const isClosed = !usualFonts.includes(inUse);
    const value = isClosed && !isOpen ? null : inUse; // The button has its name then.
    if (control.value !== value) control.value = value;
    const says = isClosed ? fontShapes[inUse].name : "";
    if (name.textContent !== says) writeOnButton(name, says);
  }
  more.addEventListener("click", () => {
    isOpen = !isOpen;
    showItems();
    mark();
    if (isOpen) onOpen?.();
  });
  showItems();

  return {
    show(font) {
      inUse = font;
      mark();
    },
    get shown() {
      return isOpen ? textFonts : [...new Set([...usualFonts, inUse])];
    },
  };
}

/** In all fonts letters look about as large. */
export function showInFont({ style }: HTMLElement, font: TextFont, families = familiesFor({ font, words: "" })): void {
  const { weight, size } = fontShapes[font];
  style.fontFamily = families;
  style.fontWeight = `${weight}`;
  style.fontSize = `${size * 22}px`;
}
