import "@ui-sdk/web/segmented-control";
import { stickerDrawings, stickerGroups, stickerLimits, stickerTones } from "@quilto/engine";
import type { CollageSticker, Color, PhotoColor, StickerDrawingId } from "@quilto/engine";
import { colorOf, hexOf } from "./background-choices.ts";
import { createColorSwatches } from "./color-swatches.ts";
import type { Editing } from "./editing.ts";
import { showWithin, slider, summarize } from "./settings.ts";
import type { JoinDrags } from "./settings.ts";
import { EDGE } from "./sticker-drawing.ts";
import type { TextPicking } from "./text-picking.ts";

const plainColors: readonly (readonly [name: string, hex: string])[] = [
  ["Red", "#ee5a63"], ["Orange", "#f08a3c"], ["Yellow", "#f6b032"], ["Green", "#5aa860"], ["Teal", "#3e9f91"], ["Light blue", "#8cc4ee"],
  ["Blue", "#5877d4"], ["Purple", "#8c60b3"], ["Pink", "#de78a8"], ["White", "#ffffff"], ["Ink", "#1b1b1c"],
];
const groupNames: Readonly<Record<(typeof stickerGroups)[number], string>> = { love: "Hearts", party: "Party", travel: "Travel", seasons: "Seasons", words: "Words" };

export interface StickerPanel {
  /** Puts the picked sticker in the controls, or lists the stickers there are. */
  show(): void;
  /** Goes to what can be changed about the picked sticker. */
  goToControls(): void;
}

/** The stickers section: drawings to add, and what the picked one looks like. */
export function createStickerPanel(editing: Editing, picking: TextPicking, joinDrags: JoinDrags, photoColors: () => readonly PhotoColor[], showPanel: (name: string) => void): StickerPanel {
  const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
  const section = element("sticker-section") as HTMLDetailsElement;
  const group = element<HTMLElementTagNameMap["ui-segmented-control"]>("sticker-group");
  const [drawings, controls, list, isFull] = ["sticker-drawings", "sticker-controls", "sticker-list", "stickers-full"].map((id) => element(id)) as [HTMLElement, HTMLElement, HTMLElement, HTMLElement];
  const [size, angle] = [slider("sticker-size"), slider("sticker-angle")];
  const mirror = element<HTMLButtonElement>("mirror-sticker");
  const edge = element<HTMLElementTagNameMap["ui-checkbox"]>("sticker-edge");
  const swatches = createColorSwatches(element("sticker-colors"), plainColors, photoColors, editing, () => "Sticker color", (hex) => picking.changeSticker("Sticker color", { color: colorOf(hex) }));
  let shownSticker: CollageSticker | undefined;
  let shownStickers: readonly CollageSticker[] | undefined;

  for (const name of stickerGroups) {
    const item = document.createElement("ui-segmented-control-item");
    item.value = name;
    item.textContent = groupNames[name];
    group.append(item);
  }
  group.value = stickerGroups[0];
  group.addEventListener("valuechange", ({ detail }) => showGroup(detail.value as (typeof stickerGroups)[number]));
  section.addEventListener("toggle", () => {
    if (section.open && drawings.childElementCount === 0) showGroup(stickerGroups[0]);
  });
  joinDrags(size, "Resize sticker");
  size.addEventListener("valuechange", ({ detail }) => picking.changeSticker("Resize sticker", { size: Number(detail.value) / 100 }));
  joinDrags(angle, "Turn sticker");
  angle.addEventListener("valuechange", ({ detail }) => picking.changeSticker("Turn sticker", { angle: Number(detail.value) }));
  mirror.addEventListener("click", () => picking.changeSticker("Mirror sticker", { isMirrored: picking.pickedSticker!.isMirrored ? undefined : true }));
  edge.addEventListener("checkedchange", ({ detail }) => picking.changeSticker("White edge", { hasEdge: detail.value === true || undefined }));

  function showGroup(name: (typeof stickerGroups)[number]): void {
    const ids = (Object.keys(stickerDrawings) as StickerDrawingId[]).filter((id) => stickerDrawings[id].group === name);
    drawings.replaceChildren(...ids.map((id) => stickerButton(id, colorOf(stickerDrawings[id].color), true, `Add ${stickerDrawings[id].name.toLowerCase()}`, () => picking.addSticker(id))));
    showWhetherFull();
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

  function show(): void {
    const { stickers } = editing.choices;
    const sticker = picking.pickedSticker;
    const hasNewColors = sticker !== undefined && section.open && swatches.isOutdated;
    if (sticker === shownSticker && stickers === shownStickers && !hasNewColors) return;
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
    if (!list.hidden && !wasListed) list.lastElementChild!.replaceChildren(...stickers.map(({ id, drawing, color, hasEdge }) => stickerButton(drawing, color, hasEdge === true, stickerDrawings[drawing].name, () => picking.pick(id))));
    if (!sticker) return;
    swatches.show(hexOf(sticker.color));
    showWithin(size, Math.round(sticker.size * 200) / 2, Math.max(60, Math.ceil(sticker.size * 100)));
    const degrees = Math.round(sticker.angle);
    // Both ends are the same angle, so the slider stays at the one that it was dragged to.
    showWithin(angle, Math.abs(degrees) < 180 ? degrees : Number(angle.value) === -180 ? -180 : 180, 180);
    mirror.ariaPressed = `${sticker.isMirrored === true}`;
    if (edge.checked !== (sticker.hasEdge === true)) edge.checked = sticker.hasEdge === true;
  }

  return {
    show,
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
  const { box: [x, y, width, height], parts } = stickerDrawings[drawing];
  const picture = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  picture.setAttribute("viewBox", `${x - EDGE} ${y - EDGE} ${width + EDGE * 2} ${height + EDGE * 2}`);
  picture.setAttribute("aria-hidden", "true");
  const tones = stickerTones(color);
  const draw = (path: string, fill: string, stroke: string, line: number) => {
    const shape = document.createElementNS("http://www.w3.org/2000/svg", "path");
    for (const [name, value] of Object.entries({ d: path, fill, stroke, "stroke-width": `${line}` })) shape.setAttribute(name, value);
    picture.append(shape);
  };
  if (hasEdge) for (const { path, line = 0 } of parts) draw(path, "none", "#fff", line + EDGE * 2);
  for (const { path, tone, line } of parts) draw(path, line ? "none" : hexOf(tones[tone]), line ? hexOf(tones[tone]) : "none", line ?? 0);
  return picture;
}
