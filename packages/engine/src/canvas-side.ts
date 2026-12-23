/** A canvas side safe to compute with: 0 unless it is positive and finite as a 32-bit float. */
export function usableCanvasSide(side: number): number {
  return side > 0 && Number.isFinite(Math.fround(side)) ? side : 0;
}
