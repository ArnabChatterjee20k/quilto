import type { WordDrawing } from "@quilto/engine";
import { changesFromDesign, lostOf, openDesignLink } from "./design-link.ts";
import type { Design } from "./design-link.ts";
import { isDesignLink } from "./design-address.ts";
import type { DrawDesign } from "./design-picture.ts";
import { canvasOf, photoIdsOfAllPages } from "./collage-choices.ts";
import type { CollageChoices } from "./collage-choices.ts";
import type { Editing } from "./editing.ts";
import { askForLying, lying, needsLying } from "./lying-code.ts";
import { namesOfStyles } from "./anime-styles.ts";
import type { AnimeStyleId } from "./anime-styles.ts";
import { setText } from "./set-text.ts";
import { fitOnScreen } from "./text-fitting.ts";

const lists = new Intl.ListFormat("en");
const DAMAGED = "This link is cut off or changed, so its design can’t be opened. Ask for it again.";

/** As wide as they are at most: see the style sheet. */
const [WAITING_SIDE, OFFERED_SIDE] = [560, 408];

/** A design that came with the page's address. */
export interface DesignOpening {
  /** Call it when the first photos are added. The start page has told of the design, so also one that is still being read is used, once it is there. */
  useWaiting(): void;
}

/**
 * Somebody opened a link with a design in it. On the start page it waits for photos, and the address keeps it until then, also when the page is loaded again.
 * For a collage that is there it is offered. Both show a picture of it, made here. `placedWell` finds the places that suit the photos. `drawAnime` draws these styles over them as a part of the last step, if the design made one.
 */
export function createDesignOpening(editing: Editing, isReady: Promise<void>, placedWell: (choices: CollageChoices) => CollageChoices, draw: DrawDesign, announce: (text: string) => void, drawingOf: (words: string) => Promise<WordDrawing | undefined>, drawAnime: (styles: readonly AnimeStyleId[], isNewStep: boolean) => void): DesignOpening {
  const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
  const dialog = element<HTMLElementTagNameMap["ui-dialog"]>("design-dialog");
  const usual = element("start-usual"), shared = element("start-with-design");
  let waiting: Design | undefined;
  let isReading = false, havePhotosCome = false;

  const forgetAddress = () => history.replaceState(history.state, "", location.pathname + location.search);

  const withDesign = (design: Design) => (choices: CollageChoices) => {
    const changes = changesFromDesign(design, choices, choices.photoIds.length);
    changes.texts?.filter((text) => !choices.texts.includes(text)).forEach(fitOnScreen); // As in a kept collage: they can have been made while another font stood in for theirs.
    return { ...choices, ...changes };
  };

  /** Photos on a surface can only be placed with their code, which the picture of the design has asked for already. */
  async function use(design: Design): Promise<void> {
    if (!lying() && needsLying(withDesign(design)(editing.choices))) await askForLying();
    const before = editing.choices;
    editing.change("Design from a link", placedWell(withDesign(design)(editing.choices)));
    drawAnime(design.animeStyles, editing.choices !== before);
  }

  /** `isWanted` tells whether it is still for the same design. A drawing that fails says so in its place. */
  async function showPicture(image: HTMLImageElement, design: Design, side: number, isWanted: () => boolean): Promise<void> {
    const failed = image.nextElementSibling as HTMLElement;
    URL.revokeObjectURL(image.src);
    image.removeAttribute("src");
    [image.hidden, failed.hidden] = [false, true];
    const { width, height } = canvasOf(design.size);
    image.style.aspectRatio = `${width} / ${height}`; // Its place is there before it.
    const hasPhotos = editing.choices.photoIds.length > 0;
    const file = await draw((choices) => (hasPhotos ? placedWell : (same: CollageChoices) => same)(withDesign(design)(choices)), side, isWanted).catch((error: unknown) => void console.error(error));
    if (!isWanted()) return;
    if (file) return void (image.src = URL.createObjectURL(file));
    [image.hidden, failed.hidden] = [true, false];
    failed.querySelector("button")!.onclick = () => {
      void showPicture(image, design, side, isWanted);
      (image.closest<HTMLElement>("ui-dialog-content") ?? element("start-without-design")).focus(); // The button goes.
    };
    announce(failed.querySelector("span")!.textContent!);
  }

  function wait(design: Design | undefined): void {
    waiting = design;
    element("damaged-design").hidden = true;
    [usual.hidden, shared.hidden] = [design !== undefined, design === undefined];
    const image = element<HTMLImageElement>("waiting-design");
    if (design) void showPicture(image, design, WAITING_SIDE, () => waiting === design);
    else image.hidden = (image.nextElementSibling as HTMLElement).hidden = true;
  }

  const lostText = (design: Design) => {
    const lost = lostOf(design);
    if (lost.length > 0) return `This Quilto can’t use its ${lists.format(lost)}. Load this page again for the newest one.`;
    return design.isFromNewer ? "It comes from a newer Quilto and can look a little different here." : "";
  };

  const animeText = ({ animeStyles }: Design) => (animeStyles.length > 0 ? `It also draws your photos in the anime style ${namesOfStyles(animeStyles)}, which takes a moment.` : "");

  async function open(): Promise<void> {
    if (!isDesignLink(location.hash)) return;
    isReading = true;
    const [link] = await Promise.all([openDesignLink(location.hash, drawingOf), isReady]);
    const isForNewPhotos = havePhotosCome;
    isReading = havePhotosCome = false;
    if (!isDesignLink(location.hash)) return wait(undefined); // Somebody has started without it.
    const isEmpty = photoIdsOfAllPages(editing.choices).length === 0; // Not only an empty page.
    if (!isEmpty || link.kind === "damaged") wait(undefined); // The start page had told of one.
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
      setText(element("design-waits-note"), `${animeText(design)} ${lostText(design)}`.trim());
      return announce("Somebody shared a design with you. Choose photos to see them in it.");
    }
    forgetAddress();
    if (isForNewPhotos) return use(design);
    offered = design;
    show("Use this design?", `Somebody shared a design with you. ${editing.choices.pages ? "This page gets its look, and all pages its size, background and colors. Your photos stay." : "Your collage gets its look, and your photos stay."} One Undo brings back how it is now.${design.texts.length > 0 ? " Its texts come too." : ""} ${animeText(design)} ${lostText(design)}`.trim(), true);
  }

  let offered: Design | undefined;
  function show(title: string, text: string, isOffer: boolean): void {
    element("design-title").textContent = title;
    element("design-text").textContent = text;
    element("use-design").hidden = !isOffer;
    element("use-design").textContent = "Use it";
    element("leave-design").textContent = isOffer ? "Not now" : "OK";
    const image = element<HTMLImageElement>("offered-design");
    image.hidden = (image.nextElementSibling as HTMLElement).hidden = true;
    image.alt = editing.choices.photoIds.length > 0 ? "Your photos in this design" : "The design, with drawn photos";
    dialog.open = true;
    const design = offered;
    if (isOffer) void showPicture(image, design!, OFFERED_SIDE, () => dialog.open === true && offered === design);
  }
  element("use-design").addEventListener("click", () => {
    dialog.open = false;
    if (!offered) return;
    void use(offered).then(() => announce("Your collage has the design now. Undo brings back how it was."));
  });
  element<HTMLButtonElement>("start-without-design").disabled = false;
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
      havePhotosCome = isReading;
      if (!design) return;
      wait(undefined);
      forgetAddress();
      void use(design);
    },
  };
}
