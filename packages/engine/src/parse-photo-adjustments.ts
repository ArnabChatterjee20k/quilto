import { adjustmentLimits as limits, hasTones, noAdjustments } from "./photo-adjustments.ts";
import type { PhotoAdjustments } from "./photo-adjustments.ts";
import { photoEffects } from "./photo-effects.ts";

/**
 * Copies the known values out of something saved, such as a photo's own. A value that can't be used does nothing and costs
 * only itself, and one outside its limits goes to the nearest. Undefined when it is not an object at all. Never throws.
 */
export function parsePhotoAdjustments(value: unknown): PhotoAdjustments | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const parsed: { -readonly [Name in keyof PhotoAdjustments]: PhotoAdjustments[Name] } = { ...noAdjustments };
  let isSkinKnown = false;
  for (const name of Object.keys(noAdjustments) as (keyof PhotoAdjustments)[]) {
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
  // Saved before this could be chosen, so it stays as it was. Without colors in the shade and the light it does nothing.
  if (!hasTones(parsed)) parsed.skinKept = 0;
  else if (!isSkinKnown) parsed.skinKept = 100;
  return parsed;
}
