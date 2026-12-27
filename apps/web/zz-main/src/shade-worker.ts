import type { ShadeKind, ShadeSheet } from "./light-and-shadow.ts";
import { isLaterShade } from "./light-and-shadow.ts";
import { laterShades } from "./more-shades.ts";
import { drawSheet, shades } from "./shade-drawing.ts";

export interface ShadeRequest {
  readonly kind: ShadeKind;
  readonly side: number;
}
export interface DrawnShade extends ShadeRequest {
  readonly sheet: ShadeSheet;
}

addEventListener("message", ({ data: { kind, side } }: MessageEvent<ShadeRequest>) => {
  const sheet = drawSheet(isLaterShade(kind) ? laterShades[kind] : shades[kind], side);
  postMessage({ kind, side, sheet } satisfies DrawnShade, { transfer: sheet.levels.map(({ buffer }) => buffer) });
});
