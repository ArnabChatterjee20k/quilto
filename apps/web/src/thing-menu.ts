import "@ui-sdk/web/menu";
import type { Point } from "@quilto/engine";

/** Buttons of the toolbars that a key on the collage does as well. */
const KEYS: Record<string, string> = { remove: "Delete", edit: "Enter" };
/** They are about the toolbar itself, and leaving the menu does the same. */
const LEFT_OUT = ["done"];

/**
 * A right click or the menu key on a photo, text or sticker picks it and opens a menu with what its toolbar offers. `pick` gives where it opens,
 * in CSS pixels from the canvas element's top left, or nothing when there is nothing to pick. The browser's own menu comes then.
 */
export function createThingMenu(canvas: HTMLElement, pick: (at: Point | undefined) => Point | undefined): void {
  const menu = document.querySelector<HTMLElementTagNameMap["ui-menu"]>("#thing-menu")!;
  const place = menu.querySelector<HTMLElement>("ui-menu-context-trigger")!;
  let chosen: HTMLButtonElement | undefined;
  /** Browsers don't agree on what tells a menu key from a right click. */
  let isByKey = false;
  addEventListener("pointerdown", () => (isByKey = false), { capture: true });
  addEventListener("keydown", () => (isByKey = true), { capture: true });

  canvas.addEventListener("contextmenu", (event) => {
    if ((event as Partial<PointerEvent>).pointerType === "touch") return; // A resting finger picks the photo up.
    const box = canvas.getBoundingClientRect();
    const at = pick(isByKey ? undefined : { x: event.clientX - box.left, y: event.clientY - box.top });
    if (!at) return;
    event.preventDefault();
    const [clientX, clientY] = [box.left + at.x, box.top + at.y];
    requestAnimationFrame(() => requestAnimationFrame(() => open(clientX, clientY))); // The toolbar is for it by then.
  });

  function open(clientX: number, clientY: number): void {
    const buttons = [...document.querySelectorAll<HTMLButtonElement>(":is(#photo-toolbar, #text-toolbar):not([hidden]) > :is([data-photo], [data-text]):not([hidden])")]
      .filter(({ dataset }) => !LEFT_OUT.includes((dataset.photo ?? dataset.text)!));
    if (buttons.length === 0) return;
    const content = menu.querySelector("ui-menu-content") ?? document.querySelector("#thing-menu-content")!;
    content.replaceChildren(...buttons.map((button) => {
      const item = document.createElement("ui-menu-item"), action = (button.dataset.photo ?? button.dataset.text)!;
      item.setAttribute("value", action);
      item.toggleAttribute("disabled", button.disabled);
      const name = document.createElement("span");
      name.textContent = button.ariaLabel ?? button.textContent!.replace(/\s+/g, " ").trim();
      item.append(name);
      if (KEYS[action]) {
        const key = document.createElement("kbd");
        key.textContent = KEYS[action];
        item.append(key);
      }
      item.addEventListener("select", () => (chosen = button));
      return item;
    }));
    chosen = undefined;
    place.style.left = `${clientX}px`;
    place.style.top = `${clientY}px`;
    place.dispatchEvent(new PointerEvent("contextmenu", { clientX, clientY, button: isByKey ? 0 : 2, cancelable: true }));
  }

  // Only then, or the menu would take the focus back from the field that "Edit text" goes to.
  menu.addEventListener("openchangecomplete", () => {
    if (menu.open) return;
    canvas.focus({ preventScroll: true });
    if (chosen?.isConnected && !chosen.closest("[hidden]")) chosen.click();
    chosen = undefined;
  });
}
