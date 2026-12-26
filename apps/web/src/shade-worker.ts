import type { ShadeKind, ShadeSheet } from "./light-and-shadow.ts";
import { isLaterShade } from "./light-and-shadow.ts";
import { drawSheet, shades } from "./shade-drawing.ts";

export interface ShadeRequest {
  readonly kind: ShadeKind;
  readonly side: number;
}
export interface DrawnShade extends ShadeRequest {
  readonly sheet: ShadeSheet;
}

addEventListener("message", async ({ data: { kind, side } }: MessageEvent<ShadeRequest>) => {
  const sheet = drawSheet(isLaterShade(kind) ? (await import("./more-shades.ts")).laterShades[kind] : shades[kind], side);
  postMessage({ kind, side, sheet } satisfies DrawnShade, { transfer: sheet.levels.map(({ buffer }) => buffer) });
});
