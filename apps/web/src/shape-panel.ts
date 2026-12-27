import "@ui-sdk/web/segmented-control";
import { areaForPhotos, charactersIn, exampleOf, figuresOf, lettersIn, lettersOf, MOST_LETTERS, needsDrawing, splitLetters } from "@quilto/engine";
import type { ShapeLayout } from "@quilto/engine";
import { collageFrom, insideOf, isByDate, newestShape, shapeIn, withoutDates } from "./collage-choices.ts";
import type { CollageChoices } from "./collage-choices.ts";
import type { ArrowDates } from "./arrow-dates.ts";
import type { Editing } from "./editing.ts";
import type { OtherCanvas } from "./other-canvas.ts";
import { setText } from "./set-text.ts";
import { ignoreSecondTap } from "./second-tap.ts";
import { sightOf } from "./settings.ts";
import { isTyping } from "./text-panel.ts";
import { drawingNow, drawingOf, forgetAsked } from "./word-drawings.ts";
import { isShown } from "./shown.ts";

/** With fewer photos for each heart, star or letter, it is hard to tell what they form. */
const PHOTOS_FOR_EACH = 5;
/** A star or letters have narrow parts, where fewer photos become strips of faces. */
const LEAST_WHERE_NARROW = 10;
/** From this part of the space for photos on that stays empty, another size is offered. */
const MUCH_EMPTY = 1 / 3;
/** That much more of it must be filled then. */
const CLEARLY_MORE = 0.15;

const GETTING_READY = "Getting these letters ready …";
const LONG_WAIT_MS = 400;
const NOT_LOADED = "These letters couldn’t be loaded. Check the connection, and write them again.";
const ALL_THAT_WORK = "Numbers, letters, Hindi, Bengali, & and ♥";

/** From how many photos on a shape looks good. */
export function photosFor(shape: ShapeLayout): number {
  const figures = shape.form === "letters" ? splitLetters(lettersOf(shape)).length : 1;
  return Math.max(shape.form === "letters" || shape.form === "star" ? LEAST_WHERE_NARROW : 0, figures * PHOTOS_FOR_EACH);
}

/** What to say when there are fewer. */
export function noteForFew({ layout }: Pick<CollageChoices, "layout">, photoCount: number): string | undefined {
  if (layout.kind !== "shape" || photoCount === 0 || photoCount >= photosFor(layout)) return undefined;
  return `${layout.form === "letters" ? `“${lettersOf(layout)}”` : `A${layout.form === "arrow" ? "n" : ""} ${layout.form}`} looks best with ${photosFor(layout)} photos or more.`;
}

/** What photos form together, in the Layout section. */
export interface ShapePanel {
  show(choices: CollageChoices, photoCount: number): void;
  /** Opens the field for a number or letters, while photos form some. */
  write(): void;
}

/** The controls can't tell, see `noteShape`. */
let last: ShapeLayout = { kind: "shape", form: "heart", isTall: true };
let lastWords: Pick<ShapeLayout, "words" | "drawn"> = {};

/** Call it with every change. */
export function noteShape({ layout }: Pick<CollageChoices, "layout">): void {
  if (layout.kind !== "shape") return;
  const { order, rowsFor, ...shape } = layout;
  last = shape;
  if (layout.words !== undefined) lastWords = { words: layout.words, drawn: layout.drawn };
}

/** As it was the last time. */
export const shapeToStart = (): ShapeLayout => ({ ...last, ...newestShape(last.form) });

/** Letters that come with a preset say what the person wrote before, if anything. */
export function withOwnLetters(choices: CollageChoices): CollageChoices {
  const { layout } = choices;
  return layout.kind === "shape" && layout.form === "letters" && layout.words === undefined && lastWords.words ? { ...choices, layout: { ...layout, ...lastWords } } : choices;
}

/** How much of the space for photos lies in the box around all figures. */
export function filledByShape(choices: CollageChoices, photoCount: number): number {
  const collage = collageFrom(choices, photoCount);
  const [area, boxes] = [areaForPhotos(collage), (figuresOf(collage) ?? []).map(({ box }) => box)];
  if (boxes.length === 0) return 1;
  const [left, right] = [Math.min(...boxes.map(({ x }) => x)), Math.max(...boxes.map(({ x, width }) => x + width))];
  return ((right - left) * (Math.max(...boxes.map(({ y, height }) => y + height)) - Math.min(...boxes.map(({ y }) => y)))) / (area.width * area.height);
}

