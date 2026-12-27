import "@ui-sdk/web/color-picker";
import "@ui-sdk/web/segmented-control";
import "@ui-sdk/web/slider";
import { captionLimits, isSame, usableCaption } from "@quilto/engine";
import type { Background } from "@quilto/engine";
import { colorOf, hexOf } from "./background-choices.ts";
import { frameIn } from "./collage-choices.ts";
import type { CollageChoices } from "./collage-choices.ts";
import { askAgainForLaterFrames, drawCollageFrame, drawnFrame, frameAsText, frameLimits, monthNames, kindOf, listenForFrames, loadLaterFrames, placeOf, startingFrame, startingWords } from "./collage-frame.ts";
import type { CollageFrame, DrawnFrame } from "./collage-frame.ts";
import { frameGroups, collageFrameKinds } from "./frame-kinds.ts";
import type { FrameKind, FrameWords } from "./frame-kinds.ts";
import type { Editing } from "./editing.ts";
import { onOpenOrClose } from "./section-opening.ts";
import { scrollInRow, slider, summarize } from "./settings.ts";
import type { JoinDrags, SliderChanges } from "./settings.ts";
import { loadTextFonts } from "./text-fonts.ts";

export interface CollageFramePanel {
  show(choices: CollageChoices): void;
  /** Opens the section at the field of these words. */
  startTyping(id: FrameWords["id"]): void;
}

type Kind = CollageFrame["kind"];
const kindNames = Object.keys(collageFrameKinds) as Kind[];
/** In CSS pixels. */
const PREVIEW = { width: 66, height: 50 };
/** A frame as thin as on the collage could not be told from another one this small. */
const PREVIEW_ZOOM = 2.6;

