import "@ui-sdk/web/number-input";
import { writtenNumber } from "./written-number.ts";
import type { Units } from "./written-number.ts";

export type NumberField = HTMLElementTagNameMap["ui-number-input"];

/** What the app has to show in fields in which somebody is typing. */
const later = new WeakMap<NumberField, number>();

/** Puts the app's number in the field. While somebody types another one there, their text stays, and this one waits. */
export function showNumberIn(field: NumberField, value: number): void {
  if (field.hasAttribute("data-typed")) later.set(field, value);
  else if (field.value !== value) field.value = value;
}

/** Without this, the field would compare what was typed with a number that is gone, and Escape would bring that one back. */
function takeLater(field: NumberField): void {
  const value = later.get(field);
  later.delete(field);
  if (value !== undefined && field.value !== value) field.value = value;
}

/**
 * A number that can be typed. `apply` runs on Enter, on leaving the field and at each step of an arrow key, and has to
 * put the number in the field. Text that is no number, and Escape, bring the old one back. `data-typed` is on the field while the text isn't applied.
 * So does Ctrl+Z, because the browser's own undo goes on in other fields, and with numbers that are gone long ago.
 * The field keeps all that is typed, and `writtenNumber` says what counts as a number.
 * A press on one of the fields `with` it leaves it like the Tab key does. `goOn` can take the focus somewhere else after Enter, and says so.
 */
export function createTypedNumber(
  field: NumberField, format: Intl.NumberFormatOptions, units: () => Units, apply: (value: number, isStep: boolean) => void,
  { with: others = [], goOn = () => false }: { readonly with?: readonly NumberField[]; goOn?(): boolean } = {},
): void {
  const input = field.querySelector("input")!;
  let wasJustEntered = false;
  /** An arrow key is down, and Escape is for what it did. */
  let isStepping = false;
  const markTyped = (isTyped: boolean) => field.toggleAttribute("data-typed", isTyped);
  field.format = format;

  field.addEventListener("valuechange", (event) => {
    const { reason, value } = event.detail;
    if (reason === "step-key" && value !== null) {
      markTyped(false);
      isStepping = true;
      queueMicrotask(() => apply(value, true)); // The field takes the number after this event, and the next step starts from it.
    } else if (reason === "input-change" || (reason === "input-commit" && value === null)) event.preventDefault();
  });
  field.addEventListener("valuecommit", ({ detail }) => {
    markTyped(false);
    if (detail.value !== null) apply(detail.value, detail.reason === "step-key");
  });
  // The field would leave out what isn't part of a plain number, and the rest is another one: "8 1/2" became 812.
  field.addEventListener("beforeinput", (event) => {
    event.stopPropagation();
    if (/\S\s*[\r\n]\s*\S/.test(event.data ?? "")) event.preventDefault(); // The browser would join the pasted lines.
  }, { capture: true });
  const read = () => {
    if (!field.hasAttribute("data-typed")) return;
    const typed = input.value;
    takeLater(field);
    const value = writtenNumber(typed, units());
    const isUsable = value !== undefined && (value >= 0 || (field.min ?? -1) < 0);
    // "?" is no number, so the old one comes back. The field has its limits, and a longer number would be written with an "e".
    input.value = isUsable ? `${Number(Math.min(value, 1e9).toFixed(6))}` : "?";
    input.dispatchEvent(new InputEvent("input", { bubbles: true }));
  };
  field.addEventListener("keydown", ({ key }) => {
    if (/^(Enter|Arrow(Up|Down)|Page(Up|Down))$/.test(key)) read();
  }, { capture: true });
  field.addEventListener("focusout", read, { capture: true });
  field.addEventListener("input", ({ target }) => {
    if (target !== input) return; // The field says itself that it has taken a number.
    markTyped(true);
    // Many phones only have a comma on the number keyboard, and the field would skip it: 21,5 became 215.
    if (!input.value.includes(",")) return;
    const { selectionStart } = input;
    input.value = input.value.replaceAll(",", ".");
    input.setSelectionRange(selectionStart, selectionStart);
  }, { capture: true });
  const putBack = (event: KeyboardEvent) => {
    takeLater(field);
    const { value } = field;
    field.value = null; // The same number alone would leave the text.
    field.value = value;
    markTyped(false);
    input.select();
    event.preventDefault();
    event.stopPropagation();
  };
  field.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && !event.altKey && /^[zy]$/i.test(event.key) && field.hasAttribute("data-typed")) return putBack(event);
    if (event.key === "Home" || event.key === "End") event.stopPropagation(); // For the text, not the smallest and largest number.
    if (event.key !== "Escape") return; // Also without typing, so a second press doesn't let go of the photo.
    if (!isStepping) putBack(event);
  }, { capture: true });
  field.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    markTyped(false);
    if (goOn()) return;
    if (matchMedia("(pointer: coarse)").matches) input.blur(); // Its keyboard covers the collage.
    else input.select();
  });

  // The first click is to type another number, so it selects this one.
  input.addEventListener("focus", () => (wasJustEntered = true));
  input.addEventListener("click", () => {
    if (wasJustEntered && input.selectionStart === input.selectionEnd) input.select();
    wasJustEntered = false;
  });
  for (const type of ["keyup", "focusout"] as const) field.addEventListener(type, () => (isStepping = false));
  field.addEventListener("focusout", () => markTyped(false));
  // A tap picks another photo before the focus moves.
  addEventListener("pointerdown", (event) => {
    if (field.hasAttribute("data-typed") && ![field, ...others].some((one) => one.contains(event.target as Node))) input.blur();
  }, { capture: true });
}
