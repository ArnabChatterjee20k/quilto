import "@ui-sdk/web/segmented-control";
import type { CanvasSize } from "@quilto/engine";
import { canvasOf, inOwnNumbers, layoutAnew, otherMeasures, sheetOf, turnedName, turnedSize } from "./collage-choices.ts";
import type { ChosenSize, CollageChoices } from "./collage-choices.ts";
import type { Editing } from "./editing.ts";
import { inUnit, NARROWEST_SHAPE, sideLimits, unitsFor, withSide } from "./own-size.ts";
import type { OwnSize, SizeUnit } from "./own-size.ts";
import type { OtherCanvas } from "./other-canvas.ts";
import { onOpenOrClose } from "./section-opening.ts";
import { setText } from "./set-text.ts";
import { afterLayout, showBelow } from "./settings.ts";
import type { JoinDrags } from "./settings.ts";
import { createTypedNumber } from "./typed-number.ts";
import type { NumberField } from "./typed-number.ts";
import { writtenNumber } from "./written-number.ts";

/** The last one typed comes last. */
type TypedNumbers = readonly { readonly side: "width" | "height"; readonly value: number }[];

export interface SizeSettings {
  show(choices: CollageChoices): void;
}

/** Where the settings are below the collage, as in style.css. */
export const phone = matchMedia("(width < 480px), (width < 880px) and (height > 520px)");

/** Of the longer side of a size on its tile. */
const SHAPE_PX = 40;

