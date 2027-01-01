import "@ui-sdk/web/dialog";
import { designLink, hasWords, LONGEST_LINK } from "./design-link.ts";
import { countCopiedLink } from "./counting.ts";
import type { Editing } from "./editing.ts";
import { writeOnButton } from "./button-words.ts";
import { setText } from "./set-text.ts";

/** The desktop app's own address opens nothing elsewhere. */
const WEBSITE = "https://arnabchatterjee20k.github.io/quilto/";
const numbers = new Intl.NumberFormat("en"), lists = new Intl.ListFormat("en");

/** Both know whether the device can share the file with the photos, or only save it. */
export interface FileWithPhotos {
  readonly canShare: boolean;
  send(): void;
}

/** Share copies a link that has the design in it, and its sheet has what else there is to share. Nothing is made before a press, and nothing goes to a server. `hasOtherAnime` tells whether photos have an anime style that isn't known to be over all of them: it was for one photo, or an older Quilto drew it. */
export function createSharing(editing: Editing, file: FileWithPhotos, hasOtherAnime: () => boolean, announce: (text: string) => void): void {
  const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
  const dialog = element<HTMLElementTagNameMap["ui-dialog"]>("share-dialog");
  const tick = element<HTMLElementTagNameMap["ui-checkbox"]>("share-texts");
  const title = element("share-title"), copy = element<HTMLButtonElement>("copy-link"), field = element<HTMLInputElement>("design-link");
  const page = window.saveFile ? WEBSITE : `${location.origin}${location.pathname}`;
  /** What the clipboard has from this sheet. */
  let copied: { readonly withTexts: boolean } | undefined;
  let attempt = 0;

  function show(note: string): void {
    const withTexts = tick.checked === true, isCopied = copied?.withTexts === withTexts;
    title.toggleAttribute("data-is-copied", isCopied);
    setText(title.querySelector("span")!, isCopied ? "Link copied" : "Share");
    writeOnButton(copy, isCopied ? "Copy again" : withTexts ? "Copy link with texts" : "Copy link");
    setText(element("share-note"), note);
  }

  function noteAbout(over: number): string {
    const { background, isFreeform, pages, captions, photoIds, ownAdjustments } = editing.choices;
    const missing = [
      ...(pages ? ["the other pages"] : []), ...(background.kind === "image" ? ["your own background picture"] : []), ...(isFreeform ? ["places by hand"] : []),
      ...(photoIds.some((id) => captions[id]) ? ["captions"] : []), ...(photoIds.some((id) => ownAdjustments[id]) ? ["colors of single photos"] : []),
      ...(hasOtherAnime() ? ["some of its anime styles"] : []),
    ];
    return [
      over > 0 && `This design is ${numbers.format(over)} ${over === 1 ? "letter" : "letters"} too long for a link. ${tick.checked ? "Leave out your texts, or use" : "Use"} fewer stickers.`,
      missing.length > 0 && `Not in the link: ${lists.format(missing)}.`,
    ].filter(Boolean).join(" ");
  }

  async function copyLink(): Promise<void> {
    const mine = ++attempt, withTexts = tick.checked === true;
    field.hidden = true;
    const link = designLink(editing.choices, withTexts).then((design) => page + design);
    const usable = link.then((made) => {
      if (made.length > LONGEST_LINK) throw new RangeError("Too long");
      return made;
    });
    const hasCopied = await copyText(usable).then(() => true, () => false);
    const made = await link;
    if (mine !== attempt) return;
    const over = made.length - LONGEST_LINK;
    if (hasCopied) copied = { withTexts };
    show(over <= 0 && !hasCopied ? `This browser doesn’t let Quilto copy, so copy the link from here. ${noteAbout(over)}`.trim() : noteAbout(over));
    if (hasCopied) {
      announce("Link copied");
      countCopiedLink(editing.choices);
    }
    if (hasCopied || over > 0) return;
    field.value = made;
    field.hidden = false;
    field.focus();
    field.select();
  }

  dialog.addEventListener("openchange", ({ detail }) => {
    attempt++;
    if (!detail.value) return;
    element("share-texts-row").hidden = !hasWords(editing.choices);
    tick.checked = false;
    copied = undefined;
    writeOnButton(element("send-with-photos"), file.canShare ? "Send with photos…" : "Save with photos…");
    show("");
    void copyLink();
  });
  tick.addEventListener("checkedchange", () => queueMicrotask(() => {
    if (!dialog.open) return;
    attempt++;
    field.hidden = true;
    show(noteAbout(0));
  }));
  copy.addEventListener("click", () => void copyLink());
  element("send-with-photos").addEventListener("click", () => {
    dialog.open = false;
    file.send();
  });
}

/** Some browsers let a page copy only right after the press, so they are told before the text is there. */
async function copyText(text: Promise<string>): Promise<void> {
  if (typeof ClipboardItem === "undefined") return navigator.clipboard.writeText(await text);
  return navigator.clipboard.write([new ClipboardItem({ "text/plain": text.then((made) => new Blob([made], { type: "text/plain" })) })]);
}
