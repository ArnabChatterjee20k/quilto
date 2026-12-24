import "@ui-sdk/web/segmented-control";
import { canvasOf, sheetOf } from "./collage-choices.ts";
import type { ChosenSize, CollageChoices } from "./collage-choices.ts";
import type { Editing } from "./editing.ts";
import { inUnit, NARROWEST_SHAPE, sideLimits, turned, unitsFor, withSide } from "./own-size.ts";
import type { OwnSize, SizeUnit } from "./own-size.ts";
import type { JoinDrags } from "./settings.ts";
import { onOtherCanvas } from "./text-fitting.ts";
import { createTypedNumber } from "./typed-number.ts";
import type { NumberField } from "./typed-number.ts";

export interface SizeSettings {
  show(choices: CollageChoices): void;
}

/** Where the settings are below the collage, as in style.css. */
const phone = matchMedia("(width < 480px), (width < 600px) and (height > 520px)");

/** Of the longer side of "Your own" on its tile. */
const SHAPE_PX = 40;

/** The Size section. The two numbers are of the size in use, also one from the list. Changing them makes it the person's own. */
export function createSizeSettings(editing: Editing, joinDrags: JoinDrags): SizeSettings {
  const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
  const [tiles, unit] = ["size", "size-unit"].map((id) => element<HTMLElementTagNameMap["ui-segmented-control"]>(id)) as [HTMLElementTagNameMap["ui-segmented-control"], HTMLElementTagNameMap["ui-segmented-control"]];
  const fields = { width: element<NumberField>("size-width"), height: element<NumberField>("size-height") };
  const turn = element<HTMLButtonElement>("turn-size");
  const hint = element("size-hint");
  // On a phone, people look for the shape of their collage first. It moves in the page itself, so that the Tab key follows what is seen.
  const section = element("size-section");
  const usualNext = section.nextElementSibling!;
  const putInPlace = () => {
    const focused = section.contains(document.activeElement) ? (document.activeElement as HTMLElement) : undefined;
    section.parentElement!.insertBefore(section, phone.matches ? section.parentElement!.querySelector("details") : usualNext);
    focused?.focus();
  };
  putInPlace();
  phone.addEventListener("change", putInPlace);
  /** The person's own size, to come back to after another one. */
  let lastOwn: OwnSize | undefined;
  let shown: ChosenSize | undefined;
  /** What the hint is about. It goes away with the next change to the collage. */
  let explained: CollageChoices | undefined;
  /** The unit that the person looks at this size in. That alone doesn't change the size. */
  let looked: { readonly size: ChosenSize; readonly unit: SizeUnit } | undefined;

  const inOwnNumbers = (size: ChosenSize) => (typeof size === "string" ? inUnit(canvasOf(size), sheetOf(size), sheetOf(size) ? "cm" : "px") : size);
  /** In the numbers that the fields show. */
  const asSeen = (size: ChosenSize) => {
    const own = inOwnNumbers(size);
    return looked?.size === size && looked.unit !== own.unit ? inUnit(canvasOf(size), sheetOf(size), looked.unit) : own;
  };

  tiles.addEventListener("valuechange", ({ detail }) => {
    const name = String(detail.value);
    const { size } = editing.choices;
    const after = name === "own" ? lastOwn ?? inOwnNumbers(size) : name;
    if (after !== lastOwn && typeof after !== "string") looked = { size: after, unit: asSeen(size).unit };
    resize("Size", after);
    if (name === "own") element("size-sides").scrollIntoView({ block: "nearest" });
  });
  unit.addEventListener("valuechange", ({ detail }) => {
    looked = { size: editing.choices.size, unit: detail.value as SizeUnit };
    hint.textContent = "";
    showNumbers(asSeen(looked.size));
  });
  turn.addEventListener("click", () => {
    const { size } = editing.choices;
    const after = turned(inOwnNumbers(size));
    looked = { size: after, unit: asSeen(size).unit };
    resize("Turn collage", after);
  });
  for (const side of ["width", "height"] as const) {
    const label = side === "width" ? "Width" : "Height";
    joinDrags(fields[side], label);
    // Typed numbers keep their decimals, but a key press moves by a whole one.
    for (const [type, isPressed] of [["keydown", true], ["keyup", false], ["focusout", false]] as const)
      fields[side].addEventListener(type, ({ key }: Partial<KeyboardEvent>) => setStep(fields[side], isPressed && /^(Arrow|Page)/.test(key ?? "")), { capture: true });
    createTypedNumber(fields[side], { maximumFractionDigits: 2, useGrouping: false }, () => unitsFor(asSeen(editing.choices.size).unit), (value) => {
      const before = asSeen(editing.choices.size);
      const after = value === before[side] ? before : withSide(before, side, value);
      const isSame = after.width === before.width && after.height === before.height;
      if (!isSame) resize(label, after);
      hint.textContent = whyNot(before, after, side, value);
      explained = editing.choices;
      fields[side].value = null; // The same number alone would leave text that wasn't taken.
      showNumbers(after);
    });
  }

  function resize(label: string, size: ChosenSize): void {
    const { size: before, texts } = editing.choices;
    editing.change(label, { size, texts: onOtherCanvas(texts, canvasOf(before), canvasOf(size)) });
  }

  function setStep(field: NumberField, isWhole: boolean): void {
    field.step = isWhole ? 1 : 1 / sideLimits[asSeen(editing.choices.size).unit].steps;
  }

  /** Doesn't write a number that is already there: the next one may be typed or selected in that field by now. */
  function showNumbers(size: OwnSize): void {
    for (const side of ["width", "height"] as const) {
      setStep(fields[side], false);
      if (fields[side].value !== size[side]) fields[side].value = size[side];
    }
  }

  return {
    show(choices) {
      if (choices !== explained) hint.textContent = "";
      const { size } = choices;
      if (size === shown) return;
      shown = size;
      const own = asSeen(size);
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
  if (value === before[side]) return "";
  const { min, max } = sideLimits[after.unit];
  const other = side === "width" ? "height" : "width";
  const isOutside = (side: number) => side < min || side > max;
  const reasons = isOutside(value) || isOutside(before[other]) ? [`A side can have ${min} to ${max} ${after.unit}.`] : [];
  if (after[other] === before[other]) return reasons.join(" ");
  if (!isOutside(before[other])) reasons.push(`A side can be ${NARROWEST_SHAPE} times as long as the other, not more.`);
  return [...reasons, `So the ${other} is ${after[other]} ${after.unit} now.`].join(" ");
}
