import type { Point } from "@quilto/engine";

export interface ViewCommands {
  pan(dx: number, dy: number): void;
  /** Without a point, zooms around the middle of the canvas element. */
  zoom(factor: number, at?: Point): void;
  fit(): void;
}

const KEY_ZOOM = 1.25;
const KEY_PAN = 80;
/** CSS pixels per wheel step, for mice that report lines or pages instead of pixels. */
const WHEEL_UNIT = [1, 16, 400];
/** Arrows move what you look at, so the picture moves the other way. */
const PAN_KEYS: Record<string, Point> = {
  ArrowLeft: { x: KEY_PAN, y: 0 },
  ArrowRight: { x: -KEY_PAN, y: 0 },
  ArrowUp: { x: 0, y: KEY_PAN },
  ArrowDown: { x: 0, y: -KEY_PAN },
};

/** Turns wheel, trackpad, mouse, touch and keyboard input on the canvas element into view changes. */
export function listenForViewInput(element: HTMLElement, view: ViewCommands): void {
  const pointAt = (event: MouseEvent): Point => {
    const box = element.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };

  element.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      const unit = WHEEL_UNIT[event.deltaMode] ?? 1;
      if (event.ctrlKey || event.metaKey) {
        // A trackpad pinch arrives as small ctrl+wheel steps. A mouse notch is about 100, so cap it.
        const distance = Math.max(-25, Math.min(25, event.deltaY * unit));
        view.zoom(Math.exp(-distance * 0.01), pointAt(event));
      } else view.pan(-event.deltaX * unit, -event.deltaY * unit);
    },
    { passive: false },
  );

  const pointers = new Map<number, Point>();
  element.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "mouse" && event.button > 1) return;
    element.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, pointAt(event));
    element.toggleAttribute("data-panning", true);
  });
  element.addEventListener("pointermove", (event) => {
    if (!pointers.has(event.pointerId)) return;
    const before = middleAndSpread([...pointers.values()]);
    pointers.set(event.pointerId, pointAt(event));
    const after = middleAndSpread([...pointers.values()]);
    view.pan(after.x - before.x, after.y - before.y);
    if (before.spread > 0 && after.spread > 0) view.zoom(after.spread / before.spread, after);
  });
  element.addEventListener("lostpointercapture", (event) => {
    pointers.delete(event.pointerId);
    element.toggleAttribute("data-panning", pointers.size > 0);
  });

  addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const target = event.target as HTMLElement;
    if (target.closest("input:not([type=range])")) return;
    const pan = target === element || target === document.body ? PAN_KEYS[event.key] : undefined;
    if (pan) view.pan(pan.x, pan.y);
    else if (event.key === "+" || event.key === "=") view.zoom(KEY_ZOOM);
    else if (event.key === "-") view.zoom(1 / KEY_ZOOM);
    else if (event.key === "0") view.fit();
    else return;
    event.preventDefault();
  });

  for (const button of document.querySelectorAll<HTMLElement>("[data-zoom]"))
    button.addEventListener("click", () => {
      if (button.dataset.zoom === "fit") view.fit();
      else view.zoom(button.dataset.zoom === "in" ? KEY_ZOOM : 1 / KEY_ZOOM);
    });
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
