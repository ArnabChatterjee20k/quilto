import { isSame, wholeCanvas } from "@quilto/engine";
import type { Collage, Photo, PhotoCrop, PhotomosaicLayout, TilePlacements } from "@quilto/engine";
import type { Renderer } from "@quilto/renderer";
import { photomosaicIn } from "./collage-choices.ts";
import type { CollageChoices } from "./collage-choices.ts";
import type { Editing } from "./editing.ts";
import { cutByShape, formedPhotoId } from "./photomosaics.ts";
import { setText } from "./set-text.ts";
import { showWithin, slider } from "./settings.ts";
import type { SliderChanges } from "./settings.ts";

/** Photos offered at once. */
const MOST_OFFERED = 11;
/** With fewer photos, the note says that more would help. */
const FEW_PHOTOS = 60;
/** In CSS pixels. */
const OFFERED_SIZE = 44;
const PREVIEW = { width: 44, height: 34 };
const STARTING_LIKENESS = 0.25;
/** In CSS pixels, after scrolling: above the layouts, for the ring of the chosen one, and below the photos. */
const [ROOM_ABOVE, ROOM_BELOW] = [6, 8];

/** For screen readers. Its photo is near what they just used. */
export const PHOTOMOSAIC_FAILED = "The photomosaic couldn’t be made. Choose its photo again to try once more";
export const PHOTOMOSAIC_NOT_LOADED = "A part of Quilto couldn’t be loaded. Check your connection";

export interface PanelMosaicPhotos {
  readonly isImporting: boolean;
  cropOf(photoId: string): PhotoCrop | undefined;
  nameOf(photoId: string): string;
  shapeOf(photoId: string): Pick<Photo, "width" | "height"> | undefined;
  /** For `known` in a photomosaic that the person chooses now. */
  known(layout: PhotomosaicLayout): number;
  /** The one to begin with when none is picked. */
  propose(): string | undefined;
}

/** What decides about a photomosaic, in the Layout section. */
export interface PhotomosaicPanel {
  /** As it was the last time, but formed by the picked photo if there is one. */
  layoutToStart(): PhotomosaicLayout;
  /** Only for the photos that can be shown. Returns what to say when it says something new about the photo that is formed. */
  show(choices: CollageChoices, photoIds: readonly string[], state: "being made" | "made" | "failed" | "not loaded"): string | undefined;
  /** Offers the photo that is picked in the collage first. */
  showPicked(photoId: string | undefined): void;
  /** Puts the mosaic on the layout's button. */
  showPreview(collage: Collage, tiles: TilePlacements): void;
}

