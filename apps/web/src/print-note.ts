import type { Collage } from "@quilto/engine";
import { sheetOf, sizeName } from "./collage-choices.ts";
import type { ChosenSize } from "./collage-choices.ts";
import { CM_PER_INCH, PRINT_DPI } from "./own-size.ts";
import { pictureDpi, pictureSize } from "./picture.ts";

const numbers = new Intl.NumberFormat("en");

/** How large the picture prints, and how good that looks. With photos that are too small for their place, it doesn't look sharp whatever the file has. */
export function printNote(collage: Collage, scale: number, size: ChosenSize, softPhotoCount: number): string {
  const sheet = sheetOf(size);
  const dpi = pictureDpi(collage, scale, sheet);
  const softly = softPhotoCount > 0 && ` at ${dpi} dpi. ${softPhotoCount === 1 ? "1 photo is" : `${numbers.format(softPhotoCount)} photos are`} too small to look sharp at this size.`;
  if (!sheet) {
    const { width, height } = pictureSize(collage, scale);
    const inCm = (pixels: number) => {
      const cm = (pixels * CM_PER_INCH) / PRINT_DPI;
      return cm < 10 ? Math.floor(cm * 10) / 10 : Math.floor(cm);
    };
    const printed = `${inCm(width)} × ${inCm(height)} cm`;
    return softly ? `Prints ${printed}${softly}` : `Prints sharply up to ${printed}.`;
  }
  const printed = typeof size === "string" ? `${sheet.width} × ${sheet.height} cm` : sizeName(size);
  if (softly) return `Prints ${printed}${softly}`;
  const look = dpi >= 240 ? "enough to look sharp up close" : dpi >= 140 ? "a little soft up close, good on a wall" : "soft up close, good from a few steps away";
  return `Prints ${printed} at ${dpi} dpi, ${look}.`;
}

const MOST_QUOTED = 30;

/** Says which texts reach over the collage's edge. */
export function cutNote(words: readonly string[]): string {
  if (words.length === 0) return "";
  if (words.length > 1) return `${words.length} texts are cut off at the edge.`;
  const line = words[0]!.replace(/\s+/g, " ").trim();
  const letters = [...line];
  return `“${letters.length > MOST_QUOTED ? `${letters.slice(0, MOST_QUOTED).join("").trim()}…` : line}” is cut off at the edge.`;
}
