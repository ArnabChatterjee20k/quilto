import type { AllPhotos } from "./all-photos.ts";
import { listenForKeys } from "./key-list.ts";
import type { TextPicking } from "./text-picking.ts";
import { createThingMenu } from "./thing-menu.ts";

/** What the page can start without: the menu of a right click, some keys and the list of all keys. */
export function listenForMore(canvas: HTMLElement, isMac: boolean, allPhotos: AllPhotos, textPicking: TextPicking): void {
  listenForKeys(isMac, () => {
    if (allPhotos.isOpen && !allPhotos.isLooking) allPhotos.tickAll();
  });
  createThingMenu(canvas, (at) => (allPhotos.isOpen ? undefined : textPicking.pickForMenu(at)));
}
