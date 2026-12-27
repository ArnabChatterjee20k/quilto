import "@ui-sdk/web/segmented-control";
import { captionLimits, stickerDrawings, stickerGroups, stickerLimits, stickerTones, usableCaption } from "@quilto/engine";
import type { CollageSticker, Color, PhotoColor, StickerDrawingId, TextFont } from "@quilto/engine";
import { colorOf, hexOf } from "./background-choices.ts";
import type { CollageChoices } from "./collage-choices.ts";
import { createColorSwatches } from "./color-swatches.ts";
import type { Editing } from "./editing.ts";
import { fittingStickers } from "./fitting-stickers.ts";
import { createFontChoice } from "./font-choice.ts";
import { createPileButtons } from "./pile-buttons.ts";
import { onOpenOrClose } from "./section-opening.ts";
import { showWithin, slider, summarize } from "./settings.ts";
import type { JoinDrags } from "./settings.ts";
import { hasLaterStickers, loadStickers, partsOfSticker } from "./later-stickers.ts";
import { EDGE } from "./sticker-drawing.ts";
import { isTyping, loadFonts } from "./text-panel.ts";
import type { TextPicking } from "./text-picking.ts";

const plainColors: readonly (readonly [name: string, hex: string])[] = [
  ["Red", "#ee5a63"], ["Orange", "#f08a3c"], ["Yellow", "#f6b032"], ["Green", "#5aa860"], ["Teal", "#3e9f91"], ["Light blue", "#8cc4ee"],
  ["Blue", "#5877d4"], ["Purple", "#8c60b3"], ["Pink", "#de78a8"], ["White", "#ffffff"], ["Ink", "#1b1b1c"],
];
const groupNames: Readonly<Record<(typeof stickerGroups)[number], string>> = { love: "Hearts", party: "Party", holidays: "Holidays", travel: "Travel", seasons: "Seasons", everyday: "Everyday", desk: "On a table", words: "Words" };

export interface StickerPanel {
  /** Puts the picked sticker in the controls, or lists the stickers there are. */
  show(): void;
  /** Draws the ones that came later, once their file is there. */
  showLaterDrawings(): void;
  /** Goes to what can be changed about the picked sticker. */
  goToControls(): void;
  /** Goes to the field for the words on the picked sticker, which has room for them. Phones only open their keyboard during a tap, so call it right then. */
  startTyping(): void;
}

