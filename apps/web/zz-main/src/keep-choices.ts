import type { CollageChoices } from "./collage-choices.ts";

/** Where little is in sight, both boxes for what a preset leaves as it is are behind one button. */
export interface KeepChoices {
  /** Call it after every change. */
  show(choices: Pick<CollageChoices, "keepLayout" | "keepBackground">): void;
}

export function createKeepChoices(): KeepChoices {
  const [button, boxes] = ["keep", "keep-choices"].map((id) => document.querySelector<HTMLElement>(`#${id}`)!) as [HTMLElement, HTMLElement];
  const isOpen = () => button.ariaExpanded === "true";

  function open(opens: boolean): void {
    if (opens === isOpen()) return;
    button.ariaExpanded = `${opens}`;
    if (!opens) return;
    const { left, top } = button.getBoundingClientRect();
    // Above the button, over the collage, so nothing moves.
    boxes.style.setProperty("left", `${Math.max(8, Math.min(left, innerWidth - boxes.offsetWidth - 8))}px`);
    boxes.style.setProperty("bottom", `${innerHeight - top + 6}px`);
  }

  button.addEventListener("click", () => open(!isOpen()));
  addEventListener("pointerdown", ({ target }) => {
    if (!button.contains(target as Node) && !boxes.contains(target as Node)) open(false);
  }, { capture: true, passive: true });
  addEventListener("resize", () => open(false));
  for (const each of [button, boxes]) each.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !isOpen()) return;
    event.stopPropagation(); // Only this closes, and what is picked stays.
    open(false);
    button.focus({ preventScroll: true });
  });
  boxes.addEventListener("focusout", ({ relatedTarget }) => {
    if (relatedTarget && relatedTarget !== button && !boxes.contains(relatedTarget as Node)) open(false);
  });

  return {
    show({ keepLayout, keepBackground }) {
      const kept = [keepLayout && "layout", keepBackground && "background"].filter((part) => part !== false);
      button.toggleAttribute("data-keeps", kept.length > 0);
      button.ariaLabel = kept.length > 0 ? `Keep: ${kept.join(" and ")}` : "Keep layout or background";
    },
  };
}