export function createShapePanel(editing: Editing, otherCanvas: OtherCanvas, arrowDates: ArrowDates): ShapePanel {
  const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
  const [panel, writing, note, few, offer] = [element("shape"), element("shape-writing"), element("shape-note"), element("shape-few"), element("shape-offer")];
  const form = element<HTMLElementTagNameMap["ui-segmented-control"]>("shape-form");
  const field = element<HTMLInputElement>("shape-words");
  /** Beside the presets. While somebody writes there, the same field is in it. */
  const beside = element("own-letters"), changeButton = element<HTMLButtonElement>("change-letters");
  const [byDate, byDateRow, noDates] = [element<HTMLElementTagNameMap["ui-checkbox"]>("by-date"), element("by-date-row"), element("no-dates")];
  byDate.addEventListener("checkedchange", ({ detail }) => {
    const shape = shapeIn(editing.choices);
    if (shape && isByDate(editing.choices) !== (detail.value === true)) editing.change("By date", { layout: detail.value === true ? { ...shape, byDate: "due" } : withoutDates(shape) });
  });
  /** What to say about something typed that has no drawing, until the field is left. */
  let leftOut = "";

  const change = (label: string, changed: Partial<ShapeLayout>) => {
    const shape = shapeIn(editing.choices);
    if (shape) editing.change(label, { layout: { ...shape, ...changed } });
  };
  form.addEventListener("valuechange", ({ detail }) => {
    const chosen = detail.value as ShapeLayout["form"];
    change("Shape", { form: chosen, isTall: undefined, isNeat: undefined, ...newestShape(chosen), words: undefined, drawn: undefined, ...(chosen === "letters" && lastWords) });
    if (chosen !== "letters") return;
    // A phone's keyboard would hide the shape that was just chosen.
    setTimeout(() => (matchMedia("(hover: hover)").matches ? field.focus() : writing.scrollIntoView({ block: "nearest" })));
  });

  /** Written, but still being drawn from a font. Until then the former letters stay. */
  let underway: string | undefined;

  function write(written: string): void {
    const words = charactersIn(written).join("");
    const characters = splitLetters(written.replace(/[\s\ufe0f]/g, "")), known = characters.map((character) => charactersIn(character).join(""));
    const accented = characters.find((character) => /^[A-Z]\p{M}+$/u.test(character.toUpperCase().normalize("NFD")) && lettersIn(character) !== character.toUpperCase());
    const missing = characters.find((character, i) => known[i] === "" && /\p{L}/u.test(character));
    if (leftOut === NOT_LOADED) leftOut = "";
    leftOut = missing ? `“${missing}” can’t be drawn yet. ${ALL_THAT_WORK} can.`
      : known.join("") !== words || known.includes("") ? `Up to ${MOST_LETTERS} letters (A to Z, É, Ü …, Hindi, Bengali), digits, & and ♥ can be drawn.`
      : accented ? `${accented.toUpperCase()} becomes ${lettersIn(accented)}: it can’t have this accent yet.` : leftOut;
    const said = leftOut, shape = shapeIn(editing.choices);
    underway = undefined;
    forgetAsked();
    if (words !== (shape?.words ?? "")) {
      const drawn = drawingNow(words);
      if (needsDrawing(words) && !drawn) void draw(words);
      else take(words, drawn);
    }
    leftOut = said; // The change showed other letters than those in the field, which ends the note.
    showWritten(words);
  }
  function take(words: string, drawn: ShapeLayout["drawn"]): void {
    const { gesture } = editing.history;
    const isInUse = document.activeElement === field;
    const label = gesture && isTyping(gesture.label) ? gesture.label : "Edit letters";
    if (gesture?.label !== label && isInUse) editing.startDrag(label);
    change(label, { words, drawn, ...newestShape("letters") });
  }
  async function draw(words: string): Promise<void> {
    underway = words;
    const before = shapeIn(editing.choices)?.words;
    const waiting = setTimeout(() => {
      if (underway !== words || leftOut) return;
      note.textContent = GETTING_READY;
      note.hidden = false;
    }, LONG_WAIT_MS);
    try {
      const drawn = await drawingOf(words);
      if (underway !== words || !drawn) return;
      const shape = shapeIn(editing.choices);
      underway = undefined;
      // Undone or changed meanwhile.
      if (shape?.form === "letters" && shape.words === before) {
        const said = leftOut;
        take(words, drawn);
        leftOut = said;
      }
    } catch {
      if (underway !== words) return;
      underway = undefined;
      leftOut = NOT_LOADED;
    } finally {
      clearTimeout(waiting);
    }
    showWritten(shapeIn(editing.choices)?.words ?? "");
  }
  const showWritten = (words: string) => {
    if (field.value !== words && underway === undefined) field.value = words;
    note.textContent = leftOut || (beside.contains(writing) ? ALL_THAT_WORK : words === "" ? `“${field.placeholder}” is an example. ${ALL_THAT_WORK} all work.` : "");
    note.toggleAttribute("data-left-out", leftOut !== "");
    note.hidden = note.textContent === "";
  };
  field.addEventListener("input", (event) => {
    if (!(event as InputEvent).isComposing) write(field.value);
  });
  field.addEventListener("compositionend", () => write(field.value));
  field.addEventListener("blur", () => {
    leftOut = "";
    if (editing.history.gesture && isTyping(editing.history.gesture.label)) editing.endDrag();
  });
  field.addEventListener("keydown", (event) => {
    if (!["Enter", "Escape"].includes(event.key) || event.isComposing) return;
    event.preventDefault();
    const isBeside = beside.contains(writing);
    field.blur();
    if (isBeside) changeButton.focus({ preventScroll: true });
  });
  function openField(): void {
    if (!beside.contains(writing) && !isInSight(field)) {
      ignoreSecondTap(); // It would fall on the heart, which comes to this place.
      beside.append(writing);
      changeButton.hidden = true;
    }
    showWritten(shapeIn(editing.choices)?.words ?? "");
    field.focus({ preventScroll: true });
    field.select();
  }
  changeButton.addEventListener("click", openField);
  let isPressed = false;
  addEventListener("pointerdown", () => (isPressed = true), { capture: true, passive: true });
  for (const type of ["pointerup", "pointercancel"]) addEventListener(type, () => (isPressed = false), { capture: true, passive: true });
  writing.addEventListener("focusout", ({ relatedTarget }) => {
    if (writing.contains(relatedTarget as Node | null)) return;
    if (!isPressed) return putBack();
    // The row gets shorter. What is pressed stays under the pointer until it is let go, so that it gets the click.
    const release = new AbortController();
    for (const type of ["pointerup", "pointercancel"]) addEventListener(type, () => {
      release.abort();
      setTimeout(() => !writing.contains(document.activeElement) && putBack());
    }, { signal: release.signal, passive: true });
  });
  /** On a wide screen the settings are beside the presets, and often show it. */
  function isInSight(part: HTMLElement): boolean {
    const [{ top, bottom }, around] = [part.getBoundingClientRect(), sightOf(part)];
    return isShown(part) && top >= around.top && bottom <= around.bottom;
  }
  function putBack(): void {
    const inUse = document.activeElement;
    if (beside.contains(writing) && writing.contains(inUse)) (inUse as HTMLElement).blur(); // Comes back here. Moved while in use, it would do so in the middle of the move.
    if (!beside.contains(writing)) return;
    changeButton.hidden = false;
    panel.insertBefore(writing, few);
    showWritten(shapeIn(editing.choices)?.words ?? "");
  }
  const heart = element<HTMLButtonElement>("add-heart");
  heart.addEventListener("pointerdown", (event) => event.preventDefault()); // The field stays in use, and the keyboard open.
  heart.addEventListener("click", () => {
    const [start, end] = [field.selectionStart ?? field.value.length, field.selectionEnd ?? field.value.length];
    const isInUse = document.activeElement === field;
    write(`${field.value.slice(0, isInUse ? start : undefined)}♥${isInUse ? field.value.slice(end) : ""}`);
    if (isInUse) field.setSelectionRange(start + 1, start + 1);
    else editing.endDrag();
  });

  offer.querySelector("button")!.addEventListener("click", () => {
    editing.change("Size", { size: "Square", ...otherCanvas.move(editing.choices, "Square") });
    form.querySelector<HTMLElement>("[role=radio][aria-checked=true], input:checked")?.focus(); // This button goes away.
  });

  return {
    write: openField,
    show(choices, photoCount) {
      const shape = shapeIn(choices);
      panel.hidden = shape === undefined;
      const isNew = beside.hidden && shape?.form === "letters";
      beside.hidden = shape?.form !== "letters";
      // The row has just got shorter.
      if (isNew) requestAnimationFrame(() => document.querySelector("#preset-strip [data-checked]")?.scrollIntoView({ inline: "nearest", block: "nearest" }));
      if (beside.hidden) putBack();
      if (!shape) return;
      if (form.value !== shape.form) form.value = shape.form;
      byDateRow.hidden = shape.form !== "arrow";
      if (byDate.checked !== isByDate(choices)) byDate.checked = isByDate(choices);
      noDates.hidden = !isByDate(choices) || photoCount < 2 || !arrowDates.hasNone(choices);
      const words = shape.words ?? "";
      const [says, written] = changeButton.children as unknown as [HTMLElement, HTMLElement];
      setText(says, words ? "Change " : "Your number or letters");
      setText(written, words);
      written.hidden = words === "";
      field.placeholder = exampleOf(shape);
      writing.hidden = shape.form !== "letters";
      if (words !== field.value && underway === undefined) leftOut = "";
      showWritten(words);
      heart.disabled = splitLetters(underway ?? words).length >= MOST_LETTERS;
      const said = noteForFew(choices, photoCount);
      few.hidden = !said;
      if (said) few.textContent = said;
      const { width, height } = insideOf(choices);
      const filled = width === height ? 1 : filledByShape(choices, photoCount);
      offer.hidden = 1 - filled < MUCH_EMPTY || filledByShape({ ...choices, size: "Square" }, photoCount) < filled + CLEARLY_MORE;
    },
  };
}
