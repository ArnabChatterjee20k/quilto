import { oklabFromSrgb } from "@quilto/engine";
import type { Color } from "@quilto/engine";

/** What a person would call the color, such as "Dark red". It goes by how colors look, so by OKLab. */
export function colorName([red, green, blue]: Color): string {
  const [lightness, a, b] = oklabFromSrgb(red, green, blue);
  const colorfulness = Math.hypot(a, b);
  const hue = (Math.atan2(b, a) * 180 / Math.PI + 360) % 360;
  if (lightness > 0.97 && colorfulness < 0.03) return "White";
  if (lightness < 0.24 && colorfulness < 0.04) return "Black";
  // A light color with a little yellow in it already looks like paper.
  const isGrey = colorfulness < (lightness > 0.85 && hue > 50 && hue < 115 ? 0.01 : 0.025);
  const name = isGrey ? "grey" : hueName(hue, lightness, colorfulness);
  const words = lightness < 0.41 ? `dark ${name}` : lightness > 0.8 && colorfulness < 0.15 && name !== "beige" ? `light ${name}` : name;
  return words[0]!.toUpperCase() + words.slice(1);
}

/** `hue` is in degrees. The dull and dark colors between red and yellow have names of their own. */
function hueName(hue: number, lightness: number, colorfulness: number): string {
  if (hue < 5 || hue >= 320) return lightness < 0.5 ? "purple" : "pink";
  if (hue < 38) return lightness > 0.7 ? "pink" : colorfulness < 0.06 ? "brown" : "red";
  if (hue < 100) {
    if (colorfulness < 0.08 && lightness > 0.72) return "beige";
    if (colorfulness < 0.08 || lightness < (hue >= 75 ? 0.7 : colorfulness < 0.14 ? 0.62 : 0.55)) return "brown";
    return hue < 75 ? "orange" : "yellow";
  }
  if (hue < 115 && lightness > 0.7) return "yellow";
  if (hue < 175) return "green";
  if (hue < 215) return "turquoise";
  return hue < 285 ? "blue" : "purple";
}
