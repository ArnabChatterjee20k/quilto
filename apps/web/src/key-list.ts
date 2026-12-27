import "@ui-sdk/web/dialog";

export const isMac = /Mac|iPhone|iPad/.test(navigator.platform);

export const isInTextField = (target: EventTarget | null) => (target as Element | null)?.closest?.("textarea, input:not([type=range], [type=radio], [type=checkbox], [type=button], [type=color])") != null;
export const isDialogOpen = () => [...document.querySelectorAll("ui-dialog")].some(({ open }) => open);

/** "?" and the button beside the zoom buttons open the list of all keys. */
export function createKeyList(): void {
  const dialog = document.querySelector<HTMLElementTagNameMap["ui-dialog"]>("#keys-dialog")!;
  if (isMac) for (const key of dialog.querySelectorAll("kbd")) if (key.textContent === "Ctrl") key.textContent = "⌘";
  document.querySelector("#show-keys")!.addEventListener("click", () => (dialog.open = true));
  addEventListener("keydown", (event) => {
    if (event.key !== "?" || event.ctrlKey || event.metaKey || event.defaultPrevented || event.isComposing || isInTextField(event.target) || isDialogOpen()) return;
    event.preventDefault();
    dialog.open = true;
  });
}
