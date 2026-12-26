import "@ui-sdk/web/segmented-control";
import { changeText, isSame, maxUndoSteps, textFonts, textLimits } from "@quilto/engine";
import type { CanvasSize, CollageText, EditStep, PhotoColor, TextAlign, TextBacking, TextFont } from "@quilto/engine";
import { colorOf, contrast, hexOf, READABLE_CONTRAST } from "./background-choices.ts";
import { writeOnButton } from "./button-words.ts";
import { textsOf } from "./collage-choices.ts";
import type { CollageChoices } from "./collage-choices.ts";
import { createColorSwatches } from "./color-swatches.ts";
import type { Editing } from "./editing.ts";
import { createPileButtons } from "./pile-buttons.ts";
import { onOpenOrClose } from "./section-opening.ts";
import { showWithin, slider, summarize } from "./settings.ts";
import type { JoinDrags } from "./settings.ts";
import { SHADOW_OPACITY, textFit } from "./text-drawing.ts";
import { fitOnScreen, onCanvas, withFirstWords, withFont, withSize, withWords } from "./text-fitting.ts";
import { createTextLookRow } from "./text-look-row.ts";
import { hasChosenColor, lookNameOf, lookOn } from "./text-looks.ts";
import type { TextLookName } from "./text-looks.ts";
import { fontShapes, hasTextFonts, isFontMissing, loadedFileCount, loadTextFonts } from "./text-fonts.ts";
import type { TextPicking } from "./text-picking.ts";
import { forgetEarlyRooms, isTooSmallToRead } from "./title-strip.ts";
import { asUnmovedAs } from "./unmoved-texts.ts";

const numbers = new Intl.NumberFormat("en");

const plainColors: readonly (readonly [name: string, hex: string])[] = [
  ["White", "#ffffff"], ["Ink", "#1b1b1c"], ["Red", "#d2402f"], ["Yellow", "#ffd23f"], ["Pink", "#f39ab3"],
];

const LETTERS_ON_BUTTONS = "Aa";

export interface TextPanel {
  /** Puts the picked text in the controls, or lists the texts there are. */
  show(): void;
  /** Goes to the field for the words of the picked text. Phones only open their keyboard during a tap, so call it right then. */
  /** With the words selected if what is typed comes `instead` of them. */
  startTyping(instead: boolean): void;
  stopTyping(): void;
  /**
   * Makes room for another undo step while someone types: what was typed so far becomes its own, and the field stays in use.
   * Returns false when nothing can come between now, as in a drag or while the field is empty.
   */
  pauseTyping(): boolean;
  /** These come from an earlier visit, in which a font can have been missing. */
  noteOpened(texts: readonly CollageText[]): void;
  /** The step that waits for a font, if that is the last thing that the person did, so that is what Undo takes back. */
  readonly awaited: "Font" | "Text look" | undefined;
  /** Takes that back, or returns false when a step is what Undo takes back. */
  giveUpLastFont(): boolean;
  /** For Undo and Redo: a font that comes after them would be a new step, and leave nothing to redo. */
  giveUpFonts(): void;
}

