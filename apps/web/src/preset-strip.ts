import "@ui-sdk/web/checkbox";
import "@ui-sdk/web/segmented-control";
import { collagePresets, lookOf, placePhotos, shuffledLook, shuffledPhotos } from "@quilto/engine";
import type { Collage, CollageLook, Photo, PhotoColor, Thumbnail } from "@quilto/engine";
import type { Renderer } from "@quilto/renderer";
import type { BackgroundPictures } from "./background-pictures.ts";
import { collageFrom, gapFor } from "./collage-choices.ts";
import type { CollageChoices } from "./collage-choices.ts";
import type { Editing } from "./editing.ts";
import type { PhotoLibrary } from "./photo-library.ts";

/** In CSS pixels. */
const PREVIEW_HEIGHT = 84;
/** Enough to show what a preset does. More would be too small to see. */
const PHOTOS_IN_PREVIEW = 12;

export interface PresetStrip {
  /** Marks the preset in use, and looks whether the previews still show what choosing one does. Call it after every change. */
  show(choices: CollageChoices): void;
  /** The picture of the current background has arrived or got sharper. */
  noteBackgroundPicture(): void;
  /**
   * Draws one outdated preview, with the thumbnails already on the GPU. Returns whether it did: the renderer then needs
   * its collage and view back. Only right before drawing the collage, so that nobody sees it.
   */
  drawNext(): boolean;
  /** Whether `drawNext` may have something to draw. */
  readonly isOutdated: boolean;
}

/** Presets with the person's own photos in them, Shuffle, and what both of them leave alone. `onBackground` runs when one of them chose the background. */
export function createPresetStrip(
  canvas: HTMLCanvasElement, renderer: Renderer, editing: Editing, library: PhotoLibrary, backgrounds: BackgroundPictures, announce: (text: string) => void,
  requestFrame: () => void, onBackground: () => void,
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
  /** Previews on their way from the graphics card, and colors from the worker. */
  let underway = 0;

  /** The look without what stays as it is. */
  function chosenPart({ layout, gap, margin, corners, background }: CollageLook): Partial<CollageLook> {
    return { corners, ...(keepLayout.checked ? {} : { layout, gap, margin }), ...(keepBackground.checked ? {} : { background }) };
  }

  strip.addEventListener("valuechange", (event) => {
    const { preset } = previews.find(({ item }) => item.value === event.detail.value)!;
    const count = library.photosOf(editing.choices.photoIds).length;
    editing.change(`${preset.name} preset`, chosenPart(lookOf(preset, count, colors)));
    presetOf.set(editing.choices, preset.id);
    if (!keepBackground.checked) onBackground();
    show(editing.choices);
  });
  element("shuffle").addEventListener("click", () => {
    const { choices } = editing;
    const count = library.photosOf(choices.photoIds).length;
    const keep = { layout: keepLayout.checked === true, background: keepBackground.checked === true };
    editing.change("Shuffle", {
      ...chosenPart(shuffledLook({ ...choices, gap: gapFor(choices, count) }, count, colors, keep, Math.random)),
      photoIds: shuffledPhotos(choices.photoIds, choices.lockedPhotoIds, Math.random),
    });
    if (!keep.background) onBackground();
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
    const samples = new Map(photos.flatMap(({ id }) => {
      const picture = library.pictureOf(id);
      return picture ? [[id, picture.sample]] : [];
    }));
    // While photos are still arriving, the first ones have to do.
    const hasColors = isImporting ? [...samples.keys()].some((id) => colorsOf.has(id)) : samples.size === colorsOf.size && [...samples.keys()].every((id) => colorsOf.has(id));
    if (!hasColors) {
      void findColors(samples);
      return false;
    }
    for (const preview of previews) {
      const choices = { ...shown, ...chosenPart(lookOf(preview.preset, sample.length, colors)) };
      const collage = collageFrom(choices, sample.length);
      const drawnFor = JSON.stringify([collage, sample, devicePixelRatio]);
      if (preview.drawnFor === drawnFor) continue;
      preview.drawnFor = drawnFor;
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
    underway++;
    void renderer.readDrawing(Math.max(1, Math.floor(width * fit)), Math.max(1, Math.floor(height * fit))).then((image) => {
      underway--;
      onRead(image);
      showBusy();
    });
  }

  async function findColors(samples: ReadonlyMap<string, Thumbnail>): Promise<void> {
    const from = (colorsOf = new Set(samples.keys()));
    if (samples.size > 0) {
      underway++;
      const found = await backgrounds.findColors([...samples.values()]);
      underway--;
      if (colorsOf !== from) return;
      colors = found;
    }
    show(editing.choices);
  }

  function showBusy(): void {
    const isBusy = `${isOutdated || underway > 0}`;
    if (strip.ariaBusy !== isBusy) strip.ariaBusy = isBusy;
  }

  return {
    show,
    noteBackgroundPicture() {
      if (!keepBackground.checked) return;
      for (const preview of previews) preview.drawnFor = "";
      show(editing.choices);
    },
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
