import type { Random } from "../src/index.ts";

/** Repeatable, and different for every seed. */
export function randomFrom(seed: number): Random {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}