/** The frame around the whole collage, in the Frame section. */
export function createCollageFramePanel(editing: Editing, joinDrags: JoinDrags, changesInDrags: SliderChanges): CollageFramePanel {
  const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#collage-frame-${id}`)!;
  const kinds = element<HTMLElementTagNameMap["ui-segmented-control"]>("kind");
  const controls = element("controls");
  const wordsPart = element("words-part");
  const tone = element<HTMLElementTagNameMap["ui-segmented-control"]>("tone");
  const picker = element<HTMLElementTagNameMap["ui-color-picker"]>("color");
  const sliders = { width: slider("collage-frame-width"), corners: slider("collage-frame-corners"), shadow: slider("collage-frame-shadow"), space: slider("collage-frame-space") };
  /** The last one of each kind, so that going back to it brings back how it was. */
  const earlier = new Map<Kind, CollageFrame>();
  /** Of which the person has taken all of the title away. It stays away when they come back to the frame. */
  const emptied = new Set<Kind>();
  const current = () => editing.choices.collageFrame;
  const withChanged = (changed: Partial<CollageFrame>) => {
    const frame = current();
    return frame ? { collageFrame: { ...frame, ...changed } } : {};
  };

  joinDrags(kinds, "Collage frame");
  kinds.addEventListener("valuechange", ({ detail }) => {
    const kind = detail.value as Kind | "none";
    const collageFrame = kind === "none" ? null : earlier.get(kind) ?? startingFrame(kind, editing.choices.background);
    const { frameWords: before } = editing.choices;
    const needsMonth = collageFrame && !before.month && kindOf(collageFrame).words?.some(({ id }) => id === "month");
    const frameWords = collageFrame ? { ...startingWords(collageFrame.kind, before, emptied.has(collageFrame.kind)), ...(needsMonth && { month: monthNow() }) } : before;
    if (collageFrame && kindOf(collageFrame).isLater) void askAgainForLaterFrames().catch(() => undefined);
    if (!isSame(collageFrame, current())) editing.change("Collage frame", { collageFrame, ...(!isSame(frameWords, before) && { frameWords }) });
  });
  for (const [name, label] of [["width", "Width of the collage frame"], ["corners", "Corners of the collage frame"], ["shadow", "Shadow of the collage frame"], ["space", "Space outside the collage frame"]] as const) {
    const scale = name === "shadow" ? 100 : 1;
    const { min, max } = frameLimits[name];
    Object.assign(sliders[name], { min: min * scale, max: max * scale });
    changesInDrags(sliders[name], label, (value) => withChanged({ [name]: value / scale }));
  }
  joinDrags(picker, "Color of the collage frame");
  picker.addEventListener("valuechange", ({ detail }) => {
    const hex = detail.value.slice(0, 7).toLowerCase();
    const shown = frameIn(editing.choices);
    if (shown && hexOf(shown.color) !== hex) editing.change("Color of the collage frame", withChanged({ color: colorOf(hex) }));
  });
  // The library has names of its own for these colors.
  for (const item of picker.querySelectorAll("ui-color-picker-swatch-item")) item.querySelector("button")!.setAttribute("aria-labelledby", item.id);

  joinDrags(tone, "Color of the collage frame");
  tone.addEventListener("valuechange", ({ detail }) => {
    const isDark = detail.value === "dark";
    const { color: _, isDark: before = false, ...frame } = current() ?? startingFrame("mac", editing.choices.background);
    if (current() && isDark !== before) editing.change("Color of the collage frame", { collageFrame: { ...frame, ...(isDark && { isDark }) } });
  });

  /** One field for each line of the kind that is shown. */
  let fields: { readonly id: FrameWords["id"]; readonly field: HTMLElement; readonly part: HTMLElement; show(written: string): void }[] = [];
  let fieldsFor: FrameKind["words"];
  const TYPING = "Words on the collage frame";
  function showFields(lines: FrameKind["words"]): void {
    if (lines === fieldsFor) return;
    fieldsFor = lines;
    fields = (lines ?? []).map(({ id, label, example }) => {
      if (id === "month") return monthField(label);
      const field = document.createElement("input");
      Object.assign(field, { type: "text", id: `collage-frame-${id}`, dir: "auto", autocomplete: "off", enterKeyHint: "done", placeholder: example, maxLength: captionLimits.length });
      const write = () => {
        const { [id]: before = "", ...others } = editing.choices.frameWords;
        const words = usableCaption(field.value);
        if (words === before) return;
        // Everything that is typed until the field is left is one step.
        if (!editing.history.gesture) editing.startDrag(TYPING);
        editing.change(TYPING, { frameWords: { ...others, ...(words && { [id]: words }) } });
      };
      field.addEventListener("input", (event) => (event as InputEvent).isComposing || write());
      field.addEventListener("compositionend", write);
      field.addEventListener("blur", () => {
        if (editing.history.gesture?.label === TYPING) editing.endDrag();
        field.value = editing.choices.frameWords[id] ?? "";
      });
      field.addEventListener("keydown", (event) => {
        if ((event.key === "Enter" || event.key === "Escape") && !event.isComposing) field.blur();
      });
      const part = document.createElement("div"), name = document.createElement("label");
      Object.assign(name, { htmlFor: field.id, textContent: label });
      part.append(name, field);
      return {
        id, field, part,
        show(written) {
          // While someone types, a space at the end stays.
          if (document.activeElement === field ? usableCaption(field.value) !== written : field.value !== written) field.value = written;
        },
      };
    });
    wordsPart.replaceChildren(...fields.map(({ part }) => part));
  }

  /** Not a field of the type "month", which some browsers show as plain text. */
  function monthField(label: string): (typeof fields)[number] {
    const part = document.createElement("div"), name = document.createElement("span"), both = document.createElement("div");
    const month = document.createElement("select"), year = document.createElement("input");
    name.textContent = label;
    month.id = "collage-frame-month";
    month.ariaLabel = label;
    month.append(...monthNames.map((name, i) => new Option(name, `${i + 1}`.padStart(2, "0"))));
    Object.assign(year, { type: "text", id: "collage-frame-year", ariaLabel: "Year", inputMode: "numeric", autocomplete: "off", enterKeyHint: "done", maxLength: 4 });
    const show = (written: string) => ([year.value, month.value] = (written || monthNow()).split("-") as [string, string]);
    const write = () => {
      const { frameWords } = editing.choices, chosen = `${year.value}-${month.value}`;
      if (!/^[1-9]\d{3}$/.test(year.value)) show(frameWords.month ?? "");
      else if (chosen !== frameWords.month) editing.change("Month on the collage frame", { frameWords: { ...frameWords, month: chosen } });
    };
    for (const field of [month, year]) field.addEventListener("change", write);
    year.addEventListener("keydown", ({ key }) => (key === "Enter" || key === "Escape") && year.blur());
    both.className = "month";
    both.append(month, year);
    part.append(name, both);
    return { id: "month", field: month, part, show: (written) => document.activeElement !== year && show(written) };
  }

  const previews = kindNames.map((kind) => {
    const item = document.createElement("ui-segmented-control-item");
    const picture = document.createElement("canvas");
    picture.ariaHidden = "true";
    item.setAttribute("value", kind);
    item.append(picture, collageFrameKinds[kind].name);
    return { kind, item, picture };
  });
  for (const [group, name] of Object.entries(frameGroups)) {
    const part = document.createElement("div"), heading = document.createElement("span");
    part.className = "tiles";
    part.role = "group";
    heading.id = `collage-frame-group-${group}`;
    heading.textContent = name;
    part.setAttribute("aria-labelledby", heading.id);
    part.append(heading, ...previews.filter(({ kind }) => collageFrameKinds[kind].group === group).map(({ item }) => item));
    if (kinds.lastElementChild) kinds.append(part);
    else kinds.replaceChildren(part);
  }
  const none = document.createElement("ui-segmented-control-item"), nonePicture = document.createElement("canvas");
  none.setAttribute("value", "none");
  none.append(nonePicture, "None");
  kinds.querySelector(".tiles > span")!.after(none);

  const areMissing = element("missing");
  /** The first time that somebody looks. */
  let arePreviewsDrawn = false;
  function drawPreviews(): void {
    if (arePreviewsDrawn) return;
    arePreviewsDrawn = true;
    drawPreview(nonePicture, undefined);
    const draw = (isLater: boolean) => {
      for (const { kind, picture } of previews) if ((kindOf({ kind }).isLater ?? false) === isLater) drawPreview(picture, startingFrame(kind, PAPER));
    };
    draw(false);
    loadLaterFrames().then(() => {
      areMissing.hidden = true;
      draw(true);
      // Drawn again with the right letters.
      const written = previews.flatMap(({ kind }) => (kindOf({ kind }).startsWith ? frameAsText(previewFrame(startingFrame(kind, PAPER))) : []));
      loadTextFonts(written).then(() => draw(true), () => undefined);
    }, () => {
      areMissing.hidden = arePreviewsDrawn = false;
    });
  }
  const section = element<HTMLDetailsElement>("section");
  /** On a phone they are in one row. */
  const showChosen = () => {
    const chosen = kinds.querySelector<HTMLElement>(`[value="${kinds.value}"]`)!;
    if (chosen.checkVisibility()) scrollInRow(kinds, chosen);
  };
  onOpenOrClose(section, () => {
    if (!section.open) return;
    drawPreviews();
    showChosen();
  });
  addEventListener("online", () => section.open && void askAgainForLaterFrames().catch(() => undefined));
  listenForFrames(() => areMissing.hidden || drawPreviews());

  return {
    show(choices) {
      const frame = frameIn(choices);
      if (choices.collageFrame) {
        earlier.set(choices.collageFrame.kind, choices.collageFrame);
        emptied[choices.frameWords.title ? "delete" : "add"](choices.collageFrame.kind);
      }
      const kind = frame?.kind ?? "none";
      const isOther = kinds.value !== kind;
      if (isOther) kinds.value = kind;
      summarize("collage-frame", frame ? kindOf(frame).name : "None");
      controls.hidden = !frame;
      if (isOther) showChosen();
      if (!frame) return;
      for (const [name, control] of Object.entries(sliders) as [keyof typeof sliders, typeof sliders.width][]) {
        const value = Math.round(frame[name] * (name === "shadow" ? 100 : 1));
        if (control.value !== value) control.value = value;
      }
      const hex = hexOf(frame.color);
      if (picker.value.slice(0, 7).toLowerCase() !== hex) picker.value = hex;
      const { color, words, leastWidth = frameLimits.width.min } = kindOf(frame);
      if (sliders.width.min !== leastWidth) sliders.width.min = leastWidth;
      sliders.corners.hidden = !!kindOf(frame).isSquare;
      tone.hidden = !(color && "light" in color);
      const shade = frame.isDark ? "dark" : "light";
      if (tone.value !== shade) tone.value = shade;
      showFields(words);
      wordsPart.hidden = !words;
      for (const { id, show } of fields) show(choices.frameWords[id] ?? "");
    },
    startTyping(id) {
      section.open = true;
      const { field } = fields.find((one) => one.id === id)!;
      field.focus({ preventScroll: true });
      if (field instanceof HTMLInputElement) field.select();
      field.scrollIntoView({ block: "nearest" });
    },
  };
}

