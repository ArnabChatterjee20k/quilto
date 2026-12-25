import { adjustmentLimits as limits, noAdjustments } from "./photo-adjustments.ts";
import type { PhotoAdjustments } from "./photo-adjustments.ts";

/**
 * Copies the known values out of something saved, such as a photo's own. A value that can't be used does nothing and costs
 * only itself, and one outside its limits goes to the nearest. Undefined when it is not an object at all. Never throws.
 */
export function parsePhotoAdjustments(value: unknown): PhotoAdjustments | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const parsed = { ...noAdjustments };
  for (const name of Object.keys(noAdjustments) as (keyof PhotoAdjustments)[]) {
    let from: unknown;
    try {
      from = (value as Record<string, unknown>)[name]; // Read once: a getter could answer differently the next time, or throw.
    } catch {
      continue;
    }
    if (typeof from !== "number" || Number.isNaN(from)) continue;
    parsed[name] = Math.max(["fade", "vignette", "grain", "strength"].includes(name) ? limits.minOfThoseWithoutLess : limits.min, Math.min(limits.max, from)) || 0; // Never -0.
  }
  return parsed;
}
