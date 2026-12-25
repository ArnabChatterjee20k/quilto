import type { Color } from "@quilto/engine";

/** From this many degrees around the color wheel on, up to the next one. */
const hues: readonly (readonly [from: number, name: string])[] = [
  [0, "red"], [15, "orange"], [42, "yellow"], [68, "green"], [165, "turquoise"], [195, "blue"], [250, "purple"], [290, "pink"], [345, "red"],
];

/** What a person would call the color, such as "Dark red". */
export function colorName([red, green, blue]: Color): string {
  const [most, least] = [Math.max(red, green, blue), Math.min(red, green, blue)];
  const lightness = (most + least) / 2;
  const colorfulness = most - least;
  if (lightness > 0.98) return "White";
  if (lightness < 0.04) return "Black";
  const [name, darkBelow] = colorfulness < 0.045 ? ["grey", 0.35] as const : hueName(hueOf(red, green, blue), lightness, colorfulness, most);
  const words = lightness < darkBelow ? `dark ${name}` : lightness > 0.75 && name !== "beige" ? `light ${name}` : name;
  return words[0]!.toUpperCase() + words.slice(1);
}

function hueName(hue: number, lightness: number, colorfulness: number, most: number): readonly [name: string, darkBelow: number] {
  const name = hues.findLast(([from]) => hue >= from)![1];
  const isWarm = hue >= 15 && hue < 68;
  if (isWarm && lightness > 0.7 && colorfulness < 0.35) return ["beige", 0];
  if (hue >= 15 && hue < 50 && most < 0.72) return ["brown", 0.3];
  if (name === "red" && lightness > 0.7) return ["pink", 0];
  return [name, 0.3];
}

function hueOf(red: number, green: number, blue: number): number {
  const most = Math.max(red, green, blue);
  const range = most - Math.min(red, green, blue);
  const sixth = most === red ? ((green - blue) / range + 6) % 6 : most === green ? (blue - red) / range + 2 : (red - green) / range + 4;
  return sixth * 60;
}
