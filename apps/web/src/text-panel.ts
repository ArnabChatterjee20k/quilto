import "@ui-sdk/web/segmented-control";
import { changeText, maxUndoSteps, textFonts, textLimits } from "@quilto/engine";
import type { CanvasSize, CollageText, EditStep, PhotoColor, TextAlign, TextBacking, TextFont } from "@quilto/engine";
import { colorOf, contrast, hexOf, READABLE_CONTRAST } from "./background-choices.ts";
import type { CollageChoices } from "./collage-choices.ts";
import type { Editing } from "./editing.ts";
import { showWithin, slider, summarize } from "./settings.ts";
import type { JoinDrags } from "./settings.ts";
import { textFit } from "./text-drawing.ts";
import { onCanvas, WIDEST, withFirstWords, withFont, withSize, withWholeWords, withWords } from "./text-fitting.ts";
import { fontShapes, hasTextFonts, loadedFileCount, loadedFontFiles, loadTextFonts } from "./text-fonts.ts";
import type { TextPicking } from "./text-picking.ts";
import { forgetEarlyRooms } from "./title-strip.ts";

const plainColors: readonly (readonly [name: string, hex: string])[] = [
  ["White", "#ffffff"], ["Ink", "#1b1b1c"], ["Red", "#d2402f"], ["Yellow", "#ffd23f"], ["Pink", "#f39ab3"],
];
/** Below this contrast ratio, letters and what is behind them are too alike to read. */
const SHADOW_OPACITY = 0.8;

export interface TextPanel {
  /** Puts the picked text in the controls, or lists the texts there are. */
  show(): void;
  /** Goes to the field for the words of the picked text. Phones only open their keyboard during a tap, so call it right then. */
  startTyping(): void;
  stopTyping(): void;
  /**
   * Makes room for another undo step while someone types: what was typed so far becomes its own, and the field stays in use.
   * Returns false when nothing can come between now, as in a drag or while the field is empty.
   */
  pauseTyping(): boolean;
  /** These come from an earlier visit, in which a font can have been missing. */
  noteOpened(texts: readonly CollageText[]): void;
  /** The last thing that the person did is choosing a font that isn't there yet, so that is what Undo takes back. */
  readonly awaitsFont: boolean;
  /** Takes that back, or returns false when a step is what Undo takes back. */
  giveUpLastFont(): boolean;
  /** For Undo and Redo: a font that comes after them would be a new step, and leave nothing to redo. */
  giveUpFonts(): void;
  /** Another panel is shown on a narrow screen, where texts have their own. */
  noteShown(panel: string): void;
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
  const ownColor = element<HTMLInputElement>("text-own-color");
  const colors = element("text-colors");
  let shownText: CollageText | undefined;
  let shownChoices: CollageChoices | undefined;
  let shownPhotoColors: readonly PhotoColor[] | undefined;
  /** The text as it was before typing or a drag of a slider, and what it became. */
  let start: { readonly label: string; readonly text: CollageText; made: CollageText } | undefined;
  /** What was fitted to the device's font because ours wasn't there yet, and how to do that again. */
  let fittedEarly: readonly { readonly before: CollageText; readonly made: CollageText; readonly fileCount: number; again(): CollageText }[] = [];
  let sectionBefore: HTMLDetailsElement | undefined;

  // For the buttons, and before a text is added. If it fails, they show the device's fonts.
  const loadForButtons = (retries: boolean) => {
    if (section.open) void loadTextFonts(textFonts.map((font) => ({ font, words: "Aa" })), retries).catch(() => undefined);
  };
  // A font that failed is asked for again when the person comes back to the texts, and not for each letter.
  section.addEventListener("toggle", () => {
    if (section.open) texts.loadFonts();
    loadForButtons(true); // Last, or its files would be asked for twice.
  });
  addEventListener("online", () => loadForButtons(true));
  for (const name of textFonts) {
    const item = document.createElement("ui-segmented-control-item");
    item.value = name;
    item.textContent = "Aa";
    item.ariaLabel = item.title = fontShapes[name].name;
    item.style.fontFamily = `quilto-${name}, ${fontShapes[name].fallback}`;
    item.style.fontWeight = `${fontShapes[name].weight}`;
    item.style.fontSize = `${fontShapes[name].size * 22}px`;
    font.append(item);
  }

