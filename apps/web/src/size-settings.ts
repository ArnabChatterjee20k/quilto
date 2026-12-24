import "@ui-sdk/web/segmented-control";
import { canvasOf, sheetOf } from "./collage-choices.ts";
import type { ChosenSize } from "./collage-choices.ts";
import type { Editing } from "./editing.ts";
import { inUnit, NARROWEST_SHAPE, sideLimits, turned, withSide } from "./own-size.ts";
import type { OwnSize, SizeUnit } from "./own-size.ts";
import type { JoinDrags } from "./settings.ts";
import { onOtherCanvas } from "./text-fitting.ts";
import { createTypedNumber } from "./typed-number.ts";
import type { NumberField } from "./typed-number.ts";

export interface SizeSettings {
  show(size: ChosenSize): void;
}

/** Of the longer side of "Your own" on its tile. */
const SHAPE_PX = 40;

/** The Size section. The two numbers are of the size in use, also one from the list. Changing them makes it the person's own. */
export function createSizeSettings(editing: Editing, joinDrags: JoinDrags): SizeSettings {
  const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
  const [tiles, unit] = ["size", "size-unit"].map((id) => element<HTMLElementTagNameMap["ui-segmented-control"]>(id)) as [HTMLElementTagNameMap["ui-segmented-control"], HTMLElementTagNameMap["ui-segmented-control"]];
  const fields = { width: element<NumberField>("size-width"), height: element<NumberField>("size-height") };
  const turn = element<HTMLButtonElement>("turn-size");
  const hint = element("size-hint");
  /** The person's own size, to come back to after another one. */
  let lastOwn: OwnSize | undefined;
  let shown: ChosenSize | undefined;
  /** What the hint is about. */
  let explained: { readonly size: ChosenSize; readonly text: string } | undefined;

  const inOwnNumbers = (size: ChosenSize) => (typeof size === "string" ? inUnit(canvasOf(size), sheetOf(size), sheetOf(size) ? "cm" : "px") : size);

  tiles.addEventListener("valuechange", ({ detail }) => {
    const name = String(detail.value);
    resize("Size", name === "own" ? lastOwn ?? inOwnNumbers(editing.choices.size) : name);
  });
  unit.addEventListener("valuechange", ({ detail }) => {
    const { size } = editing.choices;
    resize("Unit", inUnit(canvasOf(size), sheetOf(size), detail.value as SizeUnit));
  });
  turn.addEventListener("click", () => resize("Turn collage", turned(inOwnNumbers(editing.choices.size))));
  for (const side of ["width", "height"] as const) {
    const label = side === "width" ? "Width" : "Height";
    joinDrags(fields[side], label);
    // Typed numbers keep their decimals, but a key press moves by a whole one.
    for (const [type, isPressed] of [["keydown", true], ["keyup", false], ["focusout", false]] as const)
      fields[side].addEventListener(type, ({ key }: Partial<KeyboardEvent>) => setStep(fields[side], isPressed && /^(Arrow|Page)/.test(key ?? "")), { capture: true });
    createTypedNumber(fields[side], { maximumFractionDigits: 2, useGrouping: false }, (value) => {
      const before = inOwnNumbers(editing.choices.size);
      const after = withSide(before, side, value);
      const isSame = after.width === before.width && after.height === before.height;
      explained = { size: isSame ? editing.choices.size : after, text: whyNot(before, after, side, value) };
      hint.textContent = explained.text;
      if (!isSame) resize(label, after);
      showNumbers(after);
    });
  }

  function resize(label: string, size: ChosenSize): void {
    const { size: before, texts } = editing.choices;
    editing.change(label, { size, texts: onOtherCanvas(texts, canvasOf(before), canvasOf(size)) });
  }

  function setStep(field: NumberField, isWhole: boolean): void {
    field.step = isWhole ? 1 : 1 / sideLimits[inOwnNumbers(editing.choices.size).unit].steps;
  }

  function showNumbers(size: OwnSize): void {
    for (const side of ["width", "height"] as const) {
      setStep(fields[side], false);
      fields[side].value = null; // The same number alone would leave text that wasn't taken.
      fields[side].value = size[side];
    }
  }

  return {
    show(size) {
      if (size === shown) return;
      shown = size;
      hint.textContent = explained?.size === size ? explained.text : "";
      const own = inOwnNumbers(size);
      if (typeof size !== "string") lastOwn = size;
      const tile = typeof size === "string" ? size : "own";
      if (tiles.value !== tile) tiles.value = tile;
      if (unit.value !== own.unit) unit.value = own.unit;
      showNumbers(own);
      turn.disabled = own.width === own.height;
      const { width, height } = lastOwn ?? own;
      const scale = SHAPE_PX / Math.max(width, height);
      Object.assign(element("own-shape").style, { width: `${width * scale}px`, height: `${height * scale}px` });
    },
  };
}

/** What the limits changed about the number that was typed. */
function whyNot(before: OwnSize, after: OwnSize, side: "width" | "height", value: number): string {
  const { min, max, steps } = sideLimits[after.unit];
  if (value < min || value > max) return `A side can have ${min} to ${max} ${after.unit}.`;
  const other = side === "width" ? "height" : "width";
  if (after[other] === before[other]) return "";
  const shape = `A side can be ${NARROWEST_SHAPE} times as long as the other, not more.`;
  return `${shape} So the ${other} is ${Math.round(after[other] * steps) / steps} ${after.unit} now.`;
}
