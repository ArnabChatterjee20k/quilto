import "@ui-sdk/web/segmented-control";
import type { CanvasSize } from "@quilto/engine";
import { canvasOf, canvasSizes, sheetOf, turnedName } from "./collage-choices.ts";
import type { ChosenSize, CollageChoices } from "./collage-choices.ts";
import type { Editing } from "./editing.ts";
import { inUnit, NARROWEST_SHAPE, sideLimits, turned, unitsFor, withSide } from "./own-size.ts";
import type { OwnSize, SizeUnit } from "./own-size.ts";
import type { JoinDrags } from "./settings.ts";
import { onOtherCanvas } from "./text-fitting.ts";
import { createTypedNumber } from "./typed-number.ts";
import type { NumberField } from "./typed-number.ts";
import { writtenNumber } from "./written-number.ts";

export interface SizeSettings {
  show(choices: CollageChoices): void;
}

/** Where the settings are below the collage, as in style.css. */
const phone = matchMedia("(width < 480px), (width < 600px) and (height > 520px)");

/** Of the longer side of a size on its tile. */
const SHAPE_PX = 40;

/** The Size section. The two numbers are of the size in use, also one from the list. Changing them makes it the person's own. */
export function createSizeSettings(editing: Editing, joinDrags: JoinDrags): SizeSettings {
  const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
  const [tiles, unit] = ["size", "size-unit"].map((id) => element<HTMLElementTagNameMap["ui-segmented-control"]>(id)) as [HTMLElementTagNameMap["ui-segmented-control"], HTMLElementTagNameMap["ui-segmented-control"]];
  const fields = { width: element<NumberField>("size-width"), height: element<NumberField>("size-height") };
  const turn = element<HTMLButtonElement>("turn-size");
  const hint = element("size-hint");
  const sides = element("size-sides");
  const listed = [...tiles.querySelectorAll("ui-segmented-control-item")].filter(({ value }) => value !== "own");
  // On a phone, people look for the shape of their collage first. It moves in the page itself, so that the Tab key follows what is seen.
  const section = element<HTMLDetailsElement>("size-section");
  const usualNext = section.nextElementSibling!;
  const putInPlace = () => {
    const focused = section.contains(document.activeElement) ? (document.activeElement as HTMLElement) : undefined;
    section.parentElement!.insertBefore(section, phone.matches ? section.parentElement!.querySelector("details") : usualNext);
    focused?.focus();
  };
  putInPlace();
  section.addEventListener("toggle", () => section.open && showFields(tiles.value === "own"));
  phone.addEventListener("change", putInPlace);
  /** The person's own size, to come back to after another one. */
  let lastOwn: OwnSize | undefined;
  let shown: ChosenSize | undefined;
  /** What the hint is about. It goes away with the next change to the collage. */
  let explained: CollageChoices | undefined;
  /** The unit that the person looks at this size in. That alone doesn't change the size. */
  let looked: { readonly size: ChosenSize; readonly unit: SizeUnit } | undefined;
  /** Numbers that wait for the other side, so that the collage doesn't become a strip in between. The last one typed comes last. */
  let typed: readonly { readonly side: "width" | "height"; readonly value: number }[] = [];
  /** The size they were typed for. It can be one that isn't shown yet. */
  let typedFor: ChosenSize | undefined;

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
    showFields(name === "own");
    if (name === "own") for (const part of [sides, unit]) part.scrollIntoView({ block: "nearest" }); // The unit is the more important one.
  });
  unit.addEventListener("valuechange", ({ detail }) => {
    looked = { size: editing.choices.size, unit: detail.value as SizeUnit };
    hint.textContent = "";
    showNumbers(asSeen(looked.size));
  });
  turn.addEventListener("click", () => {
    const { size } = editing.choices;
    const after = (typeof size === "string" && turnedName(size)) || turned(inOwnNumbers(size));
    looked = { size: after, unit: asSeen(size).unit };
    resize("Turn collage", after);
  });
  for (const side of ["width", "height"] as const) {
    const label = side === "width" ? "Width" : "Height";
    joinDrags(fields[side], label);
    // Typed numbers keep their decimals, but a key press moves by a whole one.
    for (const [type, isPressed] of [["keydown", true], ["keyup", false], ["focusout", false]] as const)
      fields[side].addEventListener(type, ({ key }: Partial<KeyboardEvent>) => setStep(fields[side], isPressed && /^(Arrow|Page)/.test(key ?? "")), { capture: true });
    createTypedNumber(fields[side], { maximumFractionDigits: 2, useGrouping: false }, () => unitsFor(asSeen(editing.choices.size).unit), (value, isStep) => {
      const { size } = editing.choices;
      typed = [...(typedFor === size ? typed.filter((number) => number.side !== side) : []), { side, value }];
      typedFor = size;
      if (isStep) takeTyped(label);
    }, {
      with: Object.values(fields),
      goOn() {
        const isFirst = side === "width" && !typed.some(({ side }) => side === "height");
        if (isFirst) goToHeight();
        else takeTyped();
        return isFirst;
      },
    });
  }
  // Two cells of a table, beside each other or one above the other.
  fields.width.addEventListener("paste", (event) => {
    const cells = event.clipboardData?.getData("text/plain").trim().split(/\t|\r?\n/) ?? [];
    const [across, down] = cells.map((cell) => writtenNumber(cell, unitsFor(asSeen(editing.choices.size).unit)));
    if (cells.length !== 2 || across === undefined || down === undefined) return;
    event.preventDefault();
    fields.width.removeAttribute("data-typed"); // What was typed there before is gone.
    typed = [{ side: "width", value: across }, { side: "height", value: down }];
    typedFor = editing.choices.size;
    takeTyped();
  });
  sides.addEventListener("keydown", (event) => {
    const isUndo = (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "z";
    if (!isUndo || typed.length === 0 || typedFor !== editing.choices.size) return;
    event.preventDefault();
    const { side } = typed.at(-1)!;
    typed = typed.slice(0, -1);
    fields[side].value = asSeen(editing.choices.size)[side];
  });
  sides.addEventListener("focusout", ({ relatedTarget }) => {
    if (!Object.values(fields).some((field) => field.contains(relatedTarget as Node | null))) takeTyped();
  });

  /** The numbers and their unit. Undo never hides them, because it can be pressed while typing there. */
  function showFields(areUseful: boolean): void {
    sides.toggleAttribute("data-only-turn", !areUseful);
    unit.hidden = !areUseful;
  }

  function goToHeight(): void {
    const input = fields.height.querySelector("input")!;
    input.focus();
    input.select();
  }

  /** Both numbers are one undo step. */
  function takeTyped(label?: string): void {
    if (typed.length === 0) return;
    const before = asSeen(editing.choices.size);
    if (typedFor !== editing.choices.size) { // Undo or a tile was faster.
      typed = [];
      showNumbers(before);
      return;
    }
    const changed = typed.filter(({ side, value }) => value !== before[side]);
    const after = changed.reduce((size, { side, value }) => withSide(size, side, value), before);
    // The same number alone would leave text that wasn't taken.
    for (const { side } of typed) fields[side].value = null;
    typed = [];
    if (after.width !== before.width || after.height !== before.height) {
      resize(label ?? (changed.length > 1 ? "Size" : changed[0]!.side === "width" ? "Width" : "Height"), after);
      shown = undefined; // Before the next frame, Undo can be back at the size that was shown.
    }
    const asked = changed.reduce((size, { side, value }) => ({ ...size, [side]: value }), before);
    hint.textContent = changed.length === 0 ? "" : whyNot(asked, after, changed.at(-1)!.side);
    explained = editing.choices;
    showNumbers(after);
    if (hint.textContent) hint.scrollIntoView({ block: "nearest" });
  }

  function resize(label: string, size: ChosenSize): void {
    const { size: before, texts } = editing.choices;
    editing.change(label, { size, texts: onOtherCanvas(texts, canvasOf(before), canvasOf(size)) });
  }

  function setStep(field: NumberField, isWhole: boolean): void {
    field.step = isWhole ? 1 : 1 / sideLimits[asSeen(editing.choices.size).unit].steps;
  }

  /** Doesn't write a number that is already there: the next one may be typed or selected in that field by now. Text that is half typed stays. */
  function showNumbers(size: OwnSize): void {
    for (const side of ["width", "height"] as const) {
      setStep(fields[side], false);
      if (fields[side].value === size[side]) continue;
      const input = fields[side].querySelector("input")!;
      const { value: text, selectionStart, selectionEnd } = input;
      fields[side].value = size[side]; // Escape brings this one back.
      if (!fields[side].hasAttribute("data-typed")) continue;
      input.value = text;
      input.setSelectionRange(selectionStart, selectionEnd);
    }
  }

  return {
    show(choices) {
      if (choices !== explained) hint.textContent = "";
      const { size } = choices;
      if (size === shown) return;
      shown = size;
      if (size !== typedFor) typed = [];
      const own = asSeen(size);
      if (typeof size !== "string") lastOwn = size;
      const isListed = (name: string | undefined) => listed.some(({ value }) => value === name);
      const other = typeof size === "string" && !isListed(size) ? turnedName(size) : undefined;
      const tile = typeof size === "string" && isListed(size) ? size : isListed(other) ? other! : "own";
      if (tiles.value !== tile) tiles.value = tile;
      if (tile === "own") showFields(true);
      if (unit.value !== own.unit) unit.value = own.unit;
      showNumbers(typed.reduce((numbers, { side, value }) => ({ ...numbers, [side]: value }), own));
      turn.disabled = own.width === own.height;
      showShape(element("own-shape"), tile === "own" ? own : lastOwn ?? own);
      for (const item of listed) {
        const name = item.value === other ? size as string : String(item.value);
        showShape(item.querySelector("i")!, canvasSizes[name]!);
        item.querySelector("span")!.textContent = name.replace(/^(A\d) .*/, "$1");
      }
    },
  };
}

function showShape(shape: HTMLElement, { width, height }: CanvasSize): void {
  const scale = SHAPE_PX / Math.max(width, height);
  Object.assign(shape.style, { width: `${width * scale}px`, height: `${height * scale}px` });
}

/** What the limits changed about the numbers that were asked for. `side` was typed last. */
function whyNot(asked: OwnSize, after: OwnSize, side: "width" | "height"): string {
  const { min, max } = sideLimits[after.unit];
  const other = side === "width" ? "height" : "width";
  const isOutside = (side: number) => side < min || side > max;
  const reasons = isOutside(asked[side]) || isOutside(asked[other]) ? [`A side can have ${min} to ${max} ${after.unit}.`] : [];
  if (after[other] === asked[other]) return reasons.join(" ");
  if (after[other] !== Math.min(max, Math.max(min, asked[other]))) reasons.push(`A side can be ${NARROWEST_SHAPE} times as long as the other, not more.`);
  return [...reasons, `So the ${other} is ${after[other]} ${after.unit} now.`].join(" ");
}
