import "@ui-sdk/web/checkbox";
import "@ui-sdk/web/segmented-control";
import { collagePresets, lookOf, photoColors, placePhotos, shuffledLook, shuffledPhotos } from "@quilto/engine";
import type { CanvasSize, Collage, CollageLook, Photo, PhotoColor } from "@quilto/engine";
import type { Renderer } from "@quilto/renderer";
import { collageFrom } from "./collage-choices.ts";
import type { CollageChoices } from "./collage-choices.ts";
import type { Editing } from "./editing.ts";
import type { PhotoLibrary } from "./photo-library.ts";

/** In CSS pixels. */
const PREVIEW_HEIGHT = 84;
/** Enough to show what a preset does. More would be too small to see. */
const PHOTOS_IN_PREVIEW = 12;
/** Photos that the colors come from, spread over the collage, and the side of the square they are drawn in. */
const PHOTOS_FOR_COLORS = 100;
const COLORS_SIZE = 160;

export interface PresetStrip {
  /** Marks the preset in use, and looks whether the previews still show what choosing one does. Call it after every change. */
  show(choices: CollageChoices): void;
  /**
   * Draws one outdated preview, with the thumbnails already on the GPU. Returns whether it did: the renderer then needs
   * its collage and view back. Only right before drawing the collage, so that nobody sees it.
   */
  drawNext(): boolean;
  /** Whether `drawNext` may have something to draw. */
  readonly isOutdated: boolean;
}

