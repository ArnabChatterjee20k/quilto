/** What Back closes before it leaves Quilto. */
export interface OpenPart {
  readonly isOpen: boolean;
  /** As the person would do it. */
  close(): void;
}

const stepsIn = (state: { stepsInQuilto?: number } | null) => state?.stepsInQuilto ?? 0;

/**
 * Back closes what was opened last, like in other apps on a phone. The browser's history has one step for each open part, and it goes again when the
 * part is closed in another way. Changes to `watched` tell that a part may have been opened or closed. So does
 * calling what is returned.
 */
export function listenForBack(parts: readonly OpenPart[], watched: readonly Element[], isLeaving: () => boolean): () => void {
  /** The one opened last comes last. */
  const opened: OpenPart[] = [];
  /** More than parts are open when the page was loaded again meanwhile. */
  let steps = stepsIn(history.state);
  let isGoingBack = false;

  function follow(): void {
    opened.splice(0, Infinity, ...opened.filter(({ isOpen }) => isOpen), ...parts.filter((part) => part.isOpen && !opened.includes(part)));
    // It would stop the page from being loaded again. The next one removes the steps.
    if (isGoingBack || isLeaving()) return;
    while (steps < opened.length) history.pushState({ stepsInQuilto: ++steps }, "");
    if (steps === opened.length) return;
    isGoingBack = true;
    history.go(opened.length - steps);
  }

  addEventListener("popstate", ({ state }) => {
    steps = stepsIn(state);
    if (!isGoingBack) for (const part of opened.slice(steps).reverse()) part.close();
    isGoingBack = false;
    follow();
  });
  const changes = new MutationObserver(follow);
  for (const element of watched) changes.observe(element, { attributes: true });
  follow();
  return follow;
}
