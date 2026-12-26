import { writeOnButton } from "./button-words.ts";
import { whenReadable } from "./kept-originals.ts";
import type { LargePhoto, LookRequest } from "./look-worker.ts";
import { noteFailures } from "./new-version.ts";
import { isBeyondDetail, isEnough, largestFactor, LEAST_LARGEST_FACTOR, neededPart, placeInArea, WHOLE, zoomed } from "./photo-zoom.ts";
import type { NeededPart, Size, Zoom } from "./photo-zoom.ts";

/** What it needs to know about the photos, and what people do there. */
export interface LookedAtPhotos {
  fileOf(photoId: string): File;
  /** As far as it is known. */
  sizeOf(photoId: string): Size;
  /** For the moment until the large one is there. */
  smallPictureOf(photoId: string): Promise<ImageData | undefined>;
  /** Until then, the small picture is only a grey tile. */
  hasSmallPicture(photoId: string): boolean;
  go(step: -1 | 1): void;
  tick(): void;
  remove(): void;
  leave(): void;
}

/**
 * One photo, as large as its area allows, made from the original. It can be zoomed, and then only
 * the part that shows is made. The photos beside it are read ahead at the same zoom and place, so three pictures are in memory at most.
 */
export interface PhotoLook {
  readonly isOpen: boolean;
  /** Opens it, or goes on to another photo. */
  show(photoId: string, before: string | undefined, after: string | undefined, title: string, isTicked: boolean): void;
  /** Photos that are being added can have arrived. */
  noteArrivals(): void;
  close(): void;
}

/** A place for one large photo. The three of them take turns. */
interface Slot {
  readonly element: HTMLElement;
  /** Lies under the large one, where that doesn't reach yet. */
  readonly small: HTMLCanvasElement;
  readonly large: HTMLCanvasElement;
  photoId: string | undefined;
  /** The small one is a grey tile, because the photo is still being added. */
  isGrey: boolean;
  /** What the large one has of the photo. */
  part: NeededPart | undefined;
  /** Of the original, once it was read. */
  original: Size | undefined;
  /** What the large one was asked for. The same isn't read again. */
  asked: { readonly area: Size; readonly zoom: Zoom } | undefined;
  isUnreadable: boolean;
  /** 0 is in sight, -1 and 1 are beside it. */
  at: number;
}

/** A finger that went this part of the width goes on to the next photo. */
const FAR_ENOUGH = 0.2;
/** So does a quick one, after this many pixels. */
const FLICK = 30;
const FLICK_MS = 300;
/** A swipe goes this many times as far sideways as up or down. */
const SIDEWAYS = 1.5;
/** A press on Remove that begins sooner after a photo appeared was meant for the one before it. */
const SEEN_MS = 300;
/** Two taps this close together, in time and in CSS pixels, zoom in or out. */
const DOUBLE_TAP_MS = 350;
const DOUBLE_TAP_REACH = 40;
const TAP_REACH = 10;
/** By a key or a button. */
const ZOOM_STEP = 1.5;
/** So much of the area a key moves the photo. */
const MOVE_STEP = 0.2;
/** In `localStorage`: how often people were told that they can pinch. */
const TOLD_TO_PINCH = "quilto-told-to-pinch";
const TOLD_OFTEN_ENOUGH = 3;
/** While the zoom changes, the original isn't read more often. */
const READ_EVERY_MS = 120;