/** The Size section. The two numbers are of the size in use, also one from the list. Changing them makes it the person's own. */
export function createSizeSettings(editing: Editing, joinDrags: JoinDrags, otherCanvas: OtherCanvas, onResize: () => void): SizeSettings {
  const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
  const [tiles, unit] = ["size", "size-unit"].map((id) => element<HTMLElementTagNameMap["ui-segmented-control"]>(id)) as [HTMLElementTagNameMap["ui-segmented-control"], HTMLElementTagNameMap["ui-segmented-control"]];
  const fields = { width: element<NumberField>("size-width"), height: element<NumberField>("size-height") };
  const turn = element<HTMLButtonElement>("turn-size");
  const hint = element("size-hint");
  const sides = element("size-sides");
  const listed = [...tiles.querySelectorAll("ui-segmented-control-item")].filter(({ value }) => value !== "own");
  // On a phone, people look for pages and the shape of their collage first, and Adjust stays in sight below it. They move in the page itself, so that the Tab key follows what is seen.
  const section = element<HTMLDetailsElement>("size-section");
  const [layoutSection, adjustSection, pagesSection] = [element("layout-section"), element("adjust-section"), element("pages-section")];
  const usualNext = adjustSection.nextElementSibling!;
  const putInPlace = () => {
    const those = [pagesSection, element("carousel-section"), section, adjustSection];
    // What moves loses the focus, and a number that is being typed. So where one of them is in use, the other part moves.
    if (!those.some((one) => one.contains(document.activeElement))) for (const one of those) one.parentElement!.insertBefore(one, phone.matches ? layoutSection : usualNext);
    else if (phone.matches) adjustSection.after(layoutSection);
    else pagesSection.before(layoutSection);
  };
  putInPlace();
  onOpenOrClose(section, () => section.open && showFields(tiles.value === "own"));
  phone.addEventListener("change", putInPlace);
  /** The person's own size, to come back to after another one. */
  let lastOwn: OwnSize | undefined;
  let shown: ChosenSize | undefined;
  /** What the hint is about. It goes away with the next change to the collage. */
  let explained: CollageChoices | undefined;
  /** The unit that the person looks at this size in. That alone doesn't change the size. */
  let looked: { readonly size: ChosenSize; readonly unit: SizeUnit } | undefined;
  /** Numbers that wait for the other side, so that the collage doesn't become a strip in between. The last one typed comes last. */
  let typed: TypedNumbers = [];
  /** The numbers that were typed last, and the size before them, until something else changes. Who then chooses another unit meant them in that one. */
  let justTyped: { readonly numbers: TypedNumbers; readonly before: ChosenSize; readonly choices: CollageChoices } | undefined;
  /** The size they were typed for. It can be one that isn't shown yet. */
  let typedFor: ChosenSize | undefined;

  /** In the numbers that the fields show. */
  const asSeen = (size: ChosenSize) => {
    const own = inOwnNumbers(size);
    return looked?.size === size && looked.unit !== own.unit ? inUnit(canvasOf(size), sheetOf(size), looked.unit) : own;
  };

  tiles.addEventListener("valuechange", ({ detail }) => {
    const name = String(detail.value);
    const { size } = editing.choices;
    const isSideways = isWide(size) && sheetOf(name) !== undefined;
    const after = name === "own" ? lastOwn ?? inOwnNumbers(size) : isSideways ? turnedSize(name) : name; // A print stays as wide or upright as the collage is.
    if (after !== lastOwn && typeof after !== "string") looked = { size: after, unit: asSeen(size).unit };
    resize("Size", after);
    showFields(name === "own");
    if (name !== "own") afterLayout(() => turn.parentElement === sides || showBelow(turn.previousElementSibling!, turn));
    if (name === "own") putTurn(undefined); // It makes the fields taller, so before they are scrolled to.
    if (name === "own") for (const part of [sides, unit]) part.scrollIntoView({ block: "nearest" }); // The unit is the more important one.
  });
  unit.addEventListener("valuechange", ({ detail }) => {
    const chosen = detail.value as SizeUnit;
    if (justTyped?.choices === editing.choices && fits(justTyped.numbers, chosen)) {
      const { numbers, before } = justTyped;
      resizeTo(numbers, inUnit(canvasOf(before), sheetOf(before), chosen), "Size", inOwnNumbers(editing.choices.size));
      justTyped = { numbers, before, choices: editing.choices };
      return;
    }
    looked = { size: editing.choices.size, unit: chosen };
    hint.textContent = "";
    showNumbers(asSeen(looked.size));
  });
  turn.addEventListener("click", () => {
    const { size } = editing.choices;
    const after = turnedSize(size);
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
      if (!isStep) return;
      takeTyped(label);
      showHint();
    }, {
      with: Object.values(fields),
      goOn() {
        const isFirst = side === "width" && !typed.some(({ side }) => side === "height");
        if (isFirst) goToHeight();
        else {
          takeTyped();
          showHint();
        }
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
    if (Object.values(fields).some((field) => field.contains(relatedTarget as Node | null))) return;
    takeTyped();
    if (relatedTarget && !(relatedTarget as Element).matches(":active")) showHint();
    else addEventListener("click", showHint, { once: true }); // What is being pressed must not move away before.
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

  function showHint(): void {
    if (hint.textContent) hint.scrollIntoView({ block: "nearest" });
  }

  /** Both numbers are one undo step. */
  function takeTyped(label?: string): void {
    if (typed.length === 0) return;
    const { size } = editing.choices;
    const before = asSeen(size);
    if (typedFor !== size) { // Undo or a tile was faster.
      typed = [];
      showNumbers(before);
      return;
    }
    const numbers = typed;
    // The same number alone would leave text that wasn't taken.
    for (const { side } of numbers) fields[side].value = null;
    typed = [];
    resizeTo(numbers, before, label);
    justTyped = label ? undefined : { numbers, before: size, choices: editing.choices };
  }

  /** `before` with these numbers, as far as the limits allow, and why not where they don't. `now` is the size in use, if that is another one. */
  function resizeTo(numbers: TypedNumbers, before: OwnSize, label?: string, now = before): void {
    const changed = numbers.filter(({ side, value }) => value !== before[side]);
    const after = changed.reduce((size, { side, value }) => withSide(size, side, value), before);
    if (after.width !== now.width || after.height !== now.height || after.unit !== now.unit) {
      resize(label ?? (changed.length > 1 ? "Size" : changed[0]!.side === "width" ? "Width" : "Height"), after);
      shown = undefined; // Before the next frame, Undo can be back at the size that was shown.
    }
    const { steps } = sideLimits[before.unit];
    // A step from a number outside the limits, as a poster can have in pixels, leads to the limit itself.
    const askedFor = ({ side, value }: TypedNumbers[number]) => (label && now === before && !fits([{ side, value: before[side] }], before.unit) ? before[side] : Math.round(value * steps) / steps);
    const asked = changed.reduce((size, number) => ({ ...size, [number.side]: askedFor(number) }), before);
    if (changed.length > 0) hint.textContent = whyNot(asked, after, changed);
    else if (!label) hint.textContent = ""; // The end of a key press gives the same number again.
    explained = editing.choices;
    showNumbers(after);
  }

  function resize(label: string, size: ChosenSize): void {
    editing.change(label, { size, layout: layoutAnew(editing.choices), ...otherCanvas.move(editing.choices, size) });
    onResize();
  }

  /** Beside this print, where it isn't missed. For the others it is below all of them, where it stays when another tile is the turned one. */
  function putTurn(print: HTMLElement | undefined): void {
    const isThere = print ? print.nextElementSibling === turn : turn.parentElement === sides;
    if (isThere) return;
    const hadFocus = turn === document.activeElement;
    if (print) print.after(turn);
    else sides.append(turn);
    if (hadFocus) turn.focus();
  }

  function setStep(field: NumberField, isWhole: boolean): void {
    field.step = isWhole ? 1 : 0.01; // Also in pixels: 29.7 can be meant in cm, which is chosen after it.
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
      turn.textContent = own.width < own.height ? "Turn sideways" : "Turn upright";
      putTurn(typeof size === "string" && sheetOf(size) ? listed.find(({ value }) => value === tile) : undefined);
      showShape(element("own-shape"), tile === "own" ? own : lastOwn ?? own);
      for (const item of listed) {
        const name = item.value === other ? size as string : String(item.value);
        const [shape, isPrint] = [item.querySelector("i")!, sheetOf(name) !== undefined];
        showShape(shape, canvasOf(name !== size && isWide(size) && isPrint ? turnedSize(name) : name));
        // It turns with the collage. Its tile stays as high, so that nothing below moves.
        if (isPrint) shape.style.marginBlock = `${(SHAPE_PX - parseFloat(shape.style.height)) / 2}px`;
        setText(item.querySelector("span")!, name.replace(/^(A\d) .*/, "$1"));
        const measures = item.querySelector("small");
        if (measures) setText(measures, otherMeasures[name] ?? "");
      }
    },
  };
}

function isWide(size: ChosenSize): boolean {
  const { width, height } = canvasOf(size);
  return width > height;
}

function showShape(shape: HTMLElement, { width, height }: CanvasSize): void {
  const scale = SHAPE_PX / Math.max(width, height);
  Object.assign(shape.style, { width: `${width * scale}px`, height: `${height * scale}px` });
}

/** Whether these numbers can be meant in this unit. */
function fits(numbers: TypedNumbers, unit: SizeUnit): boolean {
  const { min, max } = sideLimits[unit];
  return numbers.every(({ value }) => value >= min && value <= max);
}

/** What the limits changed about the numbers that were asked for. */
function whyNot(asked: OwnSize, after: OwnSize, typed: TypedNumbers): string {
  const { side } = typed.at(-1)!;
  const { min, max } = sideLimits[after.unit];
  const other = side === "width" ? "height" : "width";
  const isOutside = (side: number) => side < min || side > max;
  const reasons = isOutside(asked[side]) || isOutside(asked[other]) ? [`A side can have ${min} to ${max} ${after.unit}.`] : [];
  // Numbers of a sheet of paper, typed as pixels.
  const isInCm = after.unit === "px" && typed.some(({ value }) => value < min) && fits(typed, "cm");
  const inCm = isInCm ? [`For ${(["width", "height"] as const).flatMap((side) => typed.find((number) => number.side === side)?.value ?? []).join(" × ")} cm, choose cm.`] : [];
  if (after[other] === asked[other]) return [...reasons, ...inCm].join(" ");
  if (after[other] !== Math.min(max, Math.max(min, asked[other]))) reasons.push(`A side can be ${NARROWEST_SHAPE} times as long as the other, not more.`);
  const now = isOutside(asked[side]) && isOutside(asked[other]) ? `So the width is ${after.width} and the height ${after.height} ${after.unit} now.` : `So the ${other} is ${after[other]} ${after.unit} now.`;
  return [...reasons, now, ...inCm].join(" ");
}