function monthNow(): string {
  const now = new Date();
  return `${now.getFullYear()}-${`${now.getMonth() + 1}`.padStart(2, "0")}`;
}

const PAPER: Background = { kind: "solid", color: [0.81, 0.79, 0.76, 1], grain: 0 };

/** The frame around a small landscape, with the same drawing as around the collage. */
function drawPreview(picture: HTMLCanvasElement, frame: CollageFrame | undefined): void {
  const pixels = Math.max(2, devicePixelRatio);
  [picture.width, picture.height] = [PREVIEW.width * pixels, PREVIEW.height * pixels];
  const context = picture.getContext("2d")!;
  context.scale(pixels, pixels);
  const larger = frame && { ...frame, space: 70, corners: frame.corners * 1.6 };
  // As if the canvas were smaller, so that everything on the frame is larger.
  const canvas = { width: PREVIEW.width, height: PREVIEW.height };
  const { inside } = larger ? placeOf(larger, canvas, PREVIEW_ZOOM) : { inside: { x: 9, y: 8, width: PREVIEW.width - 18, height: PREVIEW.height - 16 } };
  context.fillStyle = "#e9a26f";
  context.fillRect(inside.x, inside.y, inside.width, inside.height);
  context.fillStyle = "#35566b";
  context.fillRect(inside.x, inside.y + inside.height * 0.58, inside.width, inside.height * 0.42);
  if (!larger) return;
  drawCollageFrame(context, previewFrame(larger), canvas, pixels, PREVIEW_ZOOM);
}

const previewFrame = (frame: CollageFrame): DrawnFrame => drawnFrame(frame, startingWords(frame.kind, {}), PAPER);