/** The stickers section: drawings to add, and what the picked one looks like. */
export function createStickerPanel(editing: Editing, picking: TextPicking, joinDrags: JoinDrags, photoColors: () => readonly PhotoColor[], stopTyping: () => void, showPanel: (name: string) => void): StickerPanel {
  const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
  const section = element("sticker-section") as HTMLDetailsElement;
  const group = element<HTMLElementTagNameMap["ui-segmented-control"]>("sticker-group");
  const [drawings, controls, list, isFull] = ["sticker-drawings", "sticker-controls", "sticker-list", "stickers-full"].map((id) => element(id)) as [HTMLElement, HTMLElement, HTMLElement, HTMLElement];
  const [size, angle] = [slider("sticker-size"), slider("sticker-angle")];
  const areMissing = element("stickers-missing");
  addEventListener("online", () => section.open && !hasLaterStickers() && showGroup(group.value as (typeof stickerGroups)[number]));
  const mirror = element<HTMLButtonElement>("mirror-sticker");
  const showPile = createPileButtons(element("sticker-pile"), () => ({ pile: editing.choices.stickers, picked: picking.pickedSticker }), (stickers, to) => editing.change(`Sticker to the ${to}`, { stickers }));
  const field = element<HTMLInputElement>("sticker-words");
  const font = element<HTMLElementTagNameMap["ui-segmented-control"]>("sticker-font");
  const edge = element<HTMLElementTagNameMap["ui-checkbox"]>("sticker-edge");
  const swatches = createColorSwatches(element("sticker-colors"), plainColors, photoColors, editing, () => "Sticker color", (hex) => picking.changeSticker("Sticker color", { color: colorOf(hex) }));
  let shownPreset: string | undefined;
  let shownSticker: CollageSticker | undefined;
  let shownStickers: readonly CollageSticker[] | undefined;
  /** What was looked at to know whether a text covers the picked sticker. */
  let lookedAt: readonly [choices?: CollageChoices, sticker?: CollageSticker] = [];

  for (const name of stickerGroups) {
    const item = document.createElement("ui-segmented-control-item");
    item.value = name;
    item.textContent = groupNames[name];
    group.append(item);
  }
  group.value = stickerGroups[0];
  group.addEventListener("valuechange", ({ detail }) => {
    const name = detail.value as (typeof stickerGroups)[number];
    showGroup(name);
    group.querySelector(`[value=${name}]`)!.scrollIntoView({ block: "nearest", inline: "center" }); // On a phone the row can hide a part of it.
  });
  onOpenOrClose(section, () => {
    if (section.open && (drawings.childElementCount === 0 || !hasLaterStickers())) showGroup(group.value as (typeof stickerGroups)[number]);
  });
  joinDrags(size, "Resize sticker");
  size.addEventListener("valuechange", ({ detail }) => picking.changeSticker("Resize sticker", { size: Number(detail.value) / 100 }));
  joinDrags(angle, "Turn sticker");
  angle.addEventListener("valuechange", ({ detail }) => picking.changeSticker("Turn sticker", { angle: Number(detail.value) }));
  mirror.addEventListener("click", () => picking.changeSticker("Mirror sticker", { isMirrored: picking.pickedSticker?.isMirrored ? undefined : true }));
  edge.addEventListener("checkedchange", ({ detail }) => picking.changeSticker("White edge", { hasEdge: detail.value === true || undefined }));

  field.maxLength = captionLimits.length;
  field.addEventListener("input", () => {
    const sticker = picking.pickedSticker;
    if (!sticker || usableCaption(field.value) === (sticker.words?.text ?? "")) return;
    let label = editing.history.gesture?.label;
    if (!label || !isTyping(label)) {
      label = sticker.words ? "Edit words" : "Add words";
      editing.startDrag(label);
    }
    picking.changeSticker(label, { words: { text: field.value, font: fontOf(sticker) } });
  });
  field.addEventListener("focus", () => picking.loadFonts());
  field.addEventListener("blur", () => {
    stopTyping();
    showWords(); // Without the spaces at the ends.
  });
  field.addEventListener("keydown", (event) => {
    if (!["Enter", "Escape"].includes(event.key) || event.isComposing) return;
    event.preventDefault();
    if (!event.repeat) element("collage").focus({ preventScroll: true });
  });
  element("stop-writing").addEventListener("click", () => field.blur());
  const fontChoice = createFontChoice(font, () => loadFonts(fontChoice.shown, true));
  font.addEventListener("valuechange", ({ detail }) => {
    const words = picking.pickedSticker?.words;
    if (words) picking.changeSticker("Font", { words: { ...words, font: detail.value as TextFont } });
  });

  /** New words look like the last ones. */
  const fontOf = ({ words }: CollageSticker): TextFont =>
    (words ?? editing.choices.stickers.findLast((sticker) => sticker.words)?.words ?? editing.choices.texts.at(-1))?.font ?? "montserrat";

  function showWords(): void {
    const sticker = picking.pickedSticker;
    const hasRoom = sticker !== undefined && stickerDrawings[sticker.drawing].room !== undefined;
    element("sticker-writing").hidden = !hasRoom;
    if (!hasRoom) return;
    const text = sticker.words?.text ?? "";
    // While someone types, a space at the end stays.
    if (document.activeElement === field ? usableCaption(field.value) !== text : field.value !== text) field.value = text;
    const wasHidden = font.hidden;
    font.hidden = !sticker.words;
    fontChoice.show(fontOf(sticker));
    if (wasHidden && sticker.words) loadFonts(fontChoice.shown, true);
  }

  function showGroup(name: (typeof stickerGroups)[number]): void {
    const ids = (Object.keys(stickerDrawings) as StickerDrawingId[]).filter((id) => stickerDrawings[id].group === name);
    areMissing.hidden = true;
    loadStickers(ids.map((drawing) => ({ drawing }))).catch(() => (areMissing.hidden = false));
    drawings.replaceChildren(...ids.map((id) => stickerButton(id, colorOf(stickerDrawings[id].color), true, `Add ${stickerDrawings[id].name.toLowerCase()}`, () => picking.addSticker(id))));
    showWhetherFull();
  }

  function showLaterDrawings(): void {
    if (drawings.childElementCount > 0) {
      const focused = [...drawings.children].indexOf(document.activeElement!);
      showGroup(group.value as (typeof stickerGroups)[number]);
      if (focused >= 0) (drawings.children[focused] as HTMLElement).focus({ preventScroll: true });
    }
    shownStickers = undefined; // The list has pictures of them too.
    show();
  }

  function showWhetherFull(): void {
    const hasRoom = editing.choices.stickers.length < stickerLimits.stickers;
    isFull.hidden = hasRoom;
    for (const button of drawings.querySelectorAll("button")) button.disabled = !hasRoom;
  }

  /** Then the arrow keys move it. */
  function stickerButton(drawing: StickerDrawingId, color: Color, hasEdge: boolean, label: string, onClick: () => void): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.ariaLabel = button.title = label;
    button.append(pictureOf(drawing, color, hasEdge));
    button.addEventListener("click", () => {
      onClick();
      element("collage").focus({ preventScroll: true });
    });
    return button;
  }

  /** Not during a drag, because the controls below move with it. */
  function showWhetherUnderText(): void {
    const { history: { gesture }, choices } = editing;
    const sticker = picking.pickedSticker;
    if (gesture || (choices === lookedAt[0] && sticker === lookedAt[1])) return;
    lookedAt = [choices, sticker];
    element("sticker-under-text").hidden = !picking.isStickerUnderText;
  }

  /** The stickers that fit a preset come first, and stay there when the person changes its look afterwards. */
  function showFitting(): void {
    const { presetId } = editing.choices;
    if (presetId === null || presetId === shownPreset) return;
    shownPreset = presetId;
    const fitting = fittingStickers[presetId];
    const items = stickerGroups.map((name) => group.querySelector(`[value=${name}]`)!);
    group.append(...items.sort((one, other) => Number(other.getAttribute("value") === fitting) - Number(one.getAttribute("value") === fitting)));
    if (!fitting || group.value === fitting) return;
    group.value = fitting;
    if (section.open) showGroup(fitting);
    else drawings.replaceChildren(); // Opening the section shows them.
  }

  function show(): void {
    showWhetherUnderText();
    showFitting();
    const { stickers } = editing.choices;
    const sticker = picking.pickedSticker;
    const hasNewColors = sticker !== undefined && section.open && swatches.isOutdated;
    if (sticker === shownSticker && stickers === shownStickers && !hasNewColors) return;
    if (sticker?.id !== shownSticker?.id && document.activeElement === field) stopTyping();
    if (sticker && sticker.id !== shownSticker?.id) {
      if (document.body.dataset.panel === "text") showPanel("stickers"); // Each has its own on a narrow screen.
      section.open = true;
    }
    const wasListed = !list.hidden && stickers === shownStickers;
    [shownSticker, shownStickers] = [sticker, stickers];
    summarize("sticker", stickers.length === 0 ? "None" : stickers.length === 1 ? stickerDrawings[stickers[0]!.drawing].name : `${stickers.length} stickers`);
    showWhetherFull();
    controls.hidden = sticker === undefined;
    list.hidden = sticker !== undefined || stickers.length === 0;
    if (!list.hidden && !wasListed) list.lastElementChild!.replaceChildren(...stickers.map(({ id, drawing, color, hasEdge, words }) => stickerButton(drawing, color, hasEdge === true, `${stickerDrawings[drawing].name}${words ? `: ${words.text}` : ""}`, () => picking.pick(id))));
    if (!sticker) return;
    showWords();
    swatches.show(hexOf(sticker.color));
    showWithin(size, Math.round(sticker.size * 200) / 2, Math.max(60, Math.ceil(sticker.size * 100)));
    const degrees = Math.round(sticker.angle);
    // Both ends are the same angle, so the slider stays at the one that it was dragged to.
    showWithin(angle, Math.abs(degrees) < 180 ? degrees : Number(angle.value) === -180 ? -180 : 180, 180);
    showPile();
    mirror.ariaPressed = `${sticker.isMirrored === true}`;
    if (edge.checked !== (sticker.hasEdge === true)) edge.checked = sticker.hasEdge === true;
  }

  return {
    show,
    showLaterDrawings,
    startTyping() {
      showPanel("stickers");
      section.open = true;
      show();
      field.focus({ preventScroll: true });
      field.setSelectionRange(field.value.length, field.value.length);
      field.scrollIntoView({ block: "nearest" });
    },
    goToControls() {
      showPanel("stickers");
      section.open = true;
      show();
      controls.scrollIntoView({ block: "nearest" });
      controls.querySelector<HTMLElement>("[type=radio]:checked, [type=color]")!.focus({ preventScroll: true });
    },
  };
}

function pictureOf(drawing: StickerDrawingId, color: Color, hasEdge: boolean): SVGSVGElement {
  const { box: [x, y, width, height] } = stickerDrawings[drawing];
  const parts = partsOfSticker(drawing);
  const picture = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  picture.setAttribute("viewBox", `${x - EDGE} ${y - EDGE} ${width + EDGE * 2} ${height + EDGE * 2}`);
  picture.setAttribute("aria-hidden", "true");
  const tones = stickerTones(color);
  const draw = (path: string, fill: string, stroke: string, line: number, opacity = 1) => {
    const shape = document.createElementNS("http://www.w3.org/2000/svg", "path");
    for (const [name, value] of Object.entries({ d: path, fill, stroke, "stroke-width": `${line}`, ...(opacity < 1 && { opacity: `${opacity}` }) })) shape.setAttribute(name, value);
    picture.append(shape);
  };
  if (hasEdge) for (const { path, line = 0 } of parts) draw(path, "none", "#fff", line + EDGE * 2);
  for (const { path, tone, opacity = 1, line } of parts) draw(path, line ? "none" : hexOf(tones[tone]), line ? hexOf(tones[tone]) : "none", line ?? 0, opacity);
  return picture;
}
