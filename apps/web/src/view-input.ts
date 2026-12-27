import type { Point } from "@quilto/engine";

export const isMac = /Mac|iPhone|iPad/.test(navigator.platform);

export interface ViewCommands {
  pan(dx: number, dy: number): void;
  /** By the wheel. What is in sight as a whole stays where it is. */
  scroll(dx: number, dy: number): void;
  /** Without a point, zooms around the middle of the canvas element. */
  zoom(factor: number, at?: Point): void;
  fit(): void;
}

/** What starts a drag. A finger that rested on a photo first can't be meant for the view. */
export type DragSource = "mouse" | "finger" | "rested finger";

/** What pressing and dragging a photo does. Points are CSS pixels from the canvas element's top left. */
export interface PhotoCommands {
  press(at: Point): void;
  /** What a drag that starts here does. */
  pickUp(at: Point, source: DragSource): "carries photo" | "moves view" | "nothing";
  carry(at: Point): void;
  drop(): void;
  /** The drag was interrupted: everything is as it was before. */
  putBack(): void;
  /** The finger didn't rest after all, or a second one came: as if the last `pickUp` never was, also for what was picked before. */
  takeBackPickUp(): void;
  /** One photo is being cropped, so the wheel and two fingers are for it instead of the view. */
  readonly isCropping: boolean;
  /** Two fingers are on it. `drop` ends it. */
  startPinch(at: Point): void;
  /** What they did since the last time. */
  pinch(dx: number, dy: number, factor: number, at: Point): void;
  wheel(factor: number, at: Point): void;
}

const KEY_ZOOM = 1.25;
const KEY_PAN = 80;
/** Movement, in CSS pixels, that turns a press into a drag. A finger slips by up to 10 while it taps. */
const DRAG_DISTANCE = 5, FINGER_DRAG_DISTANCE = 11;
/** A finger that rests this long on a photo picks it up. One that moves first moves the view, but a sticker or a text comes along at once, and so does a photo in Freeform while the whole collage is in sight. */
const HOLD_MS = 350;
/** CSS pixels per wheel step, for mice that report lines or pages instead of pixels. */
const WHEEL_UNIT = [1, 16, 400];
/** Arrows move what you look at, so the picture moves the other way. */
const PAN_KEYS: Record<string, Point> = {
  ArrowLeft: { x: KEY_PAN, y: 0 },
  ArrowRight: { x: -KEY_PAN, y: 0 },
  ArrowUp: { x: 0, y: KEY_PAN },
  ArrowDown: { x: 0, y: -KEY_PAN },
};

/**
 * Turns wheel, trackpad, mouse, touch and keyboard input on the canvas element into view changes and photo drags.
 * A mouse carries a photo, or pans from outside the photos, when zoomed in, with the middle button or while Space is down.
 */
