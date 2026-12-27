const isInTextField = (target: EventTarget | null) => (target as Element | null)?.closest?.("textarea, input:not([type=range], [type=radio], [type=checkbox], [type=button], [type=color])") != null;
const isDialogOpen = () => [...document.querySelectorAll("ui-dialog")].some(({ open }) => open);

/** Keys that need nothing of the collage: Ctrl+S, Ctrl+A, and "?" for the list of all keys, which the button beside the zoom buttons opens as well. */
export function listenForKeys(isMac: boolean, tickAll: () => void): void {
  const dialog = document.querySelector<HTMLElementTagNameMap["ui-dialog"]>("#keys-dialog")!;
  if (isMac) for (const key of dialog.querySelectorAll("kbd")) if (key.textContent === "Ctrl") key.textContent = "⌘";
  const button = document.querySelector<HTMLElement>("#show-keys")!;
  button.hidden = false;
  button.addEventListener("click", () => (dialog.open = true));
  addEventListener("keydown", (event) => {
    if (event.defaultPrevented || event.isComposing || (event.altKey && event.key !== "?")) return;
    const key = event.key.toLowerCase(), isWithCtrl = (event.ctrlKey || event.metaKey) && !event.shiftKey;
    if (isWithCtrl && key === "s") {
      if (!isDialogOpen()) document.querySelector<HTMLElement>("#export")!.click(); // The browser would save the web page.
    } else if (isInTextField(event.target)) return;
    else if (isWithCtrl && key === "a") {
      if (!isDialogOpen()) tickAll(); // The browser would mark all words of the page.
    } else if (key === "?" && !event.ctrlKey && !event.metaKey && !isDialogOpen()) dialog.open = true;
    else return;
    event.preventDefault();
  });
}