/** Presets with the person's own photos in them, Shuffle, and what both of them leave alone. */
export function createPresetStrip(
  canvas: HTMLCanvasElement, renderer: Renderer, editing: Editing, library: PhotoLibrary, announce: (text: string) => void, requestFrame: () => void,
): PresetStrip {
  const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
  const strip = element<HTMLElementTagNameMap["ui-segmented-control"]>("preset-strip");
  const [keepLayout, keepBackground] = ["keep-layout", "keep-background"].map((id) => element<HTMLElementTagNameMap["ui-checkbox"]>(id)) as [Checkbox, Checkbox];
  const previews = collagePresets.map((preset) => {
    const item = document.createElement("ui-segmented-control-item");
    item.value = preset.id;
    const picture = document.createElement("canvas");
    const name = document.createElement("span");
    name.textContent = preset.name;
    item.ariaLabel = preset.name;
    item.append(picture, name);
    return { preset, item, picture, drawnFor: "" };
  });
  strip.append(...previews.map(({ item }) => item));

  /** Which preset made these choices. Later choices with the same look keep it. */
  const presetOf = new WeakMap<CollageChoices, string>();
  let shown = editing.choices;
  presetOf.set(shown, "gallery");
  /** The photos in the previews. They stay the same while they are in the collage, so Shuffle doesn't change every preview. */
  let sample: readonly Photo[] = [];
  let colors: readonly PhotoColor[] = [];
  let colorsOf: ReadonlySet<string> = new Set();
  let isOutdated = false;
  /** Drawn, but still on their way from the graphics card. */
  let readsUnderway = 0;

  const lookNow = ({ layout, gap, margin, corners, background }: CollageChoices): CollageLook => ({ layout, gap, margin, corners, background });

  /** The look without what stays as it is. */
  function chosenPart({ layout, gap, margin, corners, background }: CollageLook): Partial<CollageLook> {
    return { corners, ...(keepLayout.checked ? {} : { layout, gap, margin }), ...(keepBackground.checked ? {} : { background }) };
  }

  strip.addEventListener("valuechange", (event) => {
    const { preset } = previews.find(({ item }) => item.value === event.detail.value)!;
    const count = library.photosOf(editing.choices.photoIds).length;
    editing.change(`${preset.name} preset`, chosenPart(lookOf(preset, count, colors)));
    presetOf.set(editing.choices, preset.id);
    show(editing.choices);
  });
  element("shuffle").addEventListener("click", () => {
    const { choices } = editing;
    const count = library.photosOf(choices.photoIds).length;
    const keep = { layout: keepLayout.checked === true, background: keepBackground.checked === true };
    editing.change("Shuffle", {
      ...shuffledLook(lookNow(choices), count, colors, keep, Math.random),
      photoIds: shuffledPhotos(choices.photoIds, choices.lockedPhotoIds, Math.random),
    });
    announce("Shuffled");
  });
  for (const keep of [keepLayout, keepBackground]) keep.addEventListener("checkedchange", () => queueMicrotask(() => show(editing.choices)));
  // A mouse wheel only turns up and down.
  strip.addEventListener("wheel", (event) => {
    if (event.deltaX === 0 && !event.ctrlKey) strip.scrollLeft += event.deltaY;
  }, { passive: true });

  function show(choices: CollageChoices): void {
    const name = presetOf.get(shown);
    if (name && !presetOf.has(choices) && hasSameLook(choices, shown)) presetOf.set(choices, name);
    shown = choices;
    const current = previews.find(({ preset }) => preset.id === presetOf.get(choices));
    if (strip.value !== (current?.preset.id ?? null)) strip.value = current?.preset.id ?? null;
    element("preset-name").textContent = current?.preset.name ?? "Your own mix";
    isOutdated = true;
    showBusy();
    requestFrame();
  }

  function drawNext(): boolean {
    // With Keep layout on, previews follow the sliders, but only once they are let go.
    if (!isOutdated || editing.history.gesture) return false;
    // Nothing can be drawn now. The frame after that changes comes back here.
    if (canvas.width === 0 || canvas.height === 0 || canvas.getContext("webgl2")?.isContextLost()) return false;
    const photos = library.photosOf(shown.photoIds);
    const isImporting = library.progress.total > 0;
    if (photos.length === 0) return false;
    sample = sampleOf(photos, sample);
    if (isImporting && !sample.every(({ id }) => library.hasThumbnail(id))) return false;
    const loaded = photos.filter(({ id }) => library.hasThumbnail(id));
    // While photos are still arriving, the first ones have to do.
    const hasColors = isImporting ? loaded.some(({ id }) => colorsOf.has(id)) : loaded.length === colorsOf.size && loaded.every(({ id }) => colorsOf.has(id));
    if (!hasColors) {
      colorsOf = new Set(loaded.map(({ id }) => id));
      findColors(loaded);
      requestFrame();
      return true;
    }
    for (const preview of previews) {
      const choices = { ...shown, ...chosenPart(lookOf(preview.preset, sample.length, colors)) };
      const drawnFor = JSON.stringify([choices.size, lookNow(choices), sample, devicePixelRatio]);
      if (preview.drawnFor === drawnFor) continue;
      preview.drawnFor = drawnFor;
      const collage = collageFrom(choices, sample.length);
      const height = Math.round(PREVIEW_HEIGHT * devicePixelRatio);
      drawAndRead(collage, sample, Math.round((height * collage.canvas.width) / collage.canvas.height), height, (image) => {
        if (preview.drawnFor !== drawnFor) return; // A newer one is on its way.
        if (!image) {
          preview.drawnFor = "";
          isOutdated = true;
          return;
        }
        preview.picture.width = image.width;
        preview.picture.height = image.height;
        preview.picture.getContext("2d")!.putImageData(image, 0, 0);
      });
      requestFrame();
      return true;
    }
    isOutdated = false;
    showBusy();
    return false;
  }

  /**
   * Draws in the corner of the collage's own canvas and reads that back, so it takes no decoding and no thumbnails of its
   * own. The picture is smaller than asked when the canvas is.
   */
  function drawAndRead(collage: Collage, photos: readonly Photo[], width: number, height: number, onRead: (image: ImageData | undefined) => void): void {
    const fit = Math.min(1, canvas.width / width, canvas.height / height);
    renderer.setCollage(collage, photos.map(({ id }) => id), placePhotos(photos, collage));
    renderer.setView({ scale: (width * fit) / collage.canvas.width / devicePixelRatio, offsetX: 0, offsetY: 0 });
    renderer.draw();
    readsUnderway++;
    void renderer.readDrawing(Math.max(1, Math.floor(width * fit)), Math.max(1, Math.floor(height * fit))).then((image) => {
      readsUnderway--;
      onRead(image);
      showBusy();
    });
  }

  function findColors(photos: readonly Photo[]): void {
    const count = Math.min(PHOTOS_FOR_COLORS, photos.length);
    const spreadOut = Array.from({ length: count }, (_, i) => photos[Math.floor((i * photos.length) / count)]!);
    const size: CanvasSize = { width: COLORS_SIZE, height: COLORS_SIZE };
    const collage: Collage = { canvas: size, layout: { kind: "grid", columns: "auto" }, margin: 0, gap: 0, cornerRadius: 0, background: { kind: "transparent" } };
    const from = colorsOf;
    drawAndRead(collage, spreadOut, COLORS_SIZE, COLORS_SIZE, (image) => {
      if (colorsOf !== from) return;
      if (!image) {
        colorsOf = new Set();
        isOutdated = true;
        return;
      }
      colors = photoColors([{ width: image.width, height: image.height, pixels: image.data }]);
      show(editing.choices);
    });
  }

  function showBusy(): void {
    const isBusy = `${isOutdated || readsUnderway > 0}`;
    if (strip.ariaBusy !== isBusy) strip.ariaBusy = isBusy;
  }

  return {
    show,
    drawNext,
    get isOutdated() {
      return isOutdated;
    },
  };
}

type Checkbox = HTMLElementTagNameMap["ui-checkbox"];

/** The photos from before that are still there, and then the first others. */
function sampleOf(photos: readonly Photo[], before: readonly Photo[]): readonly Photo[] {
  const byId = new Map(photos.map((photo) => [photo.id, photo]));
  const kept = before.map(({ id }) => byId.get(id)).filter((photo) => photo !== undefined);
  const keptIds = new Set(kept.map(({ id }) => id));
  return [...kept, ...photos.filter(({ id }) => !keptIds.has(id)).slice(0, PHOTOS_IN_PREVIEW)].slice(0, PHOTOS_IN_PREVIEW);
}

function hasSameLook(one: CollageChoices, other: CollageChoices): boolean {
  return one.layout === other.layout && one.gap === other.gap && one.margin === other.margin && one.corners === other.corners && one.background === other.background;
}
