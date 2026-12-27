import type { CollageText } from "@quilto/engine";
import { sheetOf, sizeName, textsForName } from "./collage-choices.ts";
import type { ChosenSize } from "./collage-choices.ts";
import type { pictureScales } from "./picture.ts";
import { paperOf } from "./print-note.ts";

/** A system allows 255 bytes for a whole name. */
const MOST_TITLE_BYTES = 120;
/** Not allowed in a file name on every system, or without a meaning there. */
const NOT_IN_NAMES = /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}<>:"/\\|?*]+/gu;
/** They turn the direction of what follows, so a name could end up looking like another one. */
const DIRECTION_MARKS = /[\u200e\u200f\u061c\u202a-\u202e\u2066-\u2069\ufeff]/gu;

/** Something that can be seen. */
const VISIBLE = /[^\s\p{Cf}\p{Default_Ignorable_Code_Point}\u2800]/u;
/** Windows keeps these for its devices, also with an ending. */
const DEVICE_NAMES = /^(con|prn|aux|nul|com[\d¹²³]|lpt[\d¹²³]) ?\. ?/iu;

const letters = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const bytes = new TextEncoder();

/**
 * The name of a saved picture, without the ending: the title or else the largest text, and the size, or the size and the day,
 * such as "Quilto story 2026-12-24". One of several pages has its number in front: "2 Summer, story". Each choice in the export dialog has its own, so nobody sends the small one to a print shop.
 */
export function pictureName(size: ChosenSize, choice: keyof typeof pictureScales, scale: number, texts: readonly CollageText[], now: Date, page?: PageOfPicture): string {
  const sizeInName = sizeOfFile(size, choice, scale).replace(/ \d+:\d+$/, "").replace("×", "x").replace(/^[A-Z](?=[a-z])/, (letter) => letter.toLowerCase());
  const title = titleIn(texts);
  return numberOf(page) + (title ? `${title}, ${sizeInName}` : `Quilto ${sizeInName} ${dayOf(now)}`);
}

/** Counted from 1. */
export interface PageOfPicture {
  readonly number: number;
  readonly count: number;
}

/** The same for a video, which has only one size. */
export function videoName(texts: readonly CollageText[], now: Date, page?: PageOfPicture): string {
  return `${numberOf(page)}${titleIn(texts) ?? `Quilto video ${dayOf(now)}`}`;
}

/** In front and with zeros, so that folders show the pages in their order, whatever their titles are. */
function numberOf(page: PageOfPicture | undefined): string {
  return page ? `${`${page.number}`.padStart(`${page.count}`.length, "0")} ` : "";
}

/** The same for a collage that is saved as a file, such as "Quilto 2026-12-24". */
export function collageFileName(texts: readonly CollageText[], now: Date): string {
  return titleIn(texts) ?? `Quilto ${dayOf(now)}`;
}

/** What all pages are named after together: the first one that has a title. */
export const textsForAll = (pages: readonly (readonly CollageText[])[]): readonly CollageText[] => pages.find((texts) => titleIn(texts) !== undefined) ?? [];

function titleIn(texts: readonly CollageText[]): string | undefined {
  return textsForName(texts).map(({ words }) => titleFrom(words)).find((title) => title !== "");
}

function dayOf(now: Date): string {
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((part) => `${part}`.padStart(2, "0")).join("-");
}

function sizeOfFile(size: ChosenSize, choice: keyof typeof pictureScales, scale: number): string {
  if (choice === "quick-share") return "small";
  if (choice === "full-quality") return sizeName(size);
  if (sheetOf(size)) return paperOf(size, scale);
  if (typeof size === "string" && scale <= 1) return `${size.replace(/ \d+:\d+$/, "")} smaller`;
  if (typeof size === "string") return `${size.replace(/ \d+:\d+$/, "")} large print`;
  return sizeName({ ...size, width: Math.round(size.width * scale), height: Math.round(size.height * scale) });
}

function titleFrom(words: string): string {
  const usable = words.normalize("NFC").replace(DIRECTION_MARKS, "").replace(NOT_IN_NAMES, " ").replace(/\s+/g, " ").replace(/^[. ]+/, "").trim().replace(DEVICE_NAMES, "$1 ").trim();
  if (!VISIBLE.test(usable)) return "";
  let [title, size] = ["", 0];
  for (const { segment } of letters.segment(usable)) {
    size += bytes.encode(segment).length;
    if (size > MOST_TITLE_BYTES) return title.replace(/(?<=.{20}) [^ ]*$/u, "").trim(); // Not in the middle of a word.
    title += segment;
  }
  return title;
}
