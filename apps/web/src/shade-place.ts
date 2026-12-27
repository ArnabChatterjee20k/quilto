import type { CanvasSize, FaceBox, Thumbnail } from "@quilto/engine";
import { coveredAt, drawnLight, isStanding, onSheet, repeats, shaded, startingLight } from "./light-and-shadow.ts";
import type { Corner, LightAndShadow, ShadeKind, ShadeSheet } from "./light-and-shadow.ts";
import type { Area } from "./text-place.ts";

/** How bright the skin of a face is, and its eyes and mouth, as people see it: from 0 to 100. */
export interface FaceTones {
  readonly skin: number;
  readonly features: number;
}
export interface FaceInLight extends FaceTones {
  /** On the collage. */
  readonly area: Area;
}

/** Where nothing of a face can be read. */
const usualTones: FaceTones = { skin: 65, features: 25 };

/** From a very small copy of the photo. */
export function tonesOf(photo: Thumbnail | undefined, face: FaceBox): FaceTones {
  if (!photo) return usualTones;
  const { width, height, pixels } = photo;
  const lightness: number[] = [];
  // Without its edges, where hair and the background are.
  const [left, right, top, bottom] = [face.x + face.width * 0.2, face.x + face.width * 0.8, face.y + face.height * 0.2, face.y + face.height * 0.9];
  for (let y = Math.max(0, Math.floor(top * height)); y < Math.min(height, bottom * height); y++)
    for (let x = Math.max(0, Math.floor(left * width)); x < Math.min(width, right * width); x++) {
      const at = (y * width + x) * 4;
      lightness.push(lightnessOf([pixels[at]! / 255, pixels[at + 1]! / 255, pixels[at + 2]! / 255]));
    }
  if (lightness.length === 0) return usualTones;
  lightness.sort((a, b) => a - b);
  const skin = lightness[Math.floor(lightness.length * 0.6)]!;
  // In so small a copy, eyes and mouth are mixed with the skin around them. They are darker than that, and never as bright as it.
  return { skin, features: Math.min(skin * 0.6, lightness[Math.floor(lightness.length * 0.05)]!) };
}

function lightnessOf([red, green, blue]: readonly [number, number, number]): number {
  const [r, g, b] = [red, green, blue].map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  const light = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return light > 0.008856 ? 116 * Math.cbrt(light) - 16 : light * 903.3;
}
/** The gray that is as bright. */
function grayOf(lightness: number): number {
  const light = lightness > 8 ? ((lightness + 16) / 116) ** 3 : lightness / 903.3;
  return light <= 0.0031308 ? light * 12.92 : 1.055 * light ** (1 / 2.4) - 0.055;
}

/** So much difference between the skin and the eyes and mouth makes a face easy to recognize. */
const CLEAR_DIFFERENCE = 40;
/** What a face keeps at least of that difference: more of it when there is less. */
const leastKept = (difference: number) => 0.67 + 0.18 * Math.max(0, Math.min(1, (CLEAR_DIFFERENCE - difference) / 20));
/** Points across and down a face that are looked at. */
const POINTS = 5;
const WEAKEST_START = 20;
const WEAKEST_LIGHT = 25;

/** Which part of the difference between skin, eyes and mouth is left where so much of the light is covered. */
export function keptIn({ skin, features }: FaceTones, light: Parameters<typeof shaded>[1], covered: number): number {
  const seen = (lightness: number) => {
    const [red, green, blue] = shaded([grayOf(lightness), grayOf(lightness), grayOf(lightness), 1], light, covered);
    return lightnessOf([red, green, blue]);
  };
  return Math.min(1, (seen(skin) - seen(features)) / Math.max(1, skin - features));
}

/** A new one on this collage: from the side where the faces stay clearest, and weaker when one of them would still lose too much. */
export function lightFor(kind: ShadeKind, sheet: ShadeSheet, canvas: CanvasSize, faces: readonly FaceInLight[], isDark = false, from?: Corner): LightAndShadow {
  const start = startingLight(kind, isDark);
  if (from && isStanding(kind)) from = from.endsWith("left") ? "top-left" : "top-right";
  const sides = (from ? [from] : isStanding(kind) ? (["top-right", "top-left"] as const) : (["top-right", "top-left", "bottom-right", "bottom-left"] as const)).map((from) => {
    const light = { ...start, from };
    const drawn = drawnLight(light, sheet), place = onSheet(light, canvas);
    const covered = faces.map(({ area }) => {
      const points = Array.from({ length: POINTS ** 2 }, (_, i) => coveredAt(drawn, place, repeats(kind),
        (area.left + ((i % POINTS + 0.5) / POINTS) * (area.right - area.left)) / canvas.width, (area.top + ((Math.floor(i / POINTS) + 0.5) / POINTS) * (area.bottom - area.top)) / canvas.height)).sort((a, b) => b - a);
      // Bright light washes a face out, as shade hides it.
      return (light.brightness === undefined ? [points] : [points, points.toReversed()]).map((all) => {
        const third = all.slice(0, Math.ceil(all.length / 3));
        return third.reduce((sum, one) => sum + one, 0) / third.length;
      });
    });
    // One dark face is worse than several that are a little darker. The sun mostly comes from above.
    const lost = faces.map((face, i) => (1 - leastIn(face, start, covered[i]!)) / (1 - leastKept(face.skin - face.features)));
    return { light, covered, cost: Math.max(0, ...lost) * 2 + lost.reduce((sum, one) => sum + one, 0) / Math.max(1, faces.length) + (from.startsWith("bottom") ? 0.5 : 0) };
  });
  const { light, covered } = sides.reduce((best, one) => (one.cost < best.cost - 1e-9 ? one : best));
  let { strength, brightness } = light;
  const isLost = (part: number) => faces.some((face, i) => covered[i]![part] !== undefined && keptIn(face, { ...light, strength, ...(brightness !== undefined && { brightness }) }, covered[i]![part]!) < leastKept(face.skin - face.features));
  while (strength > WEAKEST_START && isLost(0)) strength -= 1;
  while (brightness !== undefined && brightness > WEAKEST_LIGHT && isLost(1)) brightness -= 1;
  return { ...light, strength, ...(brightness !== undefined && { brightness }) };
}
const leastIn = (face: FaceTones, light: LightAndShadow, covered: readonly number[]) => Math.min(...covered.map((one) => keptIn(face, light, one)));
