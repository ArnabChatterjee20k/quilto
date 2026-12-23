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
    return { preset, item, context: picture.getContext("2d")!, drawnFor: "" };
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
  const setOutdated = (value: boolean) => {
    isOutdated = value;
    if (strip.ariaBusy !== `${value}`) strip.ariaBusy = `${value}`;
  };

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
    setOutdated(true);
    requestFrame();
  }

  function drawNext(): boolean {
    // With Keep layout on, previews follow the sliders, but only once they are let go.
    if (!isOutdated || editing.history.gesture) return false;
    const photos = library.photosOf(shown.photoIds);
    const isImporting = library.progress.total > 0;
    if (photos.length === 0) return false;
    sample = sampleOf(photos, sample);
    if (isImporting && !sample.every(({ id }) => library.hasThumbnail(id))) return false;
    if (colorsOf.size !== photos.length || !photos.every(({ id }) => colorsOf.has(id))) {
      colors = findColors(photos.filter(({ id }) => library.hasThumbnail(id)));
      // While photos are still arriving, the first ones have to do.
      colorsOf = new Set(photos.map(({ id }) => id));
      requestFrame();
      return true;
    }
    for (const preview of previews) {
      const choices = { ...shown, ...chosenPart(lookOf(preview.preset, sample.length, colors)) };
      const drawnFor = JSON.stringify([choices.size, lookNow(choices), sample, devicePixelRatio]);
      if (preview.drawnFor === drawnFor) continue;
      preview.drawnFor = drawnFor;
      const collage = collageFrom(choices, sample.length);
      drawInto(preview.context, collage, sample, PREVIEW_HEIGHT * (collage.canvas.width / collage.canvas.height), PREVIEW_HEIGHT);
      requestFrame();
      return true;
    }
    setOutdated(false);
    return false;
  }

  /** Draws in the corner of the collage's own canvas and copies that, so previews cost no memory on the GPU and no decoding. */
  function drawInto(context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, collage: Collage, photos: readonly Photo[], cssWidth: number, cssHeight: number, pixelRatio = devicePixelRatio): void {
    const width = (context.canvas.width = Math.round(cssWidth * pixelRatio));
    const height = (context.canvas.height = Math.round(cssHeight * pixelRatio));
    // A window can be so small that the preview is larger than the canvas.
    const fit = Math.min(1, canvas.width / width, canvas.height / height);
    renderer.setCollage(collage, photos.map(({ id }) => id), placePhotos(photos, collage));
    renderer.setView({ scale: (width * fit) / collage.canvas.width / devicePixelRatio, offsetX: 0, offsetY: 0 });
    renderer.draw();
    context.drawImage(canvas, 0, 0, width * fit, height * fit, 0, 0, width, height);
  }

  function findColors(photos: readonly Photo[]): readonly PhotoColor[] {
    const count = Math.min(PHOTOS_FOR_COLORS, photos.length);
    const spreadOut = Array.from({ length: count }, (_, i) => photos[Math.floor((i * photos.length) / count)]!);
    const context = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true })!;
    const size: CanvasSize = { width: COLORS_SIZE, height: COLORS_SIZE };
    drawInto(context, { canvas: size, layout: { kind: "grid", columns: "auto" }, margin: 0, gap: 0, cornerRadius: 0, background: { kind: "transparent" } }, spreadOut, COLORS_SIZE, COLORS_SIZE, 1);
    const { width, height, data } = context.getImageData(0, 0, COLORS_SIZE, COLORS_SIZE);
    return photoColors([{ width, height, pixels: data }]);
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
