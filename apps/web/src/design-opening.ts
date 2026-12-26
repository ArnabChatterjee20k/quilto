import "@ui-sdk/web/dialog";
import { changesFromDesign, isDesignLink, lostOf, openDesignLink } from "./design-link.ts";
import type { Design } from "./design-link.ts";
import type { CollageChoices } from "./collage-choices.ts";
import type { Editing } from "./editing.ts";
import { setText } from "./set-text.ts";

const lists = new Intl.ListFormat("en");
const DAMAGED = "This link is cut off or changed, so its design can’t be opened. Ask for it again.";

/** A design that came with the page's address. */
export interface DesignOpening {
  /** Call it when the first photos are added. */
  useWaiting(): void;
}

/**
 * Somebody opened a link with a design in it. On the start page it waits for photos, and the address keeps it until then, also when the page is loaded again.
 * For a collage that is there it is offered. `placedWell` finds the places that suit the photos.
 */
export function createDesignOpening(editing: Editing, isReady: Promise<void>, placedWell: (choices: CollageChoices) => CollageChoices, announce: (text: string) => void): DesignOpening {
  const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
  const dialog = element<HTMLElementTagNameMap["ui-dialog"]>("design-dialog");
  const usual = element("start-usual"), shared = element("start-with-design");
  let waiting: Design | undefined;

  const forgetAddress = () => history.replaceState(history.state, "", location.pathname + location.search);

  function use(design: Design): void {
    const { choices } = editing;
    editing.change("Design from a link", placedWell({ ...choices, ...changesFromDesign(design, choices, choices.photoIds.length) }));
  }

  function wait(design: Design | undefined): void {
    waiting = design;
    [usual.hidden, shared.hidden] = [design !== undefined, design === undefined];
  }

  const lostText = (design: Design) => {
    const lost = lostOf(design);
    if (lost.length > 0) return `This Quilto can’t use its ${lists.format(lost)}. Load this page again for the newest one.`;
    return design.isFromNewer ? "It comes from a newer Quilto and can look a little different here." : "";
  };

  async function open(): Promise<void> {
    if (!isDesignLink(location.hash)) return;
    const [link] = await Promise.all([openDesignLink(location.hash), isReady]);
    const isEmpty = editing.choices.photoIds.length === 0;
    if (link.kind === "damaged") {
      forgetAddress();
      if (isEmpty) element("before-start").textContent = DAMAGED;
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
    show("Use this design?", `Somebody shared a design with you. Your collage gets its look, and your photos stay. One Undo brings back how it is now.${design.texts.length > 0 ? " Its texts come too." : ""} ${lostText(design)}`.trim(), true);
  }

  let offered: Design | undefined;
  function show(title: string, text: string, isOffer: boolean): void {
    element("design-title").textContent = title;
    element("design-text").textContent = text;
    element("use-design").hidden = !isOffer;
    element("leave-design").textContent = isOffer ? "Not now" : "OK";
    dialog.open = true;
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