/** The text section: typing in a field, which is safer on a phone than typing on the collage, and what the text looks like. */
export function createTextPanel(
  editing: Editing, texts: TextPicking, joinDrags: JoinDrags, canvasSize: () => CanvasSize, photoColors: () => readonly PhotoColor[], showPanel: (name: string) => void,
  withPlacesFrom: (before: CollageChoices, after: CollageChoices) => CollageChoices, onAwaitedFont: () => void,
): TextPanel {
  const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
  const section = element("text-section") as HTMLDetailsElement;
  const words = element<HTMLTextAreaElement>("text-words");
  const controls = element("text-controls");
  const list = element("text-list");
  const addButton = element<HTMLButtonElement>("add-text");
  const addTitleButton = element<HTMLButtonElement>("add-title");
  const titlePlace = element<SegmentedControl>("title-place");
  const colorPart = element<SegmentedControl>("text-color-part");
  const [font, backing, align] = ["text-font", "text-backing", "text-align"].map((id) => element<SegmentedControl>(id)) as [SegmentedControl, SegmentedControl, SegmentedControl];
  const [size, angle] = [slider("text-size"), slider("text-angle")];
  const smallestSize = size.min!;
  const smallNote = element("small-text-note");
  const pile = element("text-pile");
  const isBesidePicked = ({ titleAt }: CollageText) => titleAt === texts.picked!.titleAt;
  /** Beside the photos it is the order from top to bottom, among the texts at the same edge. */
  const showPile = createPileButtons(pile, () => {
    const { picked } = texts;
    return { pile: picked?.titleAt ? editing.choices.texts.filter(isBesidePicked) : editing.choices.texts, picked };
  }, (moved, to) => {
    if (!texts.picked!.titleAt) return editing.change(`Text to the ${to}`, { texts: moved });
    const next = moved.values();
    editing.change("Move text", { texts: editing.choices.texts.map((text) => (isBesidePicked(text) ? next.next().value! : text)) });
  });
  let shownText: CollageText | undefined;
  let shownChoices: CollageChoices | undefined;
  /** The text as it was before typing or a drag of a slider, and what it became. */
  let start: { readonly label: string; readonly text: CollageText; made: CollageText; hasGone?: boolean } | undefined;
  /** What was fitted to the device's font because ours wasn't there yet, and how to do that again. */
  let fittedEarly: readonly { readonly before: CollageText; readonly made: CollageText; readonly chosenSize: number; again(): CollageText }[] = [];

  // For the buttons, and before a text is added. If it fails, they show the device's fonts.
  const loadForButtons = (retries: boolean) => {
    if (section.open) loadShownFonts(retries);
  };
  // A font that failed is asked for again when the person comes back to the texts, and not for each letter.
  onOpenOrClose(section, () => {
    if (section.open) texts.loadFonts();
    loadForButtons(true); // Last, or its files would be asked for twice.
    if (!section.open) return;
    looks.open();
    showLooks();
  });
  addEventListener("online", () => loadForButtons(true));
  showFontsIn(font);

  function startTyping(instead = false): void {
    showPanel("text");
    section.open = true;
    show();
    words.focus({ preventScroll: true });
    words.setSelectionRange(instead ? 0 : words.value.length, words.value.length);
  }

  /**
   * Every step starts from the text as it was, so typing something and taking it back, or sliding back, leaves nothing
   * changed. Something else that changed the text meanwhile, like another font, ends that.
   */
  function changeFromStart(label: string, changed: (text: CollageText) => CollageText): void {
    const text = texts.picked!;
    if (start?.label !== label || start.made !== text || (editing.history.gesture && editing.history.gesture.label !== label)) {
      // Typed again before the font came: that is one fit, from where the first began.
      const { before = text } = isTyping(label) ? fittedEarly.find(({ made, before }) => made === text && before.font === text.font) ?? {} : {};
      start = { label, text: before === text ? texts.asChosen(text) : before, made: text };
    }
    const next = changed(start.text);
    const placed = texts.apart(next, start.text);
    texts.change(label, changesOf(placed));
    start.made = texts.picked!;
    start.hasGone = hasGone(next, placed);
  }

  function noteEarlyFit(before: CollageText, made: CollageText, fit: () => CollageText, hasGone = false): void {
    /** It stays where it went to make room for another text. */
    const again = () => (hasGone ? onCanvas(made, { ...fit(), x: made.x, y: made.y }, canvasSize()) : fit());
    if (!hasTextFonts([made])) fittedEarly = [...fittedEarly, { before, made, chosenSize: texts.asChosen(made).size, again }];
  }

  /** Our letters can be wider than the device's, and break a line or cut a word. It is part of the steps that are there. While a file is missing, nothing is fitted: that would be kept, and stay wrong once all are there. */
  function fitToArrivedFonts(): void {
    if (editing.history.gesture) return;
    const arrived = fittedEarly.filter(({ made }) => hasTextFonts([made]));
    if (arrived.length === 0) return;
    fittedEarly = fittedEarly.filter((fit) => !arrived.includes(fit));
    const fits = arrived.map(({ made, chosenSize, again }) => ({ made, chosenSize, fitted: again() }));
    const titles: CollageText[] = [];
    editing.correctTexts((text) => fits.reduce(fit, text), (before, after) => {
      titles.push(...before.texts.filter((text) => text.titleAt && hasTextFonts([text])));
      return withPlacesFrom(before, after);
    });
    forgetEarlyRooms(titles);
  }

  function fit(text: CollageText, { made, chosenSize, fitted }: { readonly made: CollageText; readonly chosenSize: number; readonly fitted: CollageText }): CollageText {
    if (text.id !== made.id || text.words !== made.words || text.font !== made.font) return text;
    // Resized since, so its size is the person's own.
    if (text.titleAt) return text.size === chosenSize ? changeText([text], text.id, { size: fitted.size })[0]! : text;
    if (text.width !== made.width || text.size !== made.size) {
      fitOnScreen(text);
      return text;
    }
    return asUnmovedAs(text, changeText([text], text.id, { x: text.x + fitted.x - made.x, y: text.y + fitted.y - made.y, width: fitted.width, size: fitted.size })[0]!);
  }

  /** What was typed becomes one undo step. A text that has lost all its words is gone. */
  function stopTyping(): void {
    const typed = start;
    start = undefined;
    const { gesture } = editing.history;
    if (!gesture || !isTyping(gesture.label)) return;
    if (editing.choices.texts.some(isBlank)) texts.keepOnly(gesture.label, (text) => !isBlank(text));
    editing.endDrag();
    if (typed && isTyping(typed.label)) noteEarlyFit(typed.text, typed.made, () => withNewWords(typed.text, typed.made.words), typed.hasGone);
  }

  function pauseTyping(): boolean {
    const { gesture } = editing.history;
    if (!isTyping(gesture?.label)) return !gesture;
    if (editing.choices.texts.some(isBlank)) return false; // The text would be gone.
    stopTyping();
    return true;
  }

  addButton.addEventListener("click", () => {
    texts.add();
    startTyping();
  });
  addTitleButton.addEventListener("click", () => {
    texts.addTitle();
    startTyping();
  });
  titlePlace.addEventListener("valuechange", ({ detail }) => texts.moveTitle(detail.value === "photos" ? undefined : (detail.value as "top" | "bottom")));
  /** The font files that were there when the words were last fitted. */
  let fittedFiles = 0;
  words.addEventListener("input", () => {
    if (!texts.picked) return;
    const { gesture } = editing.history;
    let label = gesture?.label;
    if (!label || !isTyping(label)) {
      label = editing.choices.texts.some(({ id }) => id === texts.picked!.id) ? "Edit text" : "Add text";
      start = undefined;
      editing.startDrag(label);
    }
    fitWords(label);
  });
  function fitWords(label: string): void {
    fittedFiles = loadedFileCount();
    changeFromStart(label, (text) => withNewWords(text, words.value));
  }
  function withNewWords(text: CollageText, words: string): CollageText {
    return (text.words === "" ? withFirstWords : withWords)(text, words, canvasSize());
  }
  words.addEventListener("focus", () => texts.loadFonts()); // Also for a new text.
  words.addEventListener("blur", stopTyping);
  words.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || event.isComposing) return;
    event.preventDefault();
    document.querySelector<HTMLElement>("#collage")!.focus({ preventScroll: true });
  });
  element("stop-typing").addEventListener("click", () => words.blur());

  const missingNote = element("font-missing");
  function showMissingFont({ id, font, words }: CollageText): void {
    const isMissing = isFontMissing([{ font: awaitedFonts.get(id)?.name ?? font, words }]);
    const areSomeMissing = isMissing || (section.open && isFontMissing(textFonts.map((font) => ({ font, words: LETTERS_ON_BUTTONS }))));
    const note = isMissing ? "This font needs a connection the first time. Until then, it looks different." : areSomeMissing ? "Some fonts need a connection the first time. Until then, they look different." : "";
    if (missingNote.textContent !== note) missingNote.textContent = note;
    missingNote.hidden = note === "";
  }

  /** By text, the font that was chosen and isn't used yet. */
  const awaitedFonts = new Map<string, { readonly name: TextFont; readonly look: TextLookName | undefined; readonly before: CollageText; readonly stepCount: number; readonly step: EditStep<CollageChoices> | undefined; isLoaded: boolean }>();
  font.addEventListener("valuechange", ({ detail }) => void chooseFont(detail.value as TextFont));
  const looks = createTextLookRow(element<SegmentedControl>("text-looks"), () => section.open, (look) => void chooseFont(lookOn(look, undefined).font, look));
  const showLooks = () => texts.picked && looks.show(withAwaited(texts.picked), texts.backgroundBehind(texts.picked));
  /** With the look that it gets once its font is there. */
  function withAwaited(text: CollageText): CollageText {
    const look = awaitedFonts.get(text.id)?.look;
    return look ? { ...text, ...lookOn(look, texts.backgroundBehind(text)) } : text;
  }
  async function chooseFont(name: TextFont, look?: TextLookName): Promise<void> {
    const before = texts.picked!;
    const { id, words } = before;
    pauseTyping(); // Or what was typed before would come after it.
    const { undoSteps } = editing.history;
    const chosen = { name, look, before, stepCount: undoSteps.length, step: undoSteps.at(-1), isLoaded: false };
    awaitedFonts.delete(id); // So the last one that was chosen comes last.
    awaitedFonts.set(id, chosen);
    onAwaitedFont();
    await loadTextFonts([{ font: name, words }], true).catch(() => undefined); // Its letters have to be measured. Without it, the device's font has to do.
    chosen.isLoaded = true;
    useLoadedFonts();
    onAwaitedFont(); // Undo may name something else now, also when the text had that font.
  }
  const textWith = (id: string) => (texts.picked?.id === id ? texts.picked : editing.choices.texts.find((text) => text.id === id));
  /** A drag that is taken back would take the font with it, so that ends first. */
  function useLoadedFonts(): void {
    for (const [id, { name, look: chosen, before, isLoaded }] of awaitedFonts) {
      if (!isLoaded) continue;
      if (texts.isCarrying || !pauseTyping()) return;
      awaitedFonts.delete(id);
      const drawn = textWith(id);
      if (!drawn) continue;
      const text = texts.asChosen(drawn);
      const { color, backing } = textsOf(editing.choices).find((one) => one.id === id) ?? drawn;
      const look = isSame([color, backing], [before.color, before.backing]) ? chosen : undefined; // Other colors that were chosen after it stay.
      const again = () => withFont(text, name, canvasSize());
      const next = again();
      const placed = texts.apart(next, text);
      const { words: _, ...changes } = changesOf(placed);
      if (look) texts.change("Text look", { ...changes, ...lookOn(look, texts.backgroundBehind(placed)), followsBackground: undefined }, id);
      else texts.change("Font", changesOf(placed), id);
      noteEarlyFit(text, textWith(id)!, again, hasGone(next, placed));
    }
  }
  /** The text whose font was chosen after all steps there are, and is still on its way. */
  function lastAwaited(): string | undefined {
    const { undoSteps, gesture } = editing.history;
    if (gesture && gesture.state !== editing.choices) return undefined;
    const isLastStep = ({ stepCount, step }: { readonly stepCount: number; readonly step: unknown }) =>
      stepCount === undoSteps.length && (stepCount < maxUndoSteps || step === undoSteps.at(-1)); // Then each new step pushes one out.
    return [...awaitedFonts].findLast(([id, chosen]) => isLastStep(chosen) && textWith(id))?.[0];
  }
  align.addEventListener("valuechange", ({ detail }) => texts.change("Text alignment", { align: detail.value as TextAlign }));
  backing.addEventListener("valuechange", ({ detail }) => texts.change("Behind the text", { ...keptColor(texts.picked!), backing: backingOf(detail.value as TextBacking["kind"], texts.picked!) }));
  colorPart.addEventListener("valuechange", () => queueMicrotask(showColors));
  joinSlider(size, "Text size", (text, value) => withSize(text, value / 100, canvasSize()));
  joinSlider(angle, "Turn text", (text, value) => ({ ...text, angle: value }));

  function joinSlider(control: typeof size, label: string, changed: (text: CollageText, value: number) => CollageText): void {
    joinDrags(control, label);
    control.addEventListener("valuechange", ({ detail }) => {
      if (editing.history.gesture?.state === editing.choices) start = undefined; // The drag has just begun.
      changeFromStart(label, (text) => changed(text, Number(detail.value)));
    });
  }

  // Colors

  const isForLetters = () => texts.picked!.backing.kind === "none" || colorPart.value === "letters";

  function chooseColor(hex: string): void {
    const text = texts.picked!;
    const color = colorOf(hex);
    if (text.backing.kind === "none" || isForLetters()) {
      const { backing } = text;
      const isReadable = backing.kind === "none" || contrast(color, backing.color) >= READABLE_CONTRAST;
      texts.change("Text color", { color, followsBackground: false, backing: isReadable ? backing : { ...backing, color: clearFrom(color, backing.kind) } });
    } else {
      const { kind } = text.backing;
      const behind: TextBacking = { ...text.backing, color: kind === "shadow" ? ([...color.slice(0, 3), SHADOW_OPACITY] as unknown as typeof color) : color };
      texts.change("Color behind the text", { ...keptColor(text), backing: behind, ...(contrast(color, text.color) < READABLE_CONTRAST && { color: clearFrom(color, "box") }) });
    }
  }

  const swatches = createColorSwatches(element("text-colors"), plainColors, photoColors, editing, () => (isForLetters() ? "Text color" : "Color behind the text"), chooseColor);

  function showColors(): void {
    const text = texts.picked;
    if (!text) return;
    colorPart.hidden = text.backing.kind === "none";
    swatches.show(hexOf(text.backing.kind === "none" || isForLetters() ? text.color : text.backing.color));
  }

  function show(): void {
    const { choices } = editing;
    // The file with the letters that were typed has arrived.
    if (start && isTyping(start.label) && start.label === editing.history.gesture?.label && start.made === texts.picked && fittedFiles !== loadedFileCount()) fitWords(start.label);
    if (awaitedFonts.size > 0) useLoadedFonts();
    if (fittedEarly.length > 0) fitToArrivedFonts();
    const text = texts.picked;
    if (text) showMissingFont(text); // It can fail while nothing else changes.
    const hasNewColors = text !== undefined && section.open && swatches.isOutdated;
    if (text === shownText && choices === shownChoices && !hasNewColors) return;
    if (text && text.id !== shownText?.id) {
      stopTyping();
      if (colorPart.value !== "letters") colorPart.value = "letters";
      if (document.body.dataset.panel === "stickers") showPanel("text"); // Each has its own on a narrow screen.
      section.open = true;
    }
    [shownText, shownChoices] = [text, choices];
    const count = choices.texts.length;
    summarize("text", textsInWords(choices));
    controls.hidden = text === undefined;
    addButton.hidden = text !== undefined && !choices.texts.some(({ id }) => id === text.id);
    writeOnButton(addButton, count === 0 ? "Add text" : "Add another text");
    addButton.disabled = count >= textLimits.texts;
    addTitleButton.hidden = addButton.hidden || choices.texts.some(({ titleAt }) => titleAt === "top");
    addTitleButton.classList.toggle("primary", count === 0);
    addTitleButton.disabled = addButton.disabled;
    list.hidden = text !== undefined || count === 0;
    if (!list.hidden)
      list.replaceChildren(...choices.texts.map(({ id, words }) => {
        const button = document.createElement("button");
        button.type = "button";
        button.dir = "auto";
        button.textContent = words;
        button.addEventListener("click", () => {
          texts.pick(id);
          document.querySelector<HTMLElement>("#collage")!.focus({ preventScroll: true }); // For the arrow keys, and to type.
        });
        return button;
      }));
    if (!text) return;
    if (words.value !== text.words) words.value = text.words;
    const shownFont = awaitedFonts.get(text.id)?.name ?? text.font;
    if (font.value !== shownFont) font.value = shownFont;
    showLooks();
    if (backing.value !== text.backing.kind) backing.value = text.backing.kind;
    if (align.value !== text.align) align.value = text.align;
    titlePlace.hidden = !text.titleAt && choices.isFreeform;
    const place = text.titleAt ?? "photos";
    if (titlePlace.value !== place) titlePlace.value = place;
    angle.hidden = text.titleAt !== undefined;
    for (const [to, onPhotos, beside] of [["front", "To front", "Move down"], ["back", "To back", "Move up"]] as const)
      pile.querySelector(`[data-to=${to}]`)!.textContent = text.titleAt ? beside : onPhotos;
    align.hidden = textFit(text).lineCount < 2; // It does nothing for one line.
    const shownSize = Math.round(text.size * 200) / 2;
    size.min = Math.min(smallestSize, Math.max(textLimits.minSize * 100, shownSize)); // Beside the photos of a wide canvas, letters can be smaller than anyone can choose.
    showWithin(size, shownSize, Math.max(30, Math.ceil(text.size * 100)));
    smallNote.hidden = !text.titleAt || !isTooSmallToRead(text.size, texts.asChosen(text).size, canvasSize());
    const degrees = Math.round(text.angle);
    // Both ends are the same angle, so the slider stays at the one that it was dragged to.
    showWithin(angle, Math.abs(degrees) < 180 ? degrees : Number(angle.value) === -180 ? -180 : 180, 180);
    showPile();
    showColors();
  }

  return {
    show,
    startTyping,
    stopTyping,
    pauseTyping,
    noteOpened(texts) {
      texts.forEach(fitOnScreen);
      fittedEarly = [...fittedEarly, ...texts.filter(({ titleAt }) => titleAt).map((text) => ({ before: text, made: text, chosenSize: text.size, again: () => text }))]; // For its room.
    },
    get awaited() {
      const id = lastAwaited();
      return id === undefined ? undefined : awaitedFonts.get(id)!.look ? "Text look" : "Font";
    },
    giveUpLastFont() {
      const id = lastAwaited();
      shownChoices = undefined; // The buttons show the font that the text has.
      return id !== undefined && awaitedFonts.delete(id);
    },
    giveUpFonts() {
      awaitedFonts.clear();
      shownChoices = undefined;
    },
  };
}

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

