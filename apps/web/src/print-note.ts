import type { Collage } from "@quilto/engine";
import { isTooSmall } from "./captions.ts";
import type { PlacedCaption } from "./captions.ts";
import { sheetOf, sizeName, uprightPapers } from "./collage-choices.ts";
import type { ChosenSize } from "./collage-choices.ts";
import { CM_PER_INCH, PRINT_DPI } from "./own-size.ts";
import { pictureDpi, pictureSize } from "./picture.ts";
import type { pictureScales } from "./picture.ts";

const numbers = new Intl.NumberFormat("en");

/** What a file with this many pixels per canvas pixel is for. */
export function purposeOf(size: ChosenSize, choice: keyof typeof pictureScales, scale: number): string {
  if (choice === "quick-share") return "Quick share, for messages";
  if (!sheetOf(size)) return { "smaller-print": scale === 1 ? "Smaller, to post" : "Smaller print", "full-quality": scale > 1 ? "Full quality, to zoom in on every photo" : "Full quality, to post or keep", "large-print": "Large print" }[choice];
  return choice !== "full-quality" ? `For a ${choice === "large-print" ? "larger" : "smaller"} print, ${paperOf(size, scale)}` : `For printing, ${typeof size === "string" ? sizeName(size) : paperOf(size, 1)}`;
}

/** The same without what it is good for. */
export function shortPurposeOf(...[size, choice, scale]: Parameters<typeof purposeOf>): string {
  const purpose = purposeOf(size, choice, scale);
  return `${purpose[0]!.toLowerCase()}${(sheetOf(size) && choice !== "quick-share" ? purpose : purpose.split(",")[0]!).slice(1)}`;
}

/** The paper that a size in cm or inches prints on, `scale` times as wide. */
export function paperOf(size: ChosenSize, scale: number): string {
  const { width, height, unit } = typeof size === "string" ? { ...sheetOf(size)!, unit: "cm" } : size;
  const [across, down] = [width, height].map((side) => (scale !== 1 ? Math.round(side * scale * 10) / 10 : side));
  return `${across} × ${down} ${unit}`;
}

/** How large the picture prints, and how good that looks. Nothing for a picture that isn't for printing. With photos or a background that are too small for their place, it doesn't look sharp whatever the file has. */
export function printNote(collage: Collage, scale: number, size: ChosenSize, softPhotoCount: number, hasSoftBackground = false, paperScale = Math.max(1, scale)): string {
  const sheet = sheetOf(size);
  const dpi = pictureDpi(collage, scale, sheet, paperScale);
  const small = [
    ...(softPhotoCount > 0 ? [softPhotoCount === 1 ? "1 photo" : `${numbers.format(softPhotoCount)} photos`] : []),
    ...(hasSoftBackground ? [`${softPhotoCount > 0 ? "the" : "The"} picture in the background`] : []),
  ];
  const softly = small.length > 0 && ` at ${dpi} dpi. ${small.join(" and ")} ${small.length + softPhotoCount > 2 ? "are" : "is"} too small to look sharp at this size.${hasSoftBackground ? softPhotoCount > 0 ? " Blurring the background hides it there." : " Blurring it hides that." : ""}`;
  if (!sheet) {
    const { width, height } = pictureSize(collage, scale);
    const inCm = (pixels: number) => {
      const cm = (pixels * CM_PER_INCH) / PRINT_DPI;
      return cm < 10 ? Math.floor(cm * 10) / 10 : Math.floor(cm);
    };
    const printed = `${inCm(width)} × ${inCm(height)} cm`;
    if (softly) return `Prints ${printed}${softly}`;
    if (scale < 1) return ""; // For messages.
    const paper = largestPaper((width * CM_PER_INCH) / PRINT_DPI, (height * CM_PER_INCH) / PRINT_DPI);
    return paper ? `Prints well up to ${paper.replaceAll(" ", "\u00a0")}.` : scale > 1 ? `Prints sharply up to ${printed}.` : ""; // Smaller ones are for screens.
  }
  const printed = paperOf(size, paperScale);
  if (softly) return `Prints ${printed}${softly}`;
  const look = dpi >= 240 ? "enough to look sharp up close" : dpi >= 140 ? "a little soft up close, good on a wall" : "soft up close, good from a few steps away";
  return `Prints ${printed} at ${dpi} dpi, ${look}.`;
}

/** Of those in the Size section, the largest one that a picture of this size covers, in cm. */
function largestPaper(width: number, height: number): string | undefined {
  const [long, short] = [Math.max(width, height), Math.min(width, height)];
  const [largest] = uprightPapers.filter(({ sheet }) => sheet.height <= long && sheet.width <= short).sort((a, b) => b.sheet.width * b.sheet.height - a.sheet.width * a.sheet.height);
  return largest?.name;
}

/** Why full quality has more pixels with many photos. */
export function zoomNote(pixelsAcross: number): string {
  return `Zoomed in, a small photo is about ${numbers.format(Math.round(pixelsAcross / 10) * 10)} pixels wide.${pixelsAcross < 200 ? " More doesn’t fit into one picture. In a collage with fewer photos, each is larger." : ""}`;
}

const MOST_QUOTED = 30;

/** Says how many captions lose their last words, and how many nobody can read. One can be both, and then it counts twice: larger letters alone would not bring its words back. */
export function captionNote(captions: readonly Pick<PlacedCaption, "size" | "isCut">[], collage: Pick<Collage, "canvas" | "within">): string {
  const [cutCount, smallCount] = [captions.filter(({ isCut }) => isCut).length, captions.filter((caption) => isTooSmall(caption, collage)).length];
  const about = (count: number, one: string, more: string) => (count === 0 ? [] : [count === 1 ? `1 caption ${one}.` : `${numbers.format(count)} captions ${more}.`]);
  return [...about(cutCount, "doesn’t fit and ends in “…”", "don’t fit and end in “…”"), ...about(smallCount, "is too small to read", "are too small to read")].join(" ");
}

/** Says which texts reach over the collage's edge, which have nearly the background's color, and which are as light or dark as the photos behind them. */
export function textNote(cut: readonly string[], lost: readonly string[], lostOnPhotos: readonly string[] = []): string {
  const about = (words: readonly string[], what: string, whatOfMore = what) =>
    words.length === 0 ? [] : [words.length === 1 ? `“${quoted(words[0]!)}” is ${what}.` : `${words.length} texts are ${whatOfMore}.`];
  return [...about(cut, "cut off at the edge"), ...about(lost, "hard to read on this background"), ...about(lostOnPhotos, "hard to read where it is", "hard to read where they are")].join(" ");
}

function quoted(words: string): string {
  const line = words.replace(/\s+/g, " ").trim();
  const letters = [...line];
  return letters.length > MOST_QUOTED ? `${letters.slice(0, MOST_QUOTED).join("").trim()}…` : line;
}
