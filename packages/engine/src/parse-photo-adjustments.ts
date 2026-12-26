import { adjustmentLimits as limits, hasTones, noAdjustments } from "./photo-adjustments.ts";
import type { PhotoAdjustments } from "./photo-adjustments.ts";
import type { Color } from "./background.ts";
import { effectColorCounts } from "./effect-colors.ts";
import { photoEffects } from "./photo-effects.ts";

/**
 * Copies the known values out of something saved, such as a photo's own. A value that can't be used does nothing and costs
 * only itself, and one outside its limits goes to the nearest. Undefined when it is not an object at all. Never throws.
 */
export function parsePhotoAdjustments(value: unknown): PhotoAdjustments | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const parsed: { -readonly [Name in keyof PhotoAdjustments]: PhotoAdjustments[Name] } = { ...noAdjustments };
  let isSkinKnown = false;
  for (const name of Object.keys(noAdjustments) as Exclude<keyof PhotoAdjustments, "effectColors">[]) {
    let from: unknown;
    try {
      from = (value as Record<string, unknown>)[name]; // Read once: a getter could answer differently the next time, or throw.
    } catch {
      continue;
    }
    if (name === "effect") {
      parsed.effect = photoEffects.find(({ id }) => id === from)?.id ?? "none"; // One from a newer Quilto shows nothing.
      continue;
    }
    if (typeof from !== "number" || Number.isNaN(from)) continue;
    if (name === "skinKept") isSkinKnown = true;
    parsed[name] = Math.max(["fade", "vignette", "grain", "skinKept", "strength", "effectStrength"].includes(name) ? limits.minOfThoseWithoutLess : limits.min, Math.min(limits.max, from)) || 0; // Never -0.
  }
  const colors = colorsIn(value as Record<string, unknown>, parsed.effect === "none" ? 0 : effectColorCounts[parsed.effect] ?? 0);
  if (colors) parsed.effectColors = colors;
  // Saved before this could be chosen, so it stays as it was. Without colors in the shade and the light it does nothing.
  if (!hasTones(parsed)) parsed.skinKept = 0;
  else if (!isSkinKnown) parsed.skinKept = 100;
  return parsed;
}

/** All of them or none, because two that belong together are of no use alone. */
function colorsIn(value: Record<string, unknown>, count: number): readonly Color[] | undefined {
  try {
    const from = value.effectColors;
    if (!Array.isArray(from) || count === 0 || from.length !== count) return undefined;
    const colors = Array.from(from, (color: unknown) => (Array.isArray(color) ? Array.from({ length: 3 }, (_, i): unknown => color[i]) : []));
    if (!colors.every((color) => color.length === 3 && color.every((part) => typeof part === "number" && part >= 0 && part <= 1))) return undefined;
    return colors.map((color) => [...color, 1] as unknown as Color);
  } catch {
    return undefined; // A getter can throw.
  }
}
