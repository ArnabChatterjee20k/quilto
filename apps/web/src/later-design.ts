import type { DesignOpening } from "./design-opening.ts";
import { isDesignLink } from "./design-address.ts";
import { createLaterCode } from "./later-code.ts";

type Code = typeof import("./designs.ts");

/**
 * Hardly anybody comes with a link to a design, so what reads and draws one is loaded only when the address has it. The start page tells of it
 * at once, and keeps a place for its picture.
 */
export function createLaterDesign(make: (code: Code) => DesignOpening): DesignOpening {
  const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
  const dialog = element<HTMLElementTagNameMap["ui-dialog"]>("design-dialog");
  const importCode = createLaterCode(() => import("./designs.ts"));
  let opening: DesignOpening | undefined, isLoading = false, havePhotosCome = false;

  const tellOnStart = (isWaiting: boolean) =>
    ([element("start-usual").hidden, element("start-with-design").hidden, element("waiting-design").hidden] = [isWaiting, !isWaiting, !isWaiting]);

  async function open(): Promise<void> {
    if (opening || isLoading || !isDesignLink(location.hash)) return;
    isLoading = true;
    tellOnStart(true);
    try {
      opening = make(await importCode());
      if (havePhotosCome) opening.useWaiting();
    } catch (error) {
      console.error(error);
      tellOnStart(false);
      element("design-title").textContent = "The design couldn’t be loaded";
      element("design-text").textContent = "Check your connection, then try again. The link stays in the address.";
      element("leave-design").textContent = "Not now";
      element("use-design").textContent = "Try again";
      element("use-design").hidden = false;
      dialog.open = true;
    }
    isLoading = havePhotosCome = false;
  }
  element("leave-design").addEventListener("click", () => (dialog.open = false));
  element("use-design").addEventListener("click", () => {
    if (opening || isLoading) return; // Then it is about a design.
    dialog.open = false;
    void open();
  });
  addEventListener("hashchange", () => void open());
  void open();

  return {
    useWaiting() {
      if (opening) opening.useWaiting();
      else havePhotosCome = isLoading;
    },
  };
}
