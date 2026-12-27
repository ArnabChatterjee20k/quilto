/** A canvas side safe to compute with: 0 unless it is positive and finite as a 32-bit float. */
export function usableCanvasSide(side: number): number {
  return side > 0 && Number.isFinite(Math.fround(side)) ? side : 0;
}

/** The height for a title that fits: with what the other strip has `taken`, two fifths of what the margin leaves stay for photos. */
export function usableTitleHeight(height: number, innerHeight: number, taken = 0): number {
  return height > 0 ? Math.min(height, innerHeight * 0.6 - taken) : 0;
}

/** The margin that fits: however large it is, a tenth of the short side stays for photos. */
export function usableMargin(margin: number, canvasWidth: number, canvasHeight: number): number {
  return margin > 0 ? Math.min(margin, Math.min(canvasWidth, canvasHeight) * 0.45) : 0;
}

/** How much of each page a photo takes that goes over a cut. With one at each side, there is still room between them. */
export const overCutLimits = { min: 0.2, max: 0.4 };
