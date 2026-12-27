import { coverCrop, movePhotoInFrame, photoZoomLimits, usablePhotoZoom, zoomPhotoInFrame } from "@quilto/engine";
import type { Outline, Photo, PhotoCrop, Point, View } from "@quilto/engine";
import { withCrop } from "./collage-choices.ts";
import type { CollageChoices } from "./collage-choices.ts";
import type { Editing } from "./editing.ts";
import type { ScreenBox } from "./photo-picking.ts";
import type { Slider, SliderChanges } from "./settings.ts";

const LABEL = "Crop photo";
/** Wheel steps closer together than this are one undo step. */
const WHEEL_PAUSE_MS = 400;
/** Part of the frame that an arrow key moves the photo by. */
const KEY_STEP = 0.02;
const KEY_ZOOM = 1.1;
/** The slider goes from 0 to this. Each step enlarges the photo by the same factor. */
const SLIDER_STEPS = 100;

/** The photo being cropped, as it is on screen. */
export interface CroppedPhoto {
  /** With its crop, or with its faces when the person chose none. */
  photoOf(photoId: string): Photo | undefined;
  /** The part of the photo that shows. */
  boxOf(photoId: string): (ScreenBox & { readonly cornerRadius: number }) | undefined;
  /** Of every frame. */
  readonly outline: Outline;
  /** All of the photo, also what its frame cuts off. */
  wholeBoxOf(photoId: string): ScreenBox | undefined;
  /** Shows a small photo larger and one outside the window in it, until `goBack`. */
  comeCloser(photoId: string): void;
  goBack(): void;
  /** Another photo is being cropped, or none is any more. */
  changed(): void;
}

/** Choosing which part of one photo its frame shows. Everything outside the frame is dimmed meanwhile. */
export interface PhotoCropping {
  /** Undefined when no photo is being cropped. */
  readonly photoId: string | undefined;
  start(photoId: string): void;
  stop(): void;
  /** Whether a point is on the photo, with what is cut off. */
  isOnPhoto(at: Point): boolean;
  /** Drags and pinches. `at` is from the canvas element's top left. */
  startDrag(at: Point): void;
  dragTo(at: Point): void;
  /** Goes on with a drag that one finger began. */
  startPinch(at: Point): void;
  /** Moves and zooms by what two fingers did since the last time. */
  pinch(dx: number, dy: number, factor: number, at: Point): void;
  endDrag(): void;
  putBack(): void;
  wheel(factor: number, at: Point): void;
  /** Returns whether the key does something here. The caller makes a held key one undo step. */
  press(key: string): boolean;
  /** Only right after drawing. */
  showMarks(): void;
}

const DIRECTIONS: Record<string, Point> = {
  ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 },
};