/** The value next to the closed section's title. */
function textsInWords({ texts, captions }: Pick<CollageChoices, "texts" | "captions">): string {
  const captionCount = Object.keys(captions).length;
  if (texts.length === 1 && captionCount === 0) return texts[0]!.words.split("\n")[0]!;
  const parts = [[texts.length, "text"], [captionCount, "caption"]] as const;
  return parts.flatMap(([count, name]) => (count > 0 ? [`${numbers.format(count)} ${name}${count === 1 ? "" : "s"}`] : [])).join(", ") || "None";
}

/** Whether this names a gesture that lasts as long as the field for words is used. */
export const isTyping = (label: string | undefined) => label !== undefined && ["Add text", "Edit text", "Add caption", "Edit caption", "Add words", "Edit words", "Edit letters"].includes(label);
const isBlank = ({ words }: CollageText) => words.trim() === "";

type SegmentedControl = HTMLElementTagNameMap["ui-segmented-control"];

const hasGone = (from: CollageText, to: CollageText) => from.x !== to.x || from.y !== to.y;

function changesOf({ id: _, ...changes }: CollageText): Omit<CollageText, "id"> {
  return { ...(!changes.titleAt && { followsBackground: undefined }), ...changes }; // It can have gone onto the photos.
}

/** What a title stays with when the person chooses what is behind it, where the background chose both until now. */
function keptColor(text: CollageText): Partial<CollageText> {
  return { color: text.color, followsBackground: false, ...(!hasChosenColor(text) && { hasUsualColor: true }) };
}

function backingOf(kind: TextBacking["kind"], text: CollageText): TextBacking {
  if (kind === "none") return { kind };
  const color = text.backing.kind === "none" ? clearFrom(text.color, kind) : text.backing.color;
  return { kind, color: [color[0], color[1], color[2], kind === "shadow" ? SHADOW_OPACITY : 1] };
}

/** White or nearly black, whichever is easier to tell from the color. */
function clearFrom(color: CollageText["color"], kind: TextBacking["kind"]): CollageText["color"] {
  const [white, ink] = [colorOf("#ffffff"), colorOf("#1b1b1c")];
  const [red, green, blue] = contrast(color, white) >= contrast(color, ink) ? white : ink;
  return [red, green, blue, kind === "shadow" ? SHADOW_OPACITY : 1];
}
