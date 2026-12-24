import "@ui-sdk/web/number-input";

export type NumberField = HTMLElementTagNameMap["ui-number-input"];

/**
 * A number that can be typed. `apply` runs on Enter, on leaving the field and at each step of an arrow key, and has to
 * put the number in the field. Text that is no number, and Escape, bring the old one back. `data-typed` is on the field while the text isn't applied.
 * A press on one of the fields `with` it leaves it like the Tab key does. `goOn` can take the focus somewhere else after Enter, and says so.
 */
export function createTypedNumber(
  field: NumberField, format: Intl.NumberFormatOptions, apply: (value: number, isStep: boolean) => void,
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
  field.addEventListener("input", () => {
    markTyped(true);
    // Many phones only have a comma on the number keyboard, and the field would skip it: 21,5 became 215.
    if (!input.value.includes(",")) return;
    const { selectionStart } = input;
    input.value = input.value.replaceAll(",", ".");
    input.setSelectionRange(selectionStart, selectionStart);
  }, { capture: true });
  field.addEventListener("keydown", (event) => {
    if (event.key === "Home" || event.key === "End") event.stopPropagation(); // For the text, not the smallest and largest number.
    if (event.key !== "Escape") return; // Also without typing, so a second press doesn't let go of the photo.
    if (isStepping) return;
    const { value } = field;
    field.value = null; // The same number alone would leave the text.
    field.value = value;
    markTyped(false);
    input.select();
    event.preventDefault();
    event.stopPropagation();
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
