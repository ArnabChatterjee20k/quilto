import "@ui-sdk/web/checkbox";
import "@ui-sdk/web/segmented-control";
import { collagePresets, cornerRadiusOf, lookOf, outlineOf, photoShadow, placeLayout, placeTiles, shuffledLook, shuffledPhotos } from "@quilto/engine";
import type { Collage, CollageLook, Photo, PhotoColor, PhotosToSuit, Thumbnail, TilePlacements } from "@quilto/engine";
import type { Renderer } from "@quilto/renderer";
import type { BackgroundPictures } from "./background-pictures.ts";
import { collageFrom, gapFor, photosInPlaces, withSpacesFor } from "./collage-choices.ts";
import type { CollageChoices } from "./collage-choices.ts";
import type { Editing } from "./editing.ts";
import type { Freeform } from "./freeform.ts";
import { outlinePath } from "./outline-path.ts";
import type { PhotoLibrary } from "./photo-library.ts";
import type { JoinDrags } from "./settings.ts";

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
  /** The main colors of the photos, also for texts. The same list until they change. */
  readonly photoColors: readonly PhotoColor[];
}

/** So much time without a change, and previews are drawn again. They would slow down changes that follow each other quickly. */
const PAUSE_MS = 300;

/** Presets with the person's own photos in them, Shuffle, and what both of them leave alone. `onBackground` runs when one of them chose the background. */
export function createPresetStrip(
  canvas: HTMLCanvasElement, renderer: Renderer, editing: Editing, freeform: Freeform, joinDrags: JoinDrags, library: PhotoLibrary, backgrounds: BackgroundPictures, announce: (text: string) => void,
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
  /** The photos in the previews: the first ones, in the collage's order. With this few photos, the big one here is the big one there. */
  let sample: readonly Photo[] = [];
  let colors: readonly PhotoColor[] = [];
  let colorsOf: ReadonlySet<string> = new Set();
  let colorsFoundFor: readonly string[] | undefined;
  let isOutdated = false;
  /** Runs while changes follow each other. */
  let pause: number | undefined;
  /** Previews on their way from the graphics card, and colors from the worker. */
  let underway = 0;

  const photosToSuit = (photos: readonly Photo[]): PhotosToSuit => ({ ids: photos.map(({ id }) => id), count: editing.choices.photoIds.length, colors });

  /** The look without what stays as it is. */
  function chosenPart({ layout, gap, margin, corners, photoStyle, background }: CollageLook): Partial<CollageChoices> {
    return { corners, photoStyle, ...(editing.choices.keepLayout ? {} : { layout, gap, margin, isFreeform: false, arrangement: freeform.kept }), ...(keepBackground.checked ? {} : { background }) };
  }

  function choose(presetId: string): void {
    const { preset } = previews.find(({ item }) => item.value === presetId)!;
    editing.change("Preset", chosenPart(lookOf(preset, photosToSuit(library.photosOf(editing.choices.photoIds)))));
    presetOf.set(editing.choices, presetId);
    if (!keepBackground.checked) onBackground();
    show(editing.choices);
  }
  joinDrags(strip, "Preset");
  strip.addEventListener("valuechange", (event) => choose(String(event.detail.value)));
  // The marked preset can give something else by now: other photos have come, or it was chosen with a Keep box on.
  const chooseAgain = ({ target }: Event) => {
    const item = (target as HTMLElement).closest("ui-segmented-control-item");
    if (item && item.value === strip.value) choose(item.value);
  };
  strip.addEventListener("click", chooseAgain);
  strip.addEventListener("keydown", (event) => {
    if (event.key === " " || event.key === "Enter") chooseAgain(event);
  });
  element("shuffle").addEventListener("click", () => {
    const { choices } = editing;
    const photos = library.photosOf(choices.photoIds);
    const keep = { layout: choices.keepLayout, background: keepBackground.checked === true };
    const keepsPlaces = choices.isFreeform && choices.keepLayout; // The person put each photo where it is.
    // The space between photos means nothing then, so it mustn't keep them from getting round corners.
    const gap = keepsPlaces ? Math.max(1, gapFor(choices, photos.length)) : gapFor(choices, photos.length);
    const { enlargedPhotoId } = choices;
    const staying = enlargedPhotoId !== null && photos[0]?.id === enlargedPhotoId ? [...choices.lockedPhotoIds, enlargedPhotoId] : choices.lockedPhotoIds;
    editing.change("Shuffle", {
      ...chosenPart(shuffledLook({ ...choices, gap }, photosToSuit(photos), keep, Math.random)),
      ...(keepsPlaces ? {} : { photoIds: shuffledPhotos(choices.photoIds, staying, Math.random), placesTaken: {} }),
    });
    if (!keep.background) onBackground();
    announce("Shuffled");
  });
  keepLayout.addEventListener("checkedchange", (event) => editing.change("Keep layout", { keepLayout: event.detail.value === true }));
  keepBackground.addEventListener("checkedchange", () => queueMicrotask(() => show(editing.choices)));
  // A mouse wheel only turns up and down.
  strip.addEventListener("wheel", (event) => {
    if (event.deltaX === 0 && !event.ctrlKey) strip.scrollLeft += event.deltaY;
  }, { passive: true });

  function show(choices: CollageChoices): void {
    const name = presetOf.get(shown);
    if (name && !presetOf.has(choices) && hasSameLook(choices, withSpacesFor(shown, choices.photoIds))) presetOf.set(choices, name);
    shown = choices;
    if (keepLayout.checked !== choices.keepLayout) keepLayout.checked = choices.keepLayout;
    const current = previews.find(({ preset }) => preset.id === presetOf.get(choices));
    if (strip.value !== (current?.preset.id ?? null)) strip.value = current?.preset.id ?? null;
    element("preset-name").textContent = current?.preset.name ?? "Your own mix";
    isOutdated = true;
    showBusy();
    clearTimeout(pause);
    pause = window.setTimeout(() => {
      pause = undefined;
      requestFrame();
    }, PAUSE_MS);
  }

  function drawNext(): boolean {
    // With Keep layout on, previews follow the sliders, but only once they are let go.
    if (!isOutdated || editing.history.gesture) return false;
    // On a narrow screen the settings can be in its place. The frame after it comes back draws them.
    if (!strip.checkVisibility()) {
      findColorsForTexts();
      return false;
    }
    // Nothing can be drawn now. The frame after that changes comes back here.
    if (canvas.width === 0 || canvas.height === 0 || canvas.getContext("webgl2")?.isContextLost()) return false;
    const photos = photosInPlaces(library.photosOf(shown.photoIds), shown);
    const isImporting = library.progress.total > 0;
    if (photos.length === 0) return false;
    const keepsPlaces = shown.isFreeform && shown.keepLayout;
    // While photos are still arriving, some land between the first ones. Previews wait with those until the import is done.
    if (keepsPlaces) sample = photos;
    else if (!isImporting || sample.length < PHOTOS_IN_PREVIEW || !isInOrder(sample, photos)) sample = photos.slice(0, PHOTOS_IN_PREVIEW);
    if (isImporting && !sample.every(({ id }) => library.hasThumbnail(id))) return false;
    const samples = samplesOf(photos);
    // While photos are still arriving, the first ones have to do.
    const hasColors = isImporting ? [...samples.keys()].some((id) => colorsOf.has(id)) : samples.size === colorsOf.size && [...samples.keys()].every((id) => colorsOf.has(id));
    if (!hasColors) {
      void findColors(samples);
      return false;
    }
    // Only the drawing waits. A preset that is clicked meanwhile needs the colors.
    if (pause !== undefined) return false;
    const places = JSON.stringify([keepsPlaces ? freeform.arrangement : sample, sample.map(({ id }) => shown.crops[id])]);
    for (const preview of previews) {
      const chosen = { ...shown, ...chosenPart(lookOf(preview.preset, photosToSuit(photos))) };
      // As wide next to the photos as in the collage, where they are smaller. So as much of the background shows.
      const choices = { ...chosen, gap: Math.round(gapFor(chosen, shown.photoIds.length) * Math.sqrt(shown.photoIds.length / sample.length)) };
      const fromChoices = collageFrom(choices, sample.length);
      const collage = keepsPlaces ? { ...fromChoices, outline: freeform.arrangement.outline ?? "rectangle" as const } : fromChoices;
      const drawnFor = JSON.stringify([collage, devicePixelRatio]) + places;
      if (preview.drawnFor === drawnFor) continue;
      preview.drawnFor = drawnFor;
      const height = Math.round(PREVIEW_HEIGHT * devicePixelRatio);
      const placed = keepsPlaces ? placeTiles(freeform.arrangement, collage.canvas) : placeLayout(sample, collage);
      drawAndRead(collage, placed, Math.round((height * collage.canvas.width) / collage.canvas.height), height, async (image) => {
        if (preview.drawnFor !== drawnFor) return; // A newer one is on its way.
        if (!image) {
          preview.drawnFor = "";
          isOutdated = true;
          return;
        }
        // The renderer holds one background picture, and that is the collage's own. So another photo comes from the worker.
        const behind = choices.background.kind === "photo" && !keepBackground.checked
          ? await backgrounds.drawWhole(choices.background, collage.canvas, { width: image.width, height: image.height }) : null;
        if (preview.drawnFor !== drawnFor) return behind?.close();
        preview.picture.width = image.width;
        preview.picture.height = image.height;
        preview.picture.getContext("2d")!.putImageData(image, 0, 0);
        if (behind) drawBehind(preview.picture, behind, placed, collage);
        behind?.close();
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
  function drawAndRead(collage: Collage, { photoIds, placements, angles }: TilePlacements, width: number, height: number, onRead: (image: ImageData | undefined) => Promise<void>): void {
    const fit = Math.min(1, canvas.width / width, canvas.height / height);
    renderer.setCollage(collage, photoIds, placements, angles, photoIds.map((id) => shown.crops[id]));
    renderer.setView({ scale: (width * fit) / collage.canvas.width / devicePixelRatio, offsetX: 0, offsetY: 0 });
    renderer.draw();
    underway++;
    void renderer.readDrawing(Math.max(1, Math.floor(width * fit)), Math.max(1, Math.floor(height * fit))).then(onRead).finally(() => {
      underway--;
      showBusy();
    });
  }

  function samplesOf(photos: readonly Photo[]): Map<string, Thumbnail> {
    return new Map(photos.flatMap(({ id }) => {
      const picture = library.pictureOf(id);
      return picture ? [[id, picture.sample]] : [];
    }));
  }

  /** Texts offer them also while the previews don't show. Once for each list of photos, after an import. */
  function findColorsForTexts(): void {
    if (library.progress.total > 0 || shown.photoIds === colorsFoundFor || shown.photoIds.length === 0) return;
    colorsFoundFor = shown.photoIds;
    const samples = samplesOf(library.photosOf(shown.photoIds));
    if (samples.size !== colorsOf.size || [...samples.keys()].some((id) => !colorsOf.has(id))) void findColors(samples);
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
    // A frame may have drawn the previews with the old colors meanwhile.
    isOutdated = true;
    showBusy();
    requestFrame();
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
    get photoColors() {
      return colors;
    },
  };
}

type Checkbox = HTMLElementTagNameMap["ui-checkbox"];

/** Puts the background behind the photos in the picture, and their shadows on it. */
function drawBehind(picture: HTMLCanvasElement, background: ImageBitmap, { placements, angles }: TilePlacements, collage: Collage): void {
  const { photoStyle } = collage;
  const { width, height } = picture;
  const context = picture.getContext("2d")!;
  const front = new OffscreenCanvas(width, height);
  front.getContext("2d")!.drawImage(picture, 0, 0);
  context.save();
  context.drawImage(background, 0, 0);
  const photos = new Path2D();
  const scale = width / collage.canvas.width;
  const [outline, cornerRadius] = [outlineOf(collage), cornerRadiusOf(collage)];
  for (let i = 0; i < placements.length; i += 4) {
    const [x, y, photoWidth, photoHeight] = placements.subarray(i, i + 4) as unknown as [number, number, number, number];
    const photo = outlinePath(outline, photoWidth, photoHeight, cornerRadius);
    const turned = new Path2D();
    turned.addPath(photo, new DOMMatrix().scale(scale).translate(x + photoWidth / 2, y + photoHeight / 2).rotate(angles[i / 4]!));
    photos.addPath(turned);
    if (photoStyle?.shadow) {
      const { deviation, distance } = photoShadow(photoWidth, photoHeight, photoStyle.shadow);
      context.shadowColor = `rgb(0 0 0 / ${photoStyle.shadow.strength})`;
      context.shadowBlur = deviation * 2 * scale;
      // Cast from outside the picture, or the shape itself would show as a dark line around the photo.
      context.shadowOffsetX = width * 3;
      context.shadowOffsetY = distance * scale;
      const outside = new Path2D();
      outside.addPath(turned, new DOMMatrix().translate(-width * 3, 0));
      context.fill(outside);
    }
  }
  context.shadowColor = "transparent";
  context.clip(photos);
  context.drawImage(front, 0, 0);
  context.restore();
}

/** Whether all of `some` are among `photos`, in the same order. */
function isInOrder(some: readonly Photo[], photos: readonly Photo[]): boolean {
  let found = 0;
  for (const { id } of photos) if (id === some[found]?.id) found++;
  return found === some.length;
}

function hasSameLook(one: CollageChoices, other: CollageChoices): boolean {
  return one.layout === other.layout && one.isFreeform === other.isFreeform && one.gap === other.gap && one.margin === other.margin && one.corners === other.corners && JSON.stringify(one.photoStyle) === JSON.stringify(other.photoStyle) && one.background === other.background;
}
