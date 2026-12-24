import type { Collage } from "@quilto/engine";
import { sheetOf, sizeName } from "./collage-choices.ts";
import type { ChosenSize } from "./collage-choices.ts";
import { CM_PER_INCH, PRINT_DPI } from "./own-size.ts";
import { pictureDpi, pictureSize } from "./picture.ts";

/** How large the picture prints, and how good that looks. */
export function printNote(collage: Collage, scale: number, size: ChosenSize): string {
  const sheet = sheetOf(size);
  if (!sheet) {
    const { width, height } = pictureSize(collage, scale);
    const inCm = (pixels: number) => {
      const cm = (pixels * CM_PER_INCH) / PRINT_DPI;
      return cm < 10 ? Math.floor(cm * 10) / 10 : Math.floor(cm);
    };
    return `Prints sharply up to ${inCm(width)} × ${inCm(height)} cm.`;
  }
  const dpi = pictureDpi(collage, scale, sheet);
  const look = dpi >= 240 ? "enough to look sharp up close" : dpi >= 140 ? "a little soft up close, good on a wall" : "soft up close, good from a few steps away";
  return `Prints ${typeof size === "string" ? `${sheet.width} × ${sheet.height} cm` : sizeName(size)} at ${dpi} dpi, ${look}.`;
}