export function createPhotomosaicPanel(editing: Editing, renderer: Renderer, photos: PanelMosaicPhotos, changesInDrags: SliderChanges): PhotomosaicPanel {
  const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
  const [panel, choicesArea, note, preview] = [element("photomosaic"), element("formed-photos"), element("photomosaic-note"), element<HTMLCanvasElement>("photomosaic-preview")];
  /** Over the collage, because the settings can be closed. */
  const failure = element("mosaic-failed");
  const likeness = slider("likeness");
  const offerToTurn = element("cut-by-shape");
  const cutOff = offerToTurn.firstElementChild!;
  /** The photo for which that was said. */
  let saidFor: string | undefined;
  let last: PhotomosaicLayout | undefined;
  let pickedId: string | undefined;
  let shown: Parameters<PhotomosaicPanel["show"]> | undefined;
  let offered: { readonly id: string; readonly input: HTMLInputElement; readonly picture: HTMLCanvasElement; readonly mark: HTMLElement }[] = [];
  /** What the pictures show, so they are drawn once. */
  let drawnFor = "";

  changesInDrags(likeness, "Strength of the picture", (value) => {
    const mosaic = photomosaicIn(editing.choices);
    return mosaic ? { layout: { ...mosaic, likeness: value / 100 } } : {};
  });

  offerToTurn.querySelector("button")!.addEventListener("click", () => {
    element("turn-size").click(); // The same step as in the Size section.
    offered.find(({ input }) => input.checked)?.input.focus(); // This button goes away.
  });

  failure.querySelector("button")!.addEventListener("click", () => offered.find(({ input }) => input.checked)?.input.click());

  const chosenNow = (layout: PhotomosaicLayout): PhotomosaicLayout => ({ ...layout, known: photos.known(layout) });

  let shownWidth = 0;
  // When it comes into sight, and when the window changes. Not when only its height changes, because the person can have scrolled meanwhile.
  new ResizeObserver(() => {
    if (panel.clientWidth === shownWidth) return;
    shownWidth = panel.clientWidth;
    if (shownWidth > 0) scrollToOffered();
  }).observe(panel);

  /** On a phone the photos to choose from are below the layouts. Scrolls only as far as the layouts, or what `stays` is, stay in sight. */
  function scrollToOffered(stays: Element = panel.closest("details")!.querySelector("#layout")!): void {
    const settings = panel.closest("aside")!;
    const around = settings.getBoundingClientRect();
    const missing = (offerToTurn.hidden ? choicesArea : offerToTurn).getBoundingClientRect().bottom + ROOM_BELOW - around.bottom;
    const most = stays.getBoundingClientRect().top - ROOM_ABOVE - around.top;
    settings.scrollTop += Math.max(0, Math.min(missing, most));
  }

  /** The picked photo is first and marked, but forms the mosaic only once it is chosen here. Taking photos away leaves the others where they are. */
  function offer(formedId: string, photoIds: readonly string[]): void {
    const there = new Set(photoIds);
    const before = offered.map(({ id }) => id).filter((id) => there.has(id));
    const ids = [...new Set([...(pickedId !== undefined && there.has(pickedId) ? [pickedId] : []), ...(before.includes(formedId) ? [] : [formedId]), ...before, ...photoIds])].slice(0, MOST_OFFERED);
    if (!ids.includes(formedId)) ids[MOST_OFFERED - 1] = formedId;
    if (ids.length === offered.length && ids.every((id, i) => id === offered[i]!.id)) return;
    const hadFocus = choicesArea.contains(document.activeElement);
    const known = new Map(offered.map((one) => [one.id, one]));
    offered = ids.map((id) => known.get(id) ?? optionFor(id));
    choicesArea.replaceChildren(...offered.map(({ input }) => input.parentElement!));
    if (hadFocus) offered.find(({ id }) => id === formedId)?.input.focus();
  }

  function optionFor(id: string): (typeof offered)[number] {
    const [label, input, picture, mark] = [document.createElement("label"), document.createElement("input"), document.createElement("canvas"), document.createElement("span")];
    input.type = "radio";
    input.name = "formed-photo";
    input.ariaLabel = photos.nameOf(id);
    label.title = photos.nameOf(id);
    mark.textContent = "Picked";
    label.append(input, picture, mark);
    // Browsers send no click for one that is chosen already.
    input.addEventListener("keydown", (event) => {
      if (!input.checked || event.repeat || (event.key !== " " && event.key !== "Enter")) return;
      event.preventDefault();
      input.click();
    });
    // Also when it is chosen already: by now more can be known about the photos.
    input.addEventListener("click", () => {
      const mosaic = photomosaicIn(editing.choices);
      if (!mosaic) return;
      const now = chosenNow({ ...mosaic, photoId: id });
      if (!isSame({ known: 0, ...mosaic, photoId: formedPhotoId(editing.choices.photoIds, mosaic) }, now)) editing.change("Photo that the others form", { layout: now });
    });
    return { id, input, picture, mark };
  }

  /** With the thumbnails that are on the graphics card already. */
  async function drawOffered(): Promise<void> {
    const ids = offered.map(({ id }) => id);
    const wanted = JSON.stringify([ids, devicePixelRatio]);
    if (photos.isImporting || wanted === drawnFor) return;
    drawnFor = wanted;
    const size = Math.round(OFFERED_SIZE * devicePixelRatio);
    const canvas = { width: size * ids.length, height: size };
    const placements = Float32Array.from(ids.flatMap((_, i) => [i * size, 0, size, size]));
    const collage: Collage = { canvas, layout: { kind: "grid", columns: ids.length }, margin: 0, gap: 0, cornerRadius: 0, background: { kind: "transparent" } };
    const pictures = offered;
    const image = await renderer.drawApart(canvas.width, canvas.height, collage, ids, placements, undefined, ids.map(photos.cropOf));
    if (!image) return void (drawnFor = "");
    pictures.forEach(({ picture }, i) => {
      picture.width = picture.height = size;
      picture.getContext("2d")!.putImageData(image, -i * size, 0);
    });
  }

  const self: PhotomosaicPanel = {
    layoutToStart() {
      const { photoIds } = editing.choices;
      const former = last && photoIds.includes(last.photoId) ? last.photoId : undefined;
      return chosenNow({
        likeness: STARTING_LIKENESS, gap: 0, corners: 0, seed: 1, lockedAt: {}, ...last, kind: "photomosaic",
        photoId: pickedId ?? former ?? photos.propose() ?? "",
      });
    },
    show(...now) {
      const [choices, photoIds, state] = (shown = now);
      const mosaic = photomosaicIn(choices);
      panel.hidden = mosaic === undefined;
      failure.hidden = !mosaic || photoIds.length === 0 || !(state === "failed" || state === "not loaded");
      setText(failure.querySelector("span")!, state === "not loaded" ? `${PHOTOMOSAIC_NOT_LOADED}.` : "The photomosaic couldn’t be made.");
      if (photoIds.length === 0) preview.hidden = true;
      preview.previousElementSibling!.toggleAttribute("hidden", !preview.hidden);
      if (!mosaic || photoIds.length === 0) return (saidFor = undefined);
      last = mosaic;
      const formedId = formedPhotoId(photoIds, mosaic)!;
      offer(formedId, photoIds);
      for (const { id, input, mark } of offered) {
        input.checked = id === formedId;
        mark.hidden = id !== pickedId;
        input.ariaDescription = mark.hidden ? null : mark.textContent;
      }
      const shape = photos.shapeOf(formedId);
      const cut = shape && cutByShape(shape, photos.cropOf(formedId), choices, photoIds.length);
      const isNew = offerToTurn.hidden && cut !== undefined;
      offerToTurn.hidden = cut === undefined;
      if (cut !== undefined) cutOff.textContent = `About ${cut < 0.95 ? Math.round(cut * 10) * 10 : Math.min(99, Math.round(cut * 100))}% is cut off.`;
      if (isNew && choicesArea.contains(document.activeElement)) scrollToOffered(choicesArea);
      element("more-to-form").hidden = photoIds.length <= MOST_OFFERED;
      void drawOffered();
      showWithin(likeness, Math.round(mosaic.likeness * 100), 100);
      const text = state === "being made" ? "Finding the best place for each photo…"
        : state === "made" && photoIds.length < FEW_PHOTOS ? "This gets better with more photos. It looks best from about 200 on." : "";
      note.textContent = text;
      note.hidden = text === "";
      const cutId = cut === undefined ? undefined : formedId;
      if (state === "being made" || saidFor === cutId) return undefined;
      saidFor = cutId;
      return cutId && cutOff.textContent!;
    },
    showPicked(photoId) {
      if (photoId === pickedId) return;
      pickedId = photoId;
      if (shown) self.show(...shown);
    },
    showPreview(collage, { photoIds, placements, angles, tints }) {
      const whole = wholeCanvas(collage);
      const scale = Math.min(PREVIEW.width / whole.width, PREVIEW.height / whole.height) * devicePixelRatio * 2;
      const [width, height] = [whole.width, whole.height].map((side) => Math.max(1, Math.round(side * scale))) as [number, number];
      void renderer.drawApart(width, height, collage, photoIds, placements, angles, photoIds.map(photos.cropOf), undefined, tints).then((image) => {
        if (!image) return;
        [preview.width, preview.height] = [width, height];
        preview.getContext("2d")!.putImageData(image, 0, 0);
        preview.hidden = false;
        preview.previousElementSibling!.toggleAttribute("hidden", true);
      });
    },
  };
  return self;
}