  function startTyping(): void {
    showPanel("text");
    section.open = true;
    show();
    words.focus({ preventScroll: true });
    words.setSelectionRange(words.value.length, words.value.length);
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
      start = { label, text: before, made: text };
    }
    texts.change(label, changesOf(changed(start.text)));
    start.made = texts.picked!;
  }

  function noteEarlyFit(before: CollageText, made: CollageText, again: () => CollageText): void {
    if (!hasTextFonts([made])) fittedEarly = [...fittedEarly, { before, made, again, fileCount: fileCountOf(made) }];
  }

  const fileCountOf = (text: CollageText) => loadedFontFiles([text]).length;

  /** Nobody can make a frame too narrow for a word, so this only changes one that was made for another font. */
  function withRoomForWords(text: CollageText): CollageText {
    if (text.titleAt) return text;
    return onCanvas(text, withWholeWords(text, Math.max(WIDEST, text.width)), canvasSize());
  }

  /** Our letters can be wider than the device's, and break a line or cut a word. It is part of the steps that are there. */
  function fitToArrivedFonts(): void {
    if (editing.history.gesture) return;
    const arrived = fittedEarly.filter(({ made, fileCount }) => hasTextFonts([made]) || fileCountOf(made) !== fileCount);
    if (arrived.length === 0) return;
    const fits = arrived.map((early) => ({ ...early, fitted: early.again() }));
    fittedEarly = [
      ...fittedEarly.filter((early) => !arrived.includes(early)),
      // Another file of the font can still come.
      ...fits.filter(({ fitted }) => !hasTextFonts([fitted])).map(({ fitted, ...early }) => ({ ...early, made: fitted, fileCount: fileCountOf(fitted) })),
    ];
    const titles: CollageText[] = [];
    editing.correctTexts((text) => fits.reduce(fit, text), (before, after) => {
      titles.push(...before.texts.filter((text) => text.titleAt && hasTextFonts([text])));
      return withPlacesFrom(before, after);
    });
    forgetEarlyRooms(titles);
  }

  function fit(text: CollageText, { made, fitted }: { readonly made: CollageText; readonly fitted: CollageText }): CollageText {
    if (text.id !== made.id || text.words !== made.words || text.font !== made.font) return text;
    // Resized since, so its size is the person's own.
    if (text.titleAt) return text.size === made.size ? changeText([text], text.id, { size: fitted.size })[0]! : text;
    const { x, y, width, size } = text.width === made.width && text.size === made.size
      ? { ...fitted, x: text.x + fitted.x - made.x, y: text.y + fitted.y - made.y }
      : withRoomForWords(text);
    return changeText([text], text.id, { x, y, width, size })[0]!;
  }

  /** What was typed becomes one undo step. A text that has lost all its words is gone. */
  function stopTyping(): void {
    const typed = start;
    start = undefined;
    const { gesture } = editing.history;
    if (!gesture || !isTyping(gesture.label)) return;
    const { texts } = editing.choices;
    if (texts.some(isBlank)) editing.change(gesture.label, { texts: texts.filter((text) => !isBlank(text)) });
    editing.endDrag();
    if (typed && isTyping(typed.label)) noteEarlyFit(typed.text, typed.made, () => withNewWords(typed.text, typed.made.words));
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

  /** By text, the font that was chosen and isn't used yet. */
  const awaitedFonts = new Map<string, { readonly name: TextFont; readonly stepCount: number; readonly step: EditStep<CollageChoices> | undefined; isLoaded: boolean }>();
  font.addEventListener("valuechange", async ({ detail }) => {
    const name = detail.value as TextFont;
    const { id, words } = texts.picked!;
    pauseTyping(); // Or what was typed before would come after it.
    const { undoSteps } = editing.history;
    const chosen = { name, stepCount: undoSteps.length, step: undoSteps.at(-1), isLoaded: false };
    awaitedFonts.delete(id); // So the last one that was chosen comes last.
    awaitedFonts.set(id, chosen);
    onAwaitedFont();
    await loadTextFonts([{ font: name, words }], true).catch(() => undefined); // Its letters have to be measured. Without it, the device's font has to do.
    chosen.isLoaded = true;
    useLoadedFonts();
    onAwaitedFont(); // Undo may name something else now, also when the text had that font.
  });
  const textWith = (id: string) => (texts.picked?.id === id ? texts.picked : editing.choices.texts.find((text) => text.id === id));
  /** A drag that is taken back would take the font with it, so that ends first. */
  function useLoadedFonts(): void {
    for (const [id, { name, isLoaded }] of awaitedFonts) {
      if (!isLoaded) continue;
      if (texts.isCarrying || !pauseTyping()) return;
      awaitedFonts.delete(id);
      const text = textWith(id);
      if (!text) continue;
      const again = () => withFont(text, name, canvasSize());
      texts.change("Font", changesOf(again()), id);
      noteEarlyFit(text, textWith(id)!, again);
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
  backing.addEventListener("valuechange", ({ detail }) => texts.change("Behind the text", { backing: backingOf(detail.value as TextBacking["kind"], texts.picked!) }));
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
      texts.change("Text color", { color, followsBackground: undefined, backing: isReadable ? backing : { ...backing, color: clearFrom(color, backing.kind) } });
    } else {
      const { kind } = text.backing;
      const behind = { kind, color: kind === "shadow" ? ([...color.slice(0, 3), SHADOW_OPACITY] as unknown as typeof color) : color };
      texts.change("Color behind the text", { backing: behind, ...(contrast(color, text.color) < READABLE_CONTRAST && { color: clearFrom(color, "box") }) });
    }
  }

  function buildColors(): void {
    shownPhotoColors = photoColors();
    const fromPhotos = shownPhotoColors.map(({ color }, i) => [`Color ${i + 1} from your photos`, hexOf(color)] as const);
    const own = ownColor.parentElement!;
    colors.replaceChildren(...[...plainColors, ...fromPhotos].map(([name, hex]) => {
      const label = document.createElement("label");
      label.title = name;
      const input = document.createElement("input");
      Object.assign(input, { type: "radio", name: "text-color", ariaLabel: name, value: hex });
      const swatch = document.createElement("i");
      swatch.style.background = hex;
      input.addEventListener("change", () => chooseColor(hex));
      label.append(input, swatch);
      return label;
    }), own);
  }
  // It tells every step while its window is open, and `change` when it is closed.
  ownColor.addEventListener("input", () => {
    if (!editing.history.gesture) editing.startDrag(isForLetters() ? "Text color" : "Color behind the text");
    chooseColor(ownColor.value);
  });
  ownColor.addEventListener("change", () => editing.endDrag());

  function showColors(): void {
    const text = texts.picked;
    if (!text) return;
    if (shownPhotoColors !== photoColors()) buildColors();
    colorPart.hidden = text.backing.kind === "none";
    const hex = hexOf(text.backing.kind === "none" || isForLetters() ? text.color : text.backing.color);
    let isListed = false;
    for (const input of colors.querySelectorAll<HTMLInputElement>("[type=radio]")) isListed = (input.checked = input.value === hex && !isListed) || isListed;
    ownColor.value = hex;
    ownColor.parentElement!.toggleAttribute("data-chosen", !isListed);
  }

  function show(): void {
    const { choices } = editing;
    // The file with the letters that were typed has arrived.
    if (start && isTyping(start.label) && start.label === editing.history.gesture?.label && start.made === texts.picked && fittedFiles !== loadedFileCount()) fitWords(start.label);
    if (awaitedFonts.size > 0) useLoadedFonts();
    if (fittedEarly.length > 0) fitToArrivedFonts();
    const text = texts.picked;
    const hasNewColors = text !== undefined && section.open && shownPhotoColors !== photoColors();
    if (text === shownText && choices === shownChoices && !hasNewColors) return;
    if (text && text.id !== shownText?.id) {
      stopTyping();
      if (colorPart.value !== "letters") colorPart.value = "letters";
      section.open = true;
    }
    [shownText, shownChoices] = [text, choices];
    const count = choices.texts.length;
    summarize("text", count === 0 ? "None" : count === 1 ? choices.texts[0]!.words.split("\n")[0]! : `${count} texts`);
    controls.hidden = text === undefined;
    addButton.hidden = text !== undefined && !choices.texts.some(({ id }) => id === text.id);
    addButton.textContent = count === 0 ? "Add text" : "Add another text";
    addButton.disabled = count >= textLimits.texts;
    const hasTitle = choices.texts.some(({ titleAt }) => titleAt);
    addTitleButton.hidden = addButton.hidden || hasTitle;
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
    if (backing.value !== text.backing.kind) backing.value = text.backing.kind;
    if (align.value !== text.align) align.value = text.align;
    titlePlace.hidden = !text.titleAt && (hasTitle || choices.isFreeform);
    const place = text.titleAt ?? "photos";
    if (titlePlace.value !== place) titlePlace.value = place;
    angle.hidden = text.titleAt !== undefined;
    align.hidden = textFit(text).lineCount < 2; // It does nothing for one line.
    showWithin(size, Math.round(text.size * 200) / 2, Math.max(30, Math.ceil(text.size * 100)));
    const degrees = Math.round(text.angle);
    // Both ends are the same angle, so the slider stays at the one that it was dragged to.
    showWithin(angle, Math.abs(degrees) < 180 ? degrees : Number(angle.value) === -180 ? -180 : 180, 180);
    showColors();
  }

  return {
    show,
    startTyping,
    stopTyping,
    pauseTyping,
    noteOpened: (texts) => (fittedEarly = texts.map((text) => ({ before: text, made: text, fileCount: 0, again: () => withRoomForWords(text) }))),
    get awaitsFont() {
      return lastAwaited() !== undefined;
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
    noteShown(panel) {
      const open = document.querySelector<HTMLDetailsElement>("aside > details[open]") ?? undefined;
      if (panel === "text") {
        if (open !== section) sectionBefore = open;
        section.open = true;
      } else if (panel === "settings" && open === section && sectionBefore) sectionBefore.open = true;
    },
  };
}

/** Whether this names a gesture that lasts as long as the field for words is used. */
export const isTyping = (label: string | undefined) => label !== undefined && ["Add text", "Edit text", "Add caption", "Edit caption"].includes(label);
const isBlank = ({ words }: CollageText) => words.trim() === "";

type SegmentedControl = HTMLElementTagNameMap["ui-segmented-control"];

function changesOf({ id: _, ...changes }: CollageText): Omit<CollageText, "id"> {
  return changes;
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
