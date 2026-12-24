import "@ui-sdk/web/segmented-control";
import { textFonts, textLimits } from "@quilto/engine";
import type { CanvasSize, CollageText, PhotoColor, TextAlign, TextBacking, TextFont } from "@quilto/engine";
import { colorOf, contrast, hexOf } from "./background-choices.ts";
import type { CollageChoices } from "./collage-choices.ts";
import type { Editing } from "./editing.ts";
import { showWithin, slider, summarize } from "./settings.ts";
import type { JoinDrags } from "./settings.ts";
import { textFit } from "./text-drawing.ts";
import { withFirstWords, withFont, withSize, withWords } from "./text-fitting.ts";
import { fontShapes, loadedFileCount, loadTextFonts } from "./text-fonts.ts";
import type { TextPicking } from "./text-picking.ts";

const plainColors: readonly (readonly [name: string, hex: string])[] = [
  ["White", "#ffffff"], ["Ink", "#1b1b1c"], ["Red", "#d2402f"], ["Yellow", "#ffd23f"], ["Pink", "#f39ab3"],
];
/** Below this contrast ratio, letters and what is behind them are too alike to read. */
const READABLE_CONTRAST = 2.5;
const SHADOW_OPACITY = 0.8;

export interface TextPanel {
  /** Puts the picked text in the controls, or lists the texts there are. */
  show(): void;
  /** Goes to the field for the words of the picked text. Phones only open their keyboard during a tap, so call it right then. */
  startTyping(): void;
  stopTyping(): void;
  /** Another panel is shown on a narrow screen, where texts have their own. */
  noteShown(panel: string): void;
}

/** The text section: typing in a field, which is safer on a phone than typing on the collage, and what the text looks like. */
export function createTextPanel(
  editing: Editing, texts: TextPicking, joinDrags: JoinDrags, canvasSize: () => CanvasSize, photoColors: () => readonly PhotoColor[], showPanel: (name: string) => void,
): TextPanel {
  const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
  const section = element("text-section") as HTMLDetailsElement;
  const words = element<HTMLTextAreaElement>("text-words");
  const controls = element("text-controls");
  const list = element("text-list");
  const addButton = element<HTMLButtonElement>("add-text");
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
  let sectionBefore: HTMLDetailsElement | undefined;

  // For the buttons, and before a text is added. If it fails, they show the device's fonts.
  section.addEventListener("toggle", () => {
    if (section.open) void loadTextFonts(textFonts.map((font) => ({ font, words: "Aa" }))).catch(() => undefined);
  });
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
    if (start?.label !== label || start.made !== text || (editing.history.gesture && editing.history.gesture.label !== label)) start = { label, text, made: text };
    texts.change(label, changesOf(changed(start.text)));
    start.made = texts.picked!;
  }

  /** What was typed becomes one undo step. A text that has lost all its words is gone. */
  function stopTyping(): void {
    start = undefined;
    const { gesture } = editing.history;
    if (!gesture || !isTyping(gesture.label)) return;
    const { texts } = editing.choices;
    if (texts.some(isBlank)) editing.change(gesture.label, { texts: texts.filter((text) => !isBlank(text)) });
    editing.endDrag();
  }

  addButton.addEventListener("click", () => {
    texts.add();
    startTyping();
  });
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
    changeFromStart(label, (text) => (text.words === "" ? withFirstWords : withWords)(text, words.value, canvasSize()));
  }
  words.addEventListener("blur", stopTyping);
  words.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || event.isComposing) return;
    event.preventDefault();
    document.querySelector<HTMLElement>("#collage")!.focus({ preventScroll: true });
  });
  element("stop-typing").addEventListener("click", () => words.blur());

  font.addEventListener("valuechange", async ({ detail }) => {
    const name = detail.value as TextFont;
    const { id, words } = texts.picked!;
    await loadTextFonts([{ font: name, words }]).catch(() => undefined); // Its letters have to be measured. Without it, the device's font has to do.
    const text = texts.picked;
    if (text?.id === id && font.value === name) texts.change("Font", changesOf(withFont(text, name, canvasSize())));
  });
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
      texts.change("Text color", { color, backing: isReadable ? backing : { ...backing, color: clearFrom(color, backing.kind) } });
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
    const text = texts.picked;
    const hasNewColors = section.open && shownPhotoColors !== photoColors();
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
    addButton.hidden = text !== undefined && !choices.texts.includes(text);
    addButton.textContent = count === 0 ? "Add text" : "Add another text";
    addButton.classList.toggle("primary", count === 0);
    addButton.disabled = count >= textLimits.texts;
    list.hidden = text !== undefined || count === 0;
    if (!list.hidden)
      list.replaceChildren(...choices.texts.map(({ id, words }) => {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = words;
        button.addEventListener("click", () => {
          texts.pick(id);
          document.querySelector<HTMLElement>("#collage")!.focus({ preventScroll: true }); // For the arrow keys, and to type.
        });
        return button;
      }));
    if (!text) return;
    if (words.value !== text.words) words.value = text.words;
    if (font.value !== text.font) font.value = text.font;
    if (backing.value !== text.backing.kind) backing.value = text.backing.kind;
    if (align.value !== text.align) align.value = text.align;
    align.hidden = textFit(text).lineCount < 2; // It does nothing for one line.
    showWithin(size, Math.round(text.size * 200) / 2, Math.max(30, Math.ceil(text.size * 100)));
    showWithin(angle, Math.round(text.angle), 180);
    showColors();
  }

  return {
    show,
    startTyping,
    stopTyping,
    noteShown(panel) {
      const open = document.querySelector<HTMLDetailsElement>("aside > details[open]") ?? undefined;
      if (panel === "text") {
        if (open !== section) sectionBefore = open;
        section.open = true;
      } else if (panel === "settings" && open === section && sectionBefore) sectionBefore.open = true;
    },
  };
}

const isTyping = (label: string | undefined) => label === "Add text" || label === "Edit text";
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