export function createPhotoLook(photos: LookedAtPhotos): PhotoLook {
  const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
  const [section, area, title] = [element("photo-look"), element("look-photos"), element("look-title")];
  const [beforeButton, afterButton, tickButton] = ["look-before", "look-after", "look-tick"].map((id) => element<HTMLButtonElement>(id)) as [HTMLButtonElement, HTMLButtonElement, HTMLButtonElement];
  const [zoomOutButton, zoomInButton] = [element<HTMLButtonElement>("look-zoom-out"), element<HTMLButtonElement>("look-zoom-in")];
  const slots = [...area.querySelectorAll<HTMLElement>(".slot")].map((slot): Slot => {
    const [small, large] = [...slot.children] as [HTMLCanvasElement, HTMLCanvasElement];
    return { element: slot, small, large, photoId: undefined, isGrey: false, part: undefined, original: undefined, asked: undefined, isUnreadable: false, at: 0 };
  });
  let isOpen = false;
  let worker: Worker | undefined;
  /** The photo that the worker makes now. One at a time, because an original takes much memory. */
  let underway: string | undefined;
  /** Since when the current photo can be seen, also as its small copy. */
  let seenSince = Infinity;
  let removePressedAt = 0;
  let press: { readonly pointerId: number; readonly x: number; readonly y: number; readonly startedAt: number } | undefined;
  let zoom = WHOLE;
  /** Fingers and mouse buttons on the photo, where they were last. */
  const pointers = new Map<number, { x: number; y: number }>();
  /** A tap that a second one can follow. */
  let tapped: { readonly at: number; readonly x: number; readonly y: number } | undefined;
  let reading: ReturnType<typeof setTimeout> | undefined;
  /** Until the first touch. */
  let mayTellToPinch = false;

  function transfer(canvas: HTMLCanvasElement, bitmap: ImageBitmap | null): void {
    if (bitmap) [canvas.width, canvas.height] = [bitmap.width, bitmap.height]; // Its size on the page comes from these.
    (canvas.getContext("bitmaprenderer") as ImageBitmapRenderingContext).transferFromImageBitmap(bitmap);
    canvas.hidden = !bitmap;
  }

  function empty(slot: Slot): void {
    transfer(slot.small, null);
    transfer(slot.large, null);
    slot.photoId = slot.part = slot.original = slot.asked = undefined;
    slot.isGrey = slot.isUnreadable = false;
    delete slot.element.dataset.photo;
  }

  function noteSeen(): void {
    const slot = slots.find(({ at, photoId }) => at === 0 && photoId !== undefined);
    if (slot && (slot.isUnreadable || slot.element.dataset.photo)) seenSince = Math.min(seenSince, performance.now());
  }

  const slotOf = (photoId: string) => slots.find((slot) => slot.photoId === photoId);
  const slotInSight = () => slots.find(({ at, photoId }) => at === 0 && photoId !== undefined);
  const sizeOf = (slot: Slot) => slot.original ?? photos.sizeOf(slot.photoId!);
  const areaSize = (): Size => ({ width: Math.round(area.clientWidth * devicePixelRatio), height: Math.round(area.clientHeight * devicePixelRatio) });

  /** Puts both pictures of each slot where they belong at this zoom. */
  function place(): void {
    const room = areaSize();
    if (room.width === 0 || room.height === 0) return;
    const put = (canvas: HTMLCanvasElement, x: number, y: number, width: number, height: number) => {
      const scale = [width / canvas.width, height / canvas.height].map((side) => side / devicePixelRatio);
      canvas.style.transform = `translate(${x / devicePixelRatio}px, ${y / devicePixelRatio}px) scale(${scale})`;
    };
    for (const slot of slots) {
      if (slot.photoId === undefined) continue;
      const size = sizeOf(slot);
      const { x, y, width, height } = placeInArea(size, room, zoom);
      const scale = width / size.width;
      const { part } = slot;
      put(slot.small, x, y, width, height);
      if (part) put(slot.large, x + part.x * scale, y + part.y * scale, part.width * scale, part.height * scale);
      const isCovered = part && isEnough({ ...part, scale: 1 }, { ...neededPart(size, room, zoom, 0), scale: 1 });
      slot.small.style.visibility = isCovered ? "hidden" : ""; // It would show through a photo that isn't opaque.
    }
    const inSight = slotInSight();
    area.dataset.zoomed = zoomNow() > 1 ? "in" : inSight ? "can" : "";
    const focused = document.activeElement;
    zoomOutButton.disabled = zoomNow() <= 1;
    zoomInButton.disabled = !inSight || zoomNow() >= largestFactor(sizeOf(inSight), room);
    if ((focused === zoomOutButton && zoomOutButton.disabled) || (focused === zoomInButton && zoomInButton.disabled)) section.focus({ preventScroll: true }); // The keys go on.
    // Without zooming, it would only make people doubt a fine photo.
    element("look-no-more").hidden = !inSight?.original || zoomNow() <= 1 || !isBeyondDetail(inSight.original, room, zoom);
    if (inSight?.part) tellToPinch();
  }

  /** Not where `localStorage` is closed to the page, or it would come every time. */
  function tellToPinch(): void {
    if (!mayTellToPinch) return;
    mayTellToPinch = false;
    try {
      const times = Number(localStorage.getItem(TOLD_TO_PINCH));
      if (times >= TOLD_OFTEN_ENOUGH) return;
      localStorage.setItem(TOLD_TO_PINCH, `${times + 1}`);
      element("look-hint").hidden = false;
    } catch {}
  }

  const middleOfArea = () => ({ x: area.clientWidth / 2, y: area.clientHeight / 2 });

  function zoomStep(isIn: boolean): void {
    zoomTo(zoomNow() * (isIn ? ZOOM_STEP : 1 / ZOOM_STEP), middleOfArea());
  }

  /** Of the photo in sight, which can have too few pixels for the zoom of the others. */
  function zoomNow(): number {
    const inSight = slotInSight();
    return inSight ? Math.min(zoom.factor, largestFactor(sizeOf(inSight), areaSize())) : 1;
  }

  /** `from` and `to` are in CSS pixels of the area. Goes on from what shows, also when that is less than the zoom of other photos. */
  function zoomTo(factor: number, from: { x: number; y: number }, to = from): void {
    const inSight = slotInSight();
    if (!inSight) return;
    const inPixels = ({ x, y }: { x: number; y: number }) => ({ x: x * devicePixelRatio, y: y * devicePixelRatio });
    zoom = zoomed(sizeOf(inSight), areaSize(), zoom, factor, inPixels(from), inPixels(to));
    place();
    readSoon();
  }

  function readSoon(): void {
    reading ??= setTimeout(() => {
      reading = undefined;
      readNext();
    }, READ_EVERY_MS);
  }

  function showNote(): void {
    element("look-note").hidden = !slots.some(({ at, photoId, isUnreadable }) => at === 0 && photoId !== undefined && isUnreadable);
  }

  /** The one in sight first, then the ones beside it. */
  function readNext(): void {
    if (!isOpen || underway !== undefined) return;
    const room = areaSize();
    if (room.width === 0 || room.height === 0) return;
    const isWanted = (slot: Slot) => {
      if (slot.photoId === undefined || slot.isUnreadable || (slot.at !== 0 && pointers.size > 0)) return false;
      if (slot.part && isEnough(slot.part, neededPart(sizeOf(slot), room, zoom, 0))) return false;
      return slot.asked?.zoom !== zoom || slot.asked.area.width !== room.width || slot.asked.area.height !== room.height;
    };
    const next = slots.filter(isWanted).toSorted((a, b) => Math.abs(a.at) - Math.abs(b.at) || b.at - a.at)[0];
    if (!next) return;
    const photoId = next.photoId!;
    next.asked = { area: room, zoom };
    underway = photoId;
    if (!worker) {
      worker = noteFailures(new Worker(new URL("./look-worker.ts", import.meta.url), { type: "module" }));
      worker.onmessage = ({ data }: MessageEvent<LargePhoto>) => receive(data);
      // A worker that crashed or failed to start never answers again.
      worker.onerror = () => {
        const failed = underway;
        stopWorker();
        if (failed !== undefined) receive({ photoId: failed });
      };
    }
    const asked = worker;
    whenReadable(photos.fileOf(photoId), (file) => asked.postMessage({ photoId, file, area: room, zoom } satisfies LookRequest));
  }

  function receive({ photoId, read }: LargePhoto): void {
    underway = undefined;
    const slot = slotOf(photoId);
    if (!slot) read?.bitmap.close(); // The person went on.
    else if (read) {
      transfer(slot.large, read.bitmap);
      [slot.part, slot.original] = [read.part, read.original];
      slot.element.dataset.photo = "large";
      noteSeen();
      place();
    } else {
      slot.isUnreadable = true;
      noteSeen();
      showNote();
    }
    readNext();
  }

  function stopWorker(): void {
    worker?.terminate();
    worker = underway = undefined;
  }

  async function showSmall(slot: Slot, photoId: string): Promise<void> {
    const isGrey = slot.isGrey = !photos.hasSmallPicture(photoId);
    const isWaiting = () => slot.photoId === photoId && slot.isGrey === isGrey;
    const image = await photos.smallPictureOf(photoId);
    if (!image || !isWaiting()) return;
    const bitmap = await createImageBitmap(image);
    if (!isWaiting()) return bitmap.close();
    transfer(slot.small, bitmap);
    slot.element.dataset.photo ??= "small"; // The large one can be there first, but only with a part of the photo.
    noteSeen();
    place();
  }

  function drag(dx: number): void {
    area.style.setProperty("--dragged", `${dx}px`);
  }

  function letGo(): void {
    press = undefined;
    delete area.dataset.dragged;
    drag(0);
  }

  const buttonFor = (step: number) => (step < 0 ? beforeButton : afterButton);
  const canGo = (step: number) => step !== 0 && !buttonFor(step).disabled;
  function go(step: -1 | 1): void {
    if (canGo(step)) photos.go(step);
  }

  // Else the browser takes a swipe for the start of a scroll, and the tap on a button right after it for the end of that.
  area.addEventListener("touchstart", (event) => event.preventDefault(), { passive: false });
  /** How far the finger went sideways. 0 while it goes more up or down. */
  const swiped = ({ clientX, clientY }: PointerEvent) => (Math.abs(clientX - press!.x) > SIDEWAYS * Math.abs(clientY - press!.y) ? clientX - press!.x : 0);
  const inArea = ({ clientX, clientY }: MouseEvent) => {
    const { left, top } = area.getBoundingClientRect();
    return { x: clientX - left, y: clientY - top };
  };
  const middleAndSpan = () => {
    const [a, b] = [...pointers.values()] as [{ x: number; y: number }, { x: number; y: number } | undefined];
    return b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, span: Math.hypot(a.x - b.x, a.y - b.y) } : { ...a, span: 0 };
  };

  function noteTap(event: PointerEvent): void {
    const { x, y } = inArea(event);
    const { timeStamp } = event;
    const isSecond = tapped && timeStamp - tapped.at < DOUBLE_TAP_MS && Math.hypot(x - tapped.x, y - tapped.y) < DOUBLE_TAP_REACH;
    tapped = isSecond ? undefined : { at: timeStamp, x, y };
    if (isSecond) zoomTo(zoomNow() > 1 ? 1 : LEAST_LARGEST_FACTOR, { x, y });
  }

  // Two fingers are no swipe, wherever the second one is.
  section.addEventListener("pointerdown", ({ isPrimary }) => {
    mayTellToPinch = false;
    element("look-hint").hidden = true;
    if (!isPrimary) letGo();
  });
  area.addEventListener("pointerdown", (event) => {
    const { isPrimary, button, pointerId, clientX, clientY, timeStamp } = event;
    if (button !== 0) return;
    if (isPrimary) pointers.clear();
    if (pointers.size === 2) return;
    pointers.set(pointerId, inArea(event));
    area.setPointerCapture(pointerId);
    area.dataset.dragged = "";
    if (isPrimary) press = { pointerId, x: clientX, y: clientY, startedAt: timeStamp };
  });
  area.addEventListener("pointermove", (event) => {
    const { pointerId } = event;
    if (!pointers.has(pointerId)) return;
    const before = middleAndSpan();
    pointers.set(pointerId, inArea(event));
    const now = middleAndSpan();
    if (now.span > 0) zoomTo(zoomNow() * now.span / Math.max(1, before.span), before, now);
    else if (zoomNow() > 1) zoomTo(zoomNow(), before, now);
    else if (pointerId === press?.pointerId) {
      const dx = swiped(event);
      drag(canGo(-Math.sign(dx)) ? dx : dx / 3);
    }
  });
  area.addEventListener("pointerup", (event) => {
    if (!pointers.delete(event.pointerId)) return;
    const isAlone = event.pointerId === press?.pointerId;
    const dx = isAlone ? swiped(event) : 0;
    const wasQuick = isAlone && event.timeStamp - press!.startedAt < FLICK_MS;
    const isTap = wasQuick && Math.hypot(event.clientX - press!.x, event.clientY - press!.y) < TAP_REACH;
    if (pointers.size === 0 || isAlone) letGo();
    readSoon();
    if (isTap) noteTap(event);
    else if (zoomNow() === 1 && (Math.abs(dx) > area.clientWidth * FAR_ENOUGH || (Math.abs(dx) > FLICK && wasQuick))) go(dx < 0 ? 1 : -1);
  });
  area.addEventListener("pointercancel", ({ pointerId }) => {
    pointers.delete(pointerId);
    letGo();
    readSoon();
  });
  area.addEventListener("wheel", (event) => {
    event.preventDefault();
    const pixels = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1;
    const [dx, dy] = [event.deltaX * pixels, event.deltaY * pixels];
    const at = inArea(event);
    // Two fingers on a trackpad come as the wheel with Ctrl, in smaller steps.
    if (event.ctrlKey || event.metaKey) zoomTo(zoomNow() * Math.exp(-Math.max(-50, Math.min(50, dy)) * 0.008), at);
    else if (zoomNow() > 1) zoomTo(zoomNow(), at, { x: at.x - dx, y: at.y - dy });
  }, { passive: false });
  section.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const { key } = event;
    const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[key] as [number, number] | undefined;
    if (key === " " && event.repeat) return event.preventDefault(); // Holding it would tick and untick in turn.
    if (way && event.shiftKey) {
      const { x, y } = middleOfArea();
      if (zoomNow() > 1) zoomTo(zoomNow(), { x, y }, { x: x - way[0] * MOVE_STEP * area.clientWidth, y: y - way[1] * MOVE_STEP * area.clientHeight });
    } else if (key === "ArrowLeft" || key === "ArrowUp") go(-1);
    else if (key === "ArrowRight" || key === "ArrowDown") go(1);
    else if (key === "+" || key === "=" || key === "-") zoomStep(key !== "-");
    else if (key === "Delete" || key === "Backspace") photos.remove();
    else if (key === " " && !(event.target instanceof HTMLButtonElement)) photos.tick(); // A button is pressed by it.
    else return;
    event.preventDefault();
  });
  zoomOutButton.addEventListener("click", () => zoomStep(false));
  zoomInButton.addEventListener("click", () => zoomStep(true));
  beforeButton.addEventListener("click", () => go(-1));
  afterButton.addEventListener("click", () => go(1));
  tickButton.addEventListener("click", photos.tick);
  element("look-remove").addEventListener("pointerdown", ({ timeStamp }) => {
    removePressedAt = timeStamp;
  });
  element("look-remove").addEventListener("click", ({ detail }) => {
    const isByKey = detail === 0;
    if (isByKey || removePressedAt >= seenSince + SEEN_MS) photos.remove();
  });
  element("look-back").addEventListener("click", photos.leave);
  // Else Space would press the button once more instead of ticking the photo, and after Remove that removes the next one.
  section.addEventListener("click", ({ detail }) => {
    if (isOpen && detail > 0) section.focus({ preventScroll: true });
  });
  new ResizeObserver(() => {
    if (!isOpen) return;
    place();
    readSoon();
  }).observe(area);

  return {
    get isOpen() {
      return isOpen;
    },
    show(photoId, before, after, text, isTicked) {
      const isOpening = !isOpen;
      isOpen = true;
      if (isOpening) mayTellToPinch = matchMedia("(hover: none)").matches;
      section.hidden = false;
      document.body.dataset.photoLook = "";
      title.textContent = text;
      tickButton.ariaPressed = `${isTicked}`;
      writeOnButton(tickButton, isTicked ? "Ticked" : "Tick");
      if (isOpening || slots.find(({ at }) => at === 0)?.photoId !== photoId) seenSince = Infinity;
      const wanted = [[photoId, 0], [after, 1], [before, -1]] as const;
      for (const slot of slots) if (!wanted.some(([id]) => id !== undefined && id === slot.photoId)) empty(slot);
      for (const [id, at] of wanted) {
        if (id === undefined) continue;
        const kept = slotOf(id);
        const slot = kept ?? slots.find((free) => free.photoId === undefined)!;
        slot.at = at;
        slot.element.style.setProperty("--at", `${at}`);
        slot.element.style.transition = kept ? "" : "none"; // It must not fly past the others.
        if (kept) continue;
        slot.photoId = id;
        void showSmall(slot, id);
      }
      beforeButton.disabled = before === undefined;
      afterButton.disabled = after === undefined;
      noteSeen();
      place();
      showNote();
      readNext();
      // A button that is no longer of use lets go of the focus.
      if (isOpening || !section.contains(document.activeElement) && document.activeElement === document.body) section.focus({ preventScroll: true });
    },
    noteArrivals() {
      for (const slot of slots) if (slot.isGrey && photos.hasSmallPicture(slot.photoId!)) void showSmall(slot, slot.photoId!);
    },
    close() {
      if (!isOpen) return;
      isOpen = false;
      letGo();
      pointers.clear();
      tapped = undefined;
      zoom = WHOLE;
      element("look-hint").hidden = true;
      stopWorker();
      slots.forEach(empty);
      section.hidden = true;
      delete document.body.dataset.photoLook;
    },
  };
}
