import { moveInPile } from "@quilto/engine";

/**
 * The buttons that bring the picked text or sticker to the front or back of its kind. `move` gets the new pile, for one undo step.
 * The function that it returns shows which of them do something. Those that don't keep the focus, so that the keys still work after them.
 */
export function createPileButtons<Thing extends { readonly id: string }>(
  row: HTMLElement, current: () => { readonly pile: readonly Thing[]; readonly picked: Thing | undefined }, move: (pile: readonly Thing[], to: "front" | "back") => void,
): () => void {
  const buttons = (["front", "back"] as const).map((to) => {
    const button = row.querySelector<HTMLButtonElement>(`[data-to=${to}]`)!;
    button.addEventListener("click", () => {
      const { pile, picked } = current();
      const moved = picked ? moveInPile(pile, picked.id, to) : pile;
      if (moved !== pile) move(moved, to);
    });
    return { button, to };
  });
  return () => {
    const { pile, picked } = current();
    row.hidden = pile.length < 2 || !pile.some(({ id }) => id === picked?.id);
    for (const { button, to } of buttons) button.ariaDisabled = `${pile.at(to === "front" ? -1 : 0)?.id === picked?.id}`;
  };
}
