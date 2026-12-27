import { oklabFromSrgb } from "@quilto/engine";
import type { Color } from "@quilto/engine";

/** From this many degrees on, up to the next one, as hues go round in OKLab. */
const hues: readonly (readonly [from: number, name: string])[] = [
  [0, "red"], [38, "orange"], [75, "yellow"], [115, "green"], [172, "turquoise"], [215, "blue"], [278, "purple"], [327, "pink"],
];

/** What a person would call the color, such as "Dark red". Goes by how light and how strong it looks. */
export function colorName([red, green, blue]: Color): string {
  const [lightness, a, b] = oklabFromSrgb(red, green, blue);
  const strength = Math.hypot(a, b);
  const hue = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
  if (lightness > 0.965 && strength < 0.008) return "White";
  if (lightness < (strength < 0.03 ? 0.22 : 0.13)) return "Black";
  const name = strength < greyBelow(hue, lightness) ? "grey" : hueName(hue, lightness, strength);
  // Strong yellow is lighter than light blue. What makes a color light is the white in it.
  const isLight = lightness > 0.8 && Math.min(red, green, blue) > 0.5 && name !== "beige";
  const words = lightness < (name === "green" || name === "grey" ? 0.45 : 0.41) ? `dark ${name}` : isLight ? `light ${name}` : name;
  return words[0]!.toUpperCase() + words.slice(1);
}

/** A bluish grey still looks grey where a brownish one doesn't. In a light color less is enough to see. */
function greyBelow(hue: number, lightness: number): number {
  if (lightness > 0.8) return hue > 38 && hue < 115 ? 0.012 : 0.018;
  return hue > 172 && hue < 278 ? 0.033 : 0.022;
}

/** Dull and dark ones have other names than strong ones, above all between red and green. */
function hueName(hue: number, lightness: number, strength: number): string {
  if (hue >= 327 && hue < 352 && lightness < 0.54) return "purple";
  if (hue >= 352 || hue < 12) return lightness < 0.5 ? "red" : "pink";
  if (hue < 38) return lightness > 0.7 ? "pink" : strength < 0.065 ? "brown" : "red";
  if (hue < 115 && lightness > 0.7 && strength < (hue < 98 ? 0.085 : 0.06)) return "beige";
  if (hue >= 98 && hue < (lightness < 0.68 ? 128 : 115) && lightness < 0.78 && strength < 0.13) return "olive";
  if (hue < 98 && (lightness < 0.55 || (lightness < 0.7 && strength < 0.15))) return "brown";
  return hues.findLast(([from]) => hue >= from)![1];
}
