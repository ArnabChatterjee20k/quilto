import type { Point } from "@quilto/engine";

/** Buttons of the toolbars that a key on the collage does as well. */
const KEYS: Record<string, string> = { remove: "Delete", edit: "Enter" };
/** The toolbar has less room. */
const NAMES: Record<string, string> = { colors: "Photo colors" };
/** They are about the toolbar itself. Leaving the menu does what Done does, and what is behind More on a narrow window is in the menu. */
const LEFT_OUT = ["done", "more"];
/** Free between the menu and the window's edges, in CSS pixels. */
const FROM_EDGE = 8;

/**
 * A right click or the menu key on a photo, text or sticker picks it and opens a menu with what its toolbar offers. `pick` gives where it opens,
 * in CSS pixels from the canvas element's top left, or nothing when there is nothing to pick. The browser's own menu comes then.
 * The UI kit's menu isn't used, because it would make what the page starts with larger.
 */
export function createThingMenu(canvas: HTMLElement, pick: (at: Point | undefined) => Point | undefined): void {
  const menu = document.createElement("div");
  menu.id = "thing-menu";
  menu.role = "menu";
  menu.ariaLabel = "What to do with it";
  menu.tabIndex = -1;
  menu.hidden = true;
  document.body.append(menu);
  let items: HTMLElement[] = [];
  /** Browsers don't agree on what tells a menu key from a right click. */
  let isByKey = false;
  addEventListener("pointerdown", ({ target }) => {
    isByKey = false;
    if (!menu.contains(target as Node)) close();
  }, { capture: true });
  addEventListener("keydown", () => (isByKey = true), { capture: true });
  for (const type of ["resize", "blur"]) addEventListener(type, close);
  addEventListener("wheel", ({ target }) => {
    if (!menu.contains(target as Node)) close();
  }, { capture: true, passive: true });
  menu.addEventListener("contextmenu", (event) => event.preventDefault());

  canvas.addEventListener("contextmenu", (event) => {
    if ((event as Partial<PointerEvent>).pointerType === "touch") return; // A resting finger picks the photo up.
    const box = canvas.getBoundingClientRect();
    const at = pick(isByKey ? undefined : { x: event.clientX - box.left, y: event.clientY - box.top });
    if (!at) return;
    event.preventDefault();
    requestAnimationFrame(() => requestAnimationFrame(() => open(box.left + at.x, box.top + at.y))); // The toolbar is for it by then.
  });

  function open(x: number, y: number): void {
    const buttons = [...document.querySelectorAll<HTMLButtonElement>(":is(#photo-toolbar, #text-toolbar):not([hidden]) :is([data-photo], [data-text]):not([hidden])")]
      .filter((button) => !LEFT_OUT.includes(actionOf(button)));
    if (buttons.length === 0) return;
    items = buttons.map(itemFor);
    menu.replaceChildren(...items);
    const remove = items[buttons.findIndex((button) => actionOf(button) === "remove")];
    if (remove && remove !== items[0]) remove.before(document.createElement("hr")); // So that nobody hits it by accident.
    menu.hidden = false;
    // On the pointer's other side where the window ends.
    const place = (at: number, size: number, room: number) => Math.max(FROM_EDGE, Math.min(at + size > room - FROM_EDGE ? at - size : at, room - FROM_EDGE - size));
    menu.style.left = `${place(x, menu.offsetWidth, innerWidth)}px`;
    menu.style.top = `${place(y, menu.offsetHeight, innerHeight)}px`;
    (isByKey ? items[0]! : menu).focus({ preventScroll: true });
  }

  function itemFor(button: HTMLButtonElement): HTMLElement {
    const item = document.createElement("div"), name = document.createElement("span"), action = actionOf(button);
    item.role = "menuitem";
    item.tabIndex = -1;
    if (button.disabled || button.ariaDisabled) item.ariaDisabled = "true";
    name.textContent = NAMES[action] ?? button.ariaLabel ?? button.textContent!.replace(/\s+/g, " ").trim();
    item.append(name);
    if (KEYS[action]) item.append(Object.assign(document.createElement("kbd"), { textContent: KEYS[action] }));
    item.addEventListener("pointermove", () => item.focus({ preventScroll: true }));
    item.addEventListener("click", () => {
      if (button.disabled) return;
      close(); // First, because "Edit text" takes the focus to its field.
      button.click(); // One that can't do it now says why.
    });
    return item;
  }

  function close(): void {
    if (menu.hidden) return;
    const hadFocus = menu.contains(document.activeElement);
    menu.hidden = true;
    if (hadFocus) canvas.focus({ preventScroll: true });
  }

  menu.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey) return close(); // The key does what it does without the menu.
    event.stopPropagation();
    const at = items.indexOf(document.activeElement as HTMLElement), last = items.length - 1;
    const to = { ArrowDown: at === last ? 0 : at + 1, ArrowUp: at <= 0 ? last : at - 1, Home: 0, End: last }[event.key];
    if (to !== undefined) items[to]!.focus();
    else if (event.key === "Enter" || event.key === " ") items[at]?.click();
    else if (event.key === "Escape" || event.key === "Tab") close();
    else return;
    event.preventDefault();
  });
}

const actionOf = ({ dataset }: HTMLButtonElement) => (dataset.photo ?? dataset.text)!;
