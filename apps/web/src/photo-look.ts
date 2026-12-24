import type { LargePhoto, LookRequest } from "./look-worker.ts";

/** What it needs to know about the photos, and what people do there. */
export interface LookedAtPhotos {
  fileOf(photoId: string): File;
  /** For the moment until the large one is there. */
  smallPictureOf(photoId: string): Promise<ImageData | undefined>;
  go(step: -1 | 1): void;
  tick(): void;
  remove(): void;
  leave(): void;
}

/** One photo, as large as its area allows, made from the original. The ones beside it are read ahead, so three are in memory at most. */
export interface PhotoLook {
  readonly isOpen: boolean;
  /** Opens it, or goes on to another photo. */
  show(photoId: string, before: string | undefined, after: string | undefined, title: string, isTicked: boolean): void;
  close(): void;
}

/** A place for one large photo. The three of them take turns. */
interface Slot {
  readonly canvas: HTMLCanvasElement;
  readonly context: ImageBitmapRenderingContext;
  photoId: string | undefined;
  /** The pixels that its large photo was made for. 0 until it is there. */
  width: number;
  height: number;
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

export function createPhotoLook(photos: LookedAtPhotos): PhotoLook {
  const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
  const [section, area, title] = [element("photo-look"), element("look-photos"), element("look-title")];
  const [beforeButton, afterButton, tickButton] = ["look-before", "look-after", "look-tick"].map((id) => element<HTMLButtonElement>(id)) as [HTMLButtonElement, HTMLButtonElement, HTMLButtonElement];
  const slots = [...area.querySelectorAll("canvas")].map((canvas): Slot => ({ canvas, context: canvas.getContext("bitmaprenderer")!, photoId: undefined, width: 0, height: 0, isUnreadable: false, at: 0 }));
  let isOpen = false;
  let worker: Worker | undefined;
  /** The photo that the worker makes now. One at a time, because an original takes much memory. */
  let underway: string | undefined;
  /** Since when the current photo can be seen, also as its small copy. */
  let seenSince = Infinity;
  let removePressedAt = 0;
  let press: { readonly pointerId: number; readonly x: number; readonly y: number; readonly startedAt: number } | undefined;
  let resizing: ReturnType<typeof setTimeout> | undefined;

  function empty(slot: Slot): void {
    slot.context.transferFromImageBitmap(null);
    slot.photoId = undefined;
    slot.width = slot.height = 0;
    slot.isUnreadable = false;
    delete slot.canvas.dataset.photo;
  }

  function fill({ canvas, context }: Slot, bitmap: ImageBitmap, kind: "small" | "large"): void {
    [canvas.width, canvas.height] = [bitmap.width, bitmap.height]; // Its shape on the page comes from these.
    context.transferFromImageBitmap(bitmap);
    canvas.dataset.photo = kind; // For the tests.
    noteSeen();
  }

  function noteSeen(): void {
    const slot = slots.find(({ at, photoId }) => at === 0 && photoId !== undefined);
    if (slot && (slot.isUnreadable || slot.canvas.dataset.photo)) seenSince = Math.min(seenSince, performance.now());
  }

  const slotOf = (photoId: string) => slots.find((slot) => slot.photoId === photoId);
  const areaSize = () => [area.clientWidth, area.clientHeight].map((side) => Math.round(side * devicePixelRatio)) as [number, number];

  function showNote(): void {
    element("look-note").hidden = !slots.some(({ at, photoId, isUnreadable }) => at === 0 && photoId !== undefined && isUnreadable);
  }

  /** The one in sight first, then the ones beside it. */
  function readNext(): void {
    if (!isOpen || underway !== undefined) return;
    const [width, height] = areaSize();
    if (width === 0 || height === 0) return;
    const next = slots.filter((slot) => slot.photoId !== undefined && !slot.isUnreadable && (slot.width < width || slot.height < height))
      .toSorted((a, b) => Math.abs(a.at) - Math.abs(b.at) || b.at - a.at)[0];
    if (!next) return;
    const photoId = next.photoId!;
    underway = photoId;
    if (!worker) {
      worker = new Worker(new URL("./look-worker.ts", import.meta.url), { type: "module" });
      worker.onmessage = ({ data }: MessageEvent<LargePhoto>) => receive(data);
      // A worker that crashed or failed to start never answers again.
      worker.onerror = () => {
        const failed = underway;
        stopWorker();
        if (failed !== undefined) receive({ photoId: failed, width: 0, height: 0, bitmap: null });
      };
    }
    worker.postMessage({ photoId, file: photos.fileOf(photoId), width, height } satisfies LookRequest);
  }

  function receive({ photoId, width, height, bitmap }: LargePhoto): void {
    underway = undefined;
    const slot = slotOf(photoId);
    if (!slot) bitmap?.close(); // The person went on.
    else if (bitmap) {
      fill(slot, bitmap, "large");
      [slot.width, slot.height] = [width, height];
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
    const isWaiting = () => slot.photoId === photoId && slot.width === 0;
    const image = await photos.smallPictureOf(photoId);
    if (!image || !isWaiting()) return;
    const bitmap = await createImageBitmap(image);
    if (!isWaiting()) return bitmap.close();
    fill(slot, bitmap, "small");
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
  // Two fingers are no swipe, wherever the second one is.
  section.addEventListener("pointerdown", ({ isPrimary }) => {
    if (!isPrimary) letGo();
  });
  /** How far the finger went sideways. 0 while it goes more up or down. */
  const swiped = ({ clientX, clientY }: PointerEvent) => (Math.abs(clientX - press!.x) > SIDEWAYS * Math.abs(clientY - press!.y) ? clientX - press!.x : 0);
  area.addEventListener("pointerdown", ({ isPrimary, button, pointerId, clientX, clientY, timeStamp }) => {
    if (!isPrimary || button !== 0) return;
    press = { pointerId, x: clientX, y: clientY, startedAt: timeStamp };
    area.setPointerCapture(pointerId);
    area.dataset.dragged = "";
  });
  area.addEventListener("pointermove", (event) => {
    if (event.pointerId !== press?.pointerId) return;
    const dx = swiped(event);
    drag(canGo(-Math.sign(dx)) ? dx : dx / 3);
  });
  area.addEventListener("pointerup", (event) => {
    if (event.pointerId !== press?.pointerId) return;
    const dx = swiped(event);
    const isFarEnough = Math.abs(dx) > area.clientWidth * FAR_ENOUGH || (Math.abs(dx) > FLICK && event.timeStamp - press.startedAt < FLICK_MS);
    letGo();
    if (isFarEnough) go(dx < 0 ? 1 : -1);
  });
  area.addEventListener("pointercancel", letGo);
  section.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const { key } = event;
    if (key === " " && event.repeat) return event.preventDefault(); // Holding it would tick and untick in turn.
    if (key === "ArrowLeft" || key === "ArrowUp") go(-1);
    else if (key === "ArrowRight" || key === "ArrowDown") go(1);
    else if (key === "Delete" || key === "Backspace") photos.remove();
    else if (key === " " && !(event.target instanceof HTMLButtonElement)) photos.tick(); // A button is pressed by it.
    else return;
    event.preventDefault();
  });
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
    clearTimeout(resizing);
    resizing = setTimeout(readNext, 150);
  }).observe(area);

  return {
    get isOpen() {
      return isOpen;
    },
    show(photoId, before, after, text, isTicked) {
      const isOpening = !isOpen;
      isOpen = true;
      section.hidden = false;
      document.body.dataset.photoLook = "";
      title.textContent = text;
      tickButton.ariaPressed = `${isTicked}`;
      tickButton.textContent = isTicked ? "Ticked" : "Tick";
      if (isOpening || slots.find(({ at }) => at === 0)?.photoId !== photoId) seenSince = Infinity;
      const wanted = [[photoId, 0], [after, 1], [before, -1]] as const;
      for (const slot of slots) if (!wanted.some(([id]) => id !== undefined && id === slot.photoId)) empty(slot);
      for (const [id, at] of wanted) {
        if (id === undefined) continue;
        const kept = slotOf(id);
        const slot = kept ?? slots.find((free) => free.photoId === undefined)!;
        slot.at = at;
        slot.canvas.style.setProperty("--at", `${at}`);
        slot.canvas.style.transition = kept ? "" : "none"; // It must not fly past the others.
        if (kept) continue;
        slot.photoId = id;
        void showSmall(slot, id);
      }
      beforeButton.disabled = before === undefined;
      afterButton.disabled = after === undefined;
      noteSeen();
      showNote();
      readNext();
      // A button that is no longer of use lets go of the focus.
      if (isOpening || !section.contains(document.activeElement) && document.activeElement === document.body) section.focus({ preventScroll: true });
    },
    close() {
      if (!isOpen) return;
      isOpen = false;
      letGo();
      stopWorker();
      slots.forEach(empty);
      section.hidden = true;
      delete document.body.dataset.photoLook;
    },
  };
}
