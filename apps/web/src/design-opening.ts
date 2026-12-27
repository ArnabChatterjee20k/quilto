import "@ui-sdk/web/dialog";
import { changesFromDesign, isDesignLink, lostOf, openDesignLink } from "./design-link.ts";
import type { Design } from "./design-link.ts";
import { canvasOf, photoIdsOfAllPages } from "./collage-choices.ts";
import type { CollageChoices } from "./collage-choices.ts";
import type { Editing } from "./editing.ts";
import { setText } from "./set-text.ts";
import { fitOnScreen } from "./text-fitting.ts";
import { drawingOf } from "./word-drawings.ts";

const lists = new Intl.ListFormat("en");
const DAMAGED = "This link is cut off or changed, so its design can’t be opened. Ask for it again.";

/** Draws the photos of the collage once all of them are there, or examples when there are none, with these choices. `side` is the longer one, in CSS pixels. */
type DrawDesign = (choicesWith: (choices: CollageChoices) => CollageChoices, side: number, isWanted: () => boolean) => Promise<Blob | undefined>;
/** As wide as they are at most: see the style sheet. */
const [WAITING_SIDE, OFFERED_SIDE] = [560, 408];

/** A design that came with the page's address. */
export interface DesignOpening {
  /** Call it when the first photos are added. */
  useWaiting(): void;
}

/**
 * Somebody opened a link with a design in it. On the start page it waits for photos, and the address keeps it until then, also when the page is loaded again.
 * For a collage that is there it is offered. Both show a picture of it, made here. `placedWell` finds the places that suit the photos.
 */
export function createDesignOpening(editing: Editing, isReady: Promise<void>, placedWell: (choices: CollageChoices) => CollageChoices, draw: DrawDesign, announce: (text: string) => void): DesignOpening {
  const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
  const dialog = element<HTMLElementTagNameMap["ui-dialog"]>("design-dialog");
  const usual = element("start-usual"), shared = element("start-with-design");
  let waiting: Design | undefined;

  const forgetAddress = () => history.replaceState(history.state, "", location.pathname + location.search);

  const withDesign = (design: Design) => (choices: CollageChoices) => {
    const changes = changesFromDesign(design, choices, choices.photoIds.length);
    changes.texts?.filter((text) => !choices.texts.includes(text)).forEach(fitOnScreen); // As in a kept collage: they can have been made while another font stood in for theirs.
    return { ...choices, ...changes };
  };

  function use(design: Design): void {
    editing.change("Design from a link", placedWell(withDesign(design)(editing.choices)));
  }

  /** `isWanted` tells whether it is still for the same design. Without a picture, its place goes. */
  async function showPicture(image: HTMLImageElement, design: Design, side: number, isWanted: () => boolean): Promise<void> {
    URL.revokeObjectURL(image.src);
    image.removeAttribute("src");
    image.hidden = false;
    const { width, height } = canvasOf(design.size);
    image.style.aspectRatio = `${width} / ${height}`; // Its place is there before it.
    const hasPhotos = editing.choices.photoIds.length > 0;
    const began = performance.now();
    const file = await draw((choices) => (hasPhotos ? placedWell : (same: CollageChoices) => same)(withDesign(design)(choices)), side, isWanted).catch((error: unknown) => void console.log("PICTURE failed", String(error), (error as Error)?.stack));
    console.log("PICTURE", image.id, file ? file.size : "none", isWanted(), Math.round(performance.now() - began));
    if (!isWanted()) return;
    image.hidden = file === undefined;
    if (file) image.src = URL.createObjectURL(file);
  }

  function wait(design: Design | undefined): void {
    waiting = design;
    element("damaged-design").hidden = true;
    [usual.hidden, shared.hidden] = [design !== undefined, design === undefined];
    const image = element<HTMLImageElement>("waiting-design");
    if (design) void showPicture(image, design, WAITING_SIDE, () => waiting === design);
    else image.hidden = true;
  }

  const lostText = (design: Design) => {
    const lost = lostOf(design);
    if (lost.length > 0) return `This Quilto can’t use its ${lists.format(lost)}. Load this page again for the newest one.`;
    return design.isFromNewer ? "It comes from a newer Quilto and can look a little different here." : "";
  };

  async function open(): Promise<void> {
    if (!isDesignLink(location.hash)) return;
    const [link] = await Promise.all([openDesignLink(location.hash, drawingOf), isReady]);
    const isEmpty = photoIdsOfAllPages(editing.choices).length === 0; // Not only an empty page.
    if (link.kind === "damaged") {
      forgetAddress();
      if (isEmpty) {
        element("damaged-design").textContent = DAMAGED;
        element("damaged-design").hidden = false;
      }
      else show("This link can’t be opened", DAMAGED, false);
      return announce(DAMAGED);
    }
    const { design } = link;
    if (isEmpty) {
      wait(design);
      setText(element("design-waits-note"), lostText(design));
      return announce("Somebody shared a design with you. Choose photos to see them in it.");
    }
    forgetAddress();
    offered = design;
    show("Use this design?", `Somebody shared a design with you. ${editing.choices.pages ? "This page gets its look, and all pages its size, background and colors. Your photos stay." : "Your collage gets its look, and your photos stay."} One Undo brings back how it is now.${design.texts.length > 0 ? " Its texts come too." : ""} ${lostText(design)}`.trim(), true);
  }

  let offered: Design | undefined;
  function show(title: string, text: string, isOffer: boolean): void {
    element("design-title").textContent = title;
    element("design-text").textContent = text;
    element("use-design").hidden = !isOffer;
    element("leave-design").textContent = isOffer ? "Not now" : "OK";
    const image = element<HTMLImageElement>("offered-design");
    image.hidden = true;
    image.alt = editing.choices.photoIds.length > 0 ? "Your photos in this design" : "The design, with drawn photos";
    dialog.open = true;
    const design = offered;
    if (isOffer) void showPicture(image, design!, OFFERED_SIDE, () => dialog.open === true && offered === design);
  }
  element("leave-design").addEventListener("click", () => (dialog.open = false));
  element("use-design").addEventListener("click", () => {
    dialog.open = false;
    if (!offered) return;
    use(offered);
    announce("Your collage has the design now. Undo brings back how it was.");
  });
  element("start-without-design").addEventListener("click", () => {
    wait(undefined);
    forgetAddress();
    document.querySelector<HTMLElement>("#empty [data-choose=photos]")!.focus();
  });
  addEventListener("hashchange", () => void open());
  void open();

  return {
    useWaiting() {
      const design = waiting;
      if (!design) return;
      wait(undefined);
      forgetAddress();
      use(design);
    },
  };
}
