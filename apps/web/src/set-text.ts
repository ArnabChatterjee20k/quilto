import { writeOnButton } from "./button-words.ts";

/**
 * Writes a text without putting it there anew. With new text, even the same, the browser works out the style of the whole page
 * again, because of the :has() rules on the body. While a slider moves, that would happen three times for each step.
 */
export function setText(place: Element, text: string): void {
  if (place.textContent === text) return;
  if (text === "") place.textContent = "";
  else writeOnButton(place, text);
}
