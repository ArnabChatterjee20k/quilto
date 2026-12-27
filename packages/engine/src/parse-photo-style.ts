import { color, fields, InvalidValue, number, oneOf } from "./checked-values.ts";
import { frameKinds, photoStyleLimits as limits } from "./photo-style.ts";
import type { PhotoFrame, PhotoShadow, PhotoStyle } from "./photo-style.ts";

export type ParsedPhotoStyle =
  | { readonly ok: true; readonly photoStyle: PhotoStyle }
  /** error is a plain sentence that never repeats the input. */
  | { readonly ok: false; readonly error: string };

/** Checks an unknown value and copies only the known fields out of it. Never throws. */
export function parsePhotoStyle(value: unknown): ParsedPhotoStyle {
  try {
    const from = fields(value, "The photo style");
    // Read once: a getter could answer differently the next time. A saved collage can hold null for none.
    const shadow = from.shadow ?? undefined;
    const frame = from.frame ?? undefined;
    return {
      ok: true,
      photoStyle: {
        ...(shadow === undefined ? {} : { shadow: photoShadow(shadow) }),
        ...(frame === undefined ? {} : { frame: photoFrame(frame) }),
      },
    };
  } catch (error) {
    return { ok: false, error: error instanceof InvalidValue ? error.message : "The photo style could not be read." };
  }
}

function photoShadow(value: unknown): PhotoShadow {
  const from = fields(value, "shadow");
  return {
    strength: number(from.strength, "shadow.strength", 0, 1),
    softness: number(from.softness, "shadow.softness", 0, limits.maxShadowSoftness),
    distance: number(from.distance, "shadow.distance", 0, limits.maxShadowDistance),
    ...(from.lying === true && { lying: true }),
  };
}

function photoFrame(value: unknown): PhotoFrame {
  const from = fields(value, "frame");
  const kind = oneOf(from.kind, "frame.kind", frameKinds);
  const width = number(from.width, "frame.width", 0, limits.maxFrameWidth);
  if (kind === "border") {
    const [most, edge] = [from.most ?? undefined, from.edge ?? undefined];
    return {
      kind, width, color: color(from.color, "frame.color"),
      ...(edge !== undefined && { edge: number(edge, "frame.edge", 0, limits.maxFrameWidth) }), ...(most !== undefined && { most: number(most, "frame.most", 0, 1) }),
    };
  }
  return kind === "double" || kind === "framed" || kind === "tape" || (kind === "magnet" && from.color !== undefined) ? { kind, width, color: color(from.color, "frame.color") } : { kind, width };
}