export function listenForViewInput(element: HTMLElement, view: ViewCommands, photos: PhotoCommands): void {
  const pointAt = (event: MouseEvent): Point => {
    const box = element.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };

  element.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      const unit = WHEEL_UNIT[event.deltaMode] ?? 1;
      if (photos.isCropping) {
        // A mouse notch enlarges by about a seventh, and a trackpad pinch by as much as for the view.
        const [most, speed] = event.ctrlKey || event.metaKey ? [25, 0.01] : [100, 0.0015];
        return photos.wheel(Math.exp(-Math.max(-most, Math.min(most, event.deltaY * unit)) * speed), pointAt(event));
      }
      if (event.ctrlKey || event.metaKey) {
        // A trackpad pinch arrives as small ctrl+wheel steps. A mouse notch is about 100, so cap it.
        const distance = Math.max(-25, Math.min(25, event.deltaY * unit));
        view.zoom(Math.exp(-distance * 0.01), pointAt(event));
      } else view.scroll(-event.deltaX * unit, -event.deltaY * unit);
    },
    { passive: false },
  );

  const pointers = new Map<number, Point>();
  let pressedAt: Point | undefined;
  /** When the browser noticed the press, which can be long before a busy page hears of it. */
  let pressedTime = 0;
  let isCarrying = false;
  /** Where a finger rested on something and hasn't moved on yet, as far as the page knows. */
  let restedAt: Point | undefined;
  /** How far the finger was from its press when it began to carry something. It goes without this distance, so it doesn't jump. In a crop it stays under the finger, as the view does. */
  let slip: Point = { x: 0, y: 0 };
  let isPanning = false;
  let isPinchingPhoto = false;
  let beganInCrop = false;
  let isSpaceDown = false;
  let holding: ReturnType<typeof setTimeout> | undefined;

  const showCursor = () => element.toggleAttribute("data-dragging", isPanning || isCarrying || isPinchingPhoto);
  /** The crop ended under the pointer, for example because an import ended. What is still down does nothing until it is lifted. */
  const isLeftOver = () => {
    if (!beganInCrop || photos.isCropping) return false;
    stopPressing();
    isCarrying = isPanning = isPinchingPhoto = false;
    showCursor();
    return true;
  };
  const stopPressing = () => {
    clearTimeout(holding);
    holding = pressedAt = restedAt = undefined;
  };
  const pickUpRested = (at: Point) => {
    clearTimeout(holding);
    holding = undefined;
    if (isLeftOver()) return;
    const use = photos.pickUp(at, "rested finger");
    if (use === "moves view") return;
    isCarrying = use === "carries photo";
    if (isCarrying) stopPressing();
    restedAt = at;
  };
  /** How long the finger rested before this move, if the browser tells. Each part of a move has its own time, however late the page hears of it. */
  const restBefore = (event: PointerEvent, from: Point) => {
    const firstPart = event.getCoalescedEvents?.().find((part) => isDrag(event, from, pointAt(part)));
    return firstPart && firstPart.timeStamp - pressedTime;
  };
  const putBack = () => {
    if (isCarrying || isPinchingPhoto) photos.putBack();
    isCarrying = isPinchingPhoto = false;
  };

  element.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "mouse" && (event.button > 1 || (event.ctrlKey && isMac))) return; // With Ctrl it is a right click there.
    element.setPointerCapture(event.pointerId);
    const at = pointAt(event);
    pointers.set(event.pointerId, at);
    if (pointers.size === 1) beganInCrop = photos.isCropping;
    if (isLeftOver()) return;
    if (pointers.size > 1) {
      stopPressing();
      if (photos.isCropping) {
        isPinchingPhoto = true; // What one finger did before belongs to it.
        isCarrying = isPanning = false;
        photos.startPinch(middleAndSpread([...pointers.values()]));
      } else {
        if (isCarrying) photos.takeBackPickUp(); // Two fingers are for the view, wherever the first one landed.
        isCarrying = false;
        isPanning = true;
      }
    } else if (event.button === 1) isPanning = true;
    else {
      pressedAt = at;
      pressedTime = event.timeStamp;
      slip = { x: 0, y: 0 };
      if (event.pointerType === "touch") holding = setTimeout(pickUpRested, HOLD_MS, at);
    }
    showCursor();
  });
  element.addEventListener("pointermove", (event) => {
    if (!pointers.has(event.pointerId) || isLeftOver()) return;
    const at = pointAt(event);
    if (restedAt && isCarrying && !photos.isCropping && !isDrag(event, restedAt, at)) return; // It still only slips.
    if (restedAt && isDrag(event, restedAt, at)) {
      const from = restedAt;
      restedAt = undefined;
      if ((restBefore(event, from) ?? HOLD_MS) < HOLD_MS) { // The page was busy, and its timer ran before it heard of this.
        photos.takeBackPickUp();
        isCarrying = false;
        pressedAt = from;
        pointers.set(event.pointerId, from);
      } else if (!photos.isCropping) slip = slipBetween(from, at);
    }
    if (pressedAt && !isDrag(event, pressedAt, at)) return;
    if (pressedAt && holding !== undefined && (restBefore(event, pressedAt) ?? 0) >= HOLD_MS) { // The page was too busy to notice the rest.
      const from = pressedAt;
      pickUpRested(from);
      if (isCarrying) {
        restedAt = undefined;
        if (!photos.isCropping) slip = slipBetween(from, at);
      }
    }
    if (pressedAt) {
      const isFinger = event.pointerType === "touch";
      const drag = isSpaceDown ? "moves view" : photos.pickUp(pressedAt, isFinger ? "finger" : "mouse");
      if (isFinger && !photos.isCropping) slip = slipBetween(pressedAt, at);
      isCarrying = drag === "carries photo";
      isPanning = drag === "moves view";
      stopPressing();
      showCursor();
    }
    if (isCarrying) photos.carry({ x: at.x - slip.x, y: at.y - slip.y });
    const before = middleAndSpread([...pointers.values()]);
    pointers.set(event.pointerId, at);
    if (!isPanning && !isPinchingPhoto) return;
    const after = middleAndSpread([...pointers.values()]);
    const factor = before.spread > 0 && after.spread > 0 ? after.spread / before.spread : 1;
    if (isPinchingPhoto) return photos.pinch(after.x - before.x, after.y - before.y, factor, after);
    view.pan(after.x - before.x, after.y - before.y);
    if (factor !== 1) view.zoom(factor, after);
  });
  element.addEventListener("pointerup", (event) => {
    if (!pointers.has(event.pointerId) || isLeftOver()) return;
    if (pressedAt) photos.press(pressedAt);
    if (isCarrying) photos.drop();
    isCarrying = false;
    if (isPinchingPhoto && pointers.size === 1) {
      photos.drop();
      isPinchingPhoto = false;
    }
    stopPressing();
  });
  // Another window or a dialog came up, and the button may be let go there.
  addEventListener("blur", () => {
    stopPressing();
    putBack();
    showCursor();
  });
  element.addEventListener("lostpointercapture", (event) => {
    pointers.delete(event.pointerId);
    if (pointers.size > 0) return;
    stopPressing();
    putBack();
    isPanning = false;
    showCursor();
  });
  // Chrome lets a flick glide on even where nothing scrolls, and the next tap only stops it: Done or Undo right after a swipe did nothing.
  element.addEventListener("touchmove", (event) => event.cancelable && event.preventDefault(), { passive: false });
  // Holding a finger down also asks for a menu, which would end the touch.
  element.addEventListener("contextmenu", (event) => {
    if (pointers.size > 0) event.preventDefault();
  });

  const isOnCanvas = (event: KeyboardEvent) => event.target === element || event.target === document.body;
  addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if ((event.target as HTMLElement).closest("textarea, input:not([type=range], [type=radio])")) return;
    if (event.key === " ") isSpaceDown = true; // Wherever the focus is, even on a control that uses Space itself.
    if (event.defaultPrevented) return;
    const pan = isOnCanvas(event) ? PAN_KEYS[event.key] : undefined;
    if (pan) view.pan(pan.x, pan.y);
    else if (event.key === "Escape" && isCarrying) putBack();
    else if (event.key === "+" || event.key === "=") view.zoom(KEY_ZOOM);
    else if (event.key === "-") view.zoom(1 / KEY_ZOOM);
    else if (event.key === "0") view.fit();
    else if (event.key !== " " || !isOnCanvas(event)) return;
    event.preventDefault();
  });
  addEventListener("keyup", (event) => {
    if (event.key === " ") isSpaceDown = false;
  });
  addEventListener("blur", () => (isSpaceDown = false));

  for (const button of document.querySelectorAll<HTMLElement>("[data-zoom]"))
    button.addEventListener("click", () => {
      if (button.dataset.zoom === "fit") view.fit();
      else view.zoom(button.dataset.zoom === "in" ? KEY_ZOOM : 1 / KEY_ZOOM);
    });
}

const isDrag = ({ pointerType }: PointerEvent, from: Point, to: Point) => Math.hypot(to.x - from.x, to.y - from.y) >= (pointerType === "touch" ? FINGER_DRAG_DISTANCE : DRAG_DISTANCE);

/** The part of the way that turned a finger's press into a drag. */
function slipBetween(from: Point, to: Point): Point {
  const part = FINGER_DRAG_DISTANCE / Math.hypot(to.x - from.x, to.y - from.y);
  return { x: (to.x - from.x) * part, y: (to.y - from.y) * part };
}

/** The middle of the fingers on the canvas, and how far apart the first two are. */
function middleAndSpread(points: readonly Point[]): Point & { spread: number } {
  const [first, second] = points as [Point, Point?];
  if (!second) return { ...first, spread: 0 };
  return {
    x: (first.x + second.x) / 2,
    y: (first.y + second.y) / 2,
    spread: Math.hypot(first.x - second.x, first.y - second.y),
  };
}