export function createPhotoCropping(editing: Editing, shown: CroppedPhoto, changesInDrags: SliderChanges, announce: (text: string) => void): PhotoCropping {
  const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
  const toolbar = element("crop-toolbar");
  const slider = toolbar.querySelector<Slider>("ui-slider")!;
  const resetButton = element<HTMLButtonElement>("reset-crop");
  const frame = element("crop-frame");
  const whole = element("crop-whole");
  const note = element("crop-note");

  let photoId: string | undefined;
  /** The photo as it was when the drag began, so rounding doesn't add up and the photo waits at its edge for the pointer. */
  let drag: { photo: Photo; from: Point } | undefined;
  let wheelTimer: ReturnType<typeof setTimeout> | undefined;

  /** What a crop was made of that only zoomed. Zooming on starts there, so the slider comes back to where it was. */
  const zoomedFrom = new WeakMap<PhotoCrop, PhotoCrop>();

  /** What the person chose, without the faces that were found. */
  const cropNow = () => (photoId === undefined ? undefined : editing.choices.crops[photoId]);

  function photoNow(): Photo | undefined {
    return photoId === undefined ? undefined : shown.photoOf(photoId);
  }

  /** Runs `next` with the photo and its frame. The frame is in screen pixels, so the view is already in it. */
  function change(next: (photo: Photo, frame: ScreenBox, view: View) => PhotoCrop, photo = photoNow()): void {
    const box = photo && shown.boxOf(photo.id);
    if (!box) return;
    const crop = next(photo, box, { scale: 1, offsetX: 0, offsetY: 0 });
    editing.change(LABEL, { crops: withCrop(editing.choices.crops, photo.id, withPlace({ ...photo.crop, ...crop }, photo, box)) });
  }

  /** Writes down what the crop shows, so that faces found later don't move it. Without a zoom or a place it isn't a crop. */
  function withPlace(crop: PhotoCrop, { width, height }: Photo, box: ScreenBox): PhotoCrop {
    if (crop.zoom <= 1 && crop.x == null && crop.y == null) return { zoom: crop.zoom };
    const [x, y, partWidth, partHeight] = coverCrop(width, height, box.width, box.height, crop, shown.outline);
    // Where nothing is cut off, there is no place to choose. Rounding can leave a little.
    const place = (chosen: number | undefined, start: number, part: number, length: number) => chosen ?? (length - part > length * 1e-9 ? (start + part / 2) / length : undefined);
    const [placeX, placeY] = [place(crop.x, x, partWidth, width), place(crop.y, y, partHeight, height)];
    return { zoom: crop.zoom, ...(placeX !== undefined && { x: placeX }), ...(placeY !== undefined && { y: placeY }) };
  }

  /** Keeps the middle of what shows, or the same part of what is cut off when no place was chosen. */
  function cropsWithZoom(zoom: number): CollageChoices["crops"] {
    const [{ crops }, photo, now] = [editing.choices, photoNow(), cropNow()];
    const box = photo && shown.boxOf(photo.id);
    if (!box) return crops;
    if (zoom < 1 + 1e-9) zoom = 1; // Plus and minus equally often can leave a little.
    const from = (now && zoomedFrom.get(now)) ?? photo.crop ?? { zoom: 1 };
    const crop = withPlace({ ...from, zoom }, photo, box);
    if (crop.x !== from.x || crop.y !== from.y) zoomedFrom.set(crop, from);
    return withCrop(crops, photo.id, crop);
  }

  const fromMiddle = ({ x, y, width, height }: ScreenBox, at: Point): Point => ({ x: at.x - x - width / 2, y: at.y - y - height / 2 });
  const zoomAt = (factor: number, at: Point) => change((photo, box, view) => zoomPhotoInFrame(photo, box, box.angle, view, factor, fromMiddle(box, at), shown.outline));
  const zoomFrom = (value: number) => photoZoomLimits.max ** (value / SLIDER_STEPS);

  function endWheel(): void {
    if (wheelTimer === undefined) return;
    clearTimeout(wheelTimer);
    wheelTimer = undefined;
    editing.endDrag();
  }
  // Whatever comes next begins its own undo step, and must not be ended by the wheel's pause.
  for (const type of ["pointerdown", "keydown", "blur"] as const) addEventListener(type, endWheel, { capture: true });

  slider.max = SLIDER_STEPS;
  slider.format = (value) => `${Math.round(zoomFrom(value) * 100)} %`;
  changesInDrags(slider, LABEL, (value) => ({ crops: cropsWithZoom(zoomFrom(value)) }));
  resetButton.addEventListener("click", () => {
    editing.change("Reset crop", { crops: withCrop(editing.choices.crops, photoId!, undefined) });
    announce("Crop reset");
  });

  function startDrag(at: Point): void {
    endWheel();
    const photo = photoNow();
    if (!photo) return;
    drag = { photo, from: at };
    editing.startDrag(LABEL);
  }

  function endDrag(): void {
    endWheel();
    if (drag) editing.endDrag();
    drag = undefined;
  }

  return {
    get photoId() {
      return photoId;
    },
    start(id) {
      photoId = id;
      shown.comeCloser(id);
      announce("Drag the photo or use the arrow keys to move it. Plus and minus zoom. Escape when you are done.");
      shown.changed();
    },
    stop() {
      if (photoId === undefined) return;
      endDrag();
      photoId = undefined;
      shown.goBack();
      shown.changed();
    },
    isOnPhoto(at) {
      const box = photoId === undefined ? undefined : shown.wholeBoxOf(photoId);
      if (!box) return false;
      const { x, y } = fromMiddle(box, at);
      const radians = (-box.angle * Math.PI) / 180;
      return Math.abs(x * Math.cos(radians) - y * Math.sin(radians)) <= box.width / 2
        && Math.abs(x * Math.sin(radians) + y * Math.cos(radians)) <= box.height / 2;
    },
    startDrag,
    dragTo(at) {
      if (drag) change((photo, box, view) => movePhotoInFrame(photo, box, box.angle, view, at.x - drag!.from.x, at.y - drag!.from.y, shown.outline), drag.photo);
    },
    startPinch(at) {
      if (!drag) startDrag(at);
    },
    pinch(dx, dy, factor, at) {
      if (!drag) return; // Undo ended it.
      change((photo, box, view) => movePhotoInFrame(photo, box, box.angle, view, dx, dy, shown.outline));
      zoomAt(factor, at);
    },
    endDrag,
    putBack() {
      if (drag) editing.cancelDrag();
      endDrag();
    },
    wheel(factor, at) {
      if (drag) return;
      if (wheelTimer === undefined) editing.startDrag(LABEL);
      clearTimeout(wheelTimer);
      wheelTimer = setTimeout(endWheel, WHEEL_PAUSE_MS);
      zoomAt(factor, at);
    },
    press(key) {
      const direction = DIRECTIONS[key];
      const before = editing.choices.crops;
      if (direction) {
        change((photo, box, view) => {
          const step = Math.min(box.width, box.height) * KEY_STEP;
          return movePhotoInFrame(photo, box, box.angle, view, direction.x * step, direction.y * step, shown.outline);
        });
        if (editing.choices.crops === before) announce("The photo ends here");
      } else if (key === "+" || key === "=" || key === "-") {
        const zoom = usablePhotoZoom({ zoom: usablePhotoZoom(cropNow()) * (key === "-" ? 1 / KEY_ZOOM : KEY_ZOOM) });
        editing.change(LABEL, { crops: cropsWithZoom(zoom) });
        announce(`Zoom ${Math.round(zoom * 100)} %`);
      } else return false;
      return true;
    },
    showMarks() {
      const [box, wholeBox] = photoId === undefined ? [] : [shown.boxOf(photoId), shown.wholeBoxOf(photoId)];
      toolbar.hidden = frame.hidden = whole.hidden = note.hidden = !box || !wholeBox;
      if (!box || !wholeBox) return;
      for (const [mark, { x, y, width, height, angle }] of [[frame, box], [whole, wholeBox]] as const) {
        mark.style.transform = `translate(${x}px, ${y}px) rotate(${angle}deg)`;
        mark.style.width = `${width}px`;
        mark.style.height = `${height}px`;
      }
      frame.toggleAttribute("data-is-hexagon", shown.outline === "hexagon");
      frame.style.borderRadius = `${Math.min(box.cornerRadius, box.width / 2, box.height / 2)}px`;
      const isWholeShown = wholeBox.width < box.width + 1 && wholeBox.height < box.height + 1;
      const text = isWholeShown ? "Zoom in to move the photo" : "Drag the photo to move it";
      if (note.textContent !== text) note.textContent = text;
      const value = Math.round((Math.log(usablePhotoZoom(cropNow())) / Math.log(photoZoomLimits.max)) * SLIDER_STEPS);
      if (slider.value !== value) slider.value = value;
      resetButton.disabled = cropNow() === undefined;
    },
  };
}
