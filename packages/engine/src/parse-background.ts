import { backgroundLimits as limits, glowForms, patternShapes, surfaceNames } from "./background.ts";
import type { Background, ColorStop, MeshPoint } from "./background.ts";
import { color, fields, id, InvalidValue, list, number, oneOf } from "./checked-values.ts";

export type ParsedBackground =
  | { readonly ok: true; readonly background: Background }
  /** error is a plain sentence that never repeats the input. */
  | { readonly ok: false; readonly error: string };

/** Reads a background from the text of a preset file. Never throws. */
export function parseBackgroundText(text: string): ParsedBackground {
  if (text.length > limits.textLength) return { ok: false, error: "The background file is too large." };
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { ok: false, error: "The background file is not valid JSON." };
  }
  return parseBackground(value);
}

/** Checks an unknown value and copies only the known fields out of it. Never throws. */
export function parseBackground(value: unknown): ParsedBackground {
  try {
    return { ok: true, background: background(value) };
  } catch (error) {
    // Anything else comes from the value itself, such as a getter that throws.
    return { ok: false, error: error instanceof InvalidValue ? error.message : "The background could not be read." };
  }
}

function background(value: unknown): Background {
  const from = fields(value, "The background");
  const kind = oneOf(from.kind, "kind", [
    "solid", "linear-gradient", "radial-gradient", "mesh", "pattern", "surface", "glow", "image", "photo", "transparent",
  ]);
  if (kind === "transparent") return { kind };
  const grain = number(from.grain, "grain", 0, 1);
  switch (kind) {
    case "solid":
      return { kind, color: color(from.color, "color"), grain };
    case "linear-gradient":
      return { kind, angle: number(from.angle, "angle", -360, 360), stops: colorStops(from.stops), grain };
    case "radial-gradient":
      return {
        kind,
        x: number(from.x, "x", 0, 1),
        y: number(from.y, "y", 0, 1),
        radius: number(from.radius, "radius", limits.minRadius, limits.maxRadius),
        stops: colorStops(from.stops),
        grain,
      };
    case "mesh":
      return { kind, points: list(from.points, "points", 2, limits.meshPoints, meshPoint), grain };
    case "pattern":
      return {
        kind,
        shape: oneOf(from.shape, "shape", patternShapes),
        spacing: number(from.spacing, "spacing", limits.minSpacing, limits.maxSpacing),
        size: number(from.size, "size", 0, 1),
        angle: number(from.angle, "angle", -360, 360),
        shapeColor: color(from.shapeColor, "shapeColor"),
        color: color(from.color, "color"),
        grain,
      };
    case "surface": {
      const [red, green, blue] = color(from.color, "color");
      return {
        kind,
        surface: oneOf(from.surface, "surface", surfaceNames),
        centimeter: number(from.centimeter, "centimeter", limits.minCentimeter, limits.maxCentimeter),
        angle: number(from.angle, "angle", -360, 360),
        color: [red, green, blue, 1],
        grain,
      };
    }
    case "glow":
      return {
        kind,
        form: oneOf(from.form, "form", glowForms),
        angle: number(from.angle, "angle", -360, 360),
        color: color(from.color, "color"),
        first: color(from.first, "first"),
        second: color(from.second, "second"),
        grain,
      };
    case "image":
      return {
        kind,
        imageId: id(from.imageId, "imageId", limits.idLength),
        fit: oneOf(from.fit, "fit", ["cover", "contain", "tile"]),
        blur: number(from.blur, "blur", 0, 1),
        color: color(from.color, "color"),
        grain,
      };
    case "photo":
      return {
        kind,
        photoId: id(from.photoId, "photoId", limits.idLength),
        blur: number(from.blur, "blur", 0, 1),
        color: color(from.color, "color"),
        grain,
      };
  }
}

function colorStops(value: unknown): ColorStop[] {
  let previous = 0;
  return list(value, "stops", 2, limits.colorStops, (item, name) => {
    const from = fields(item, name);
    const position = number(from.position, `${name}.position`, 0, 1);
    if (position < previous) throw new InvalidValue(`${name}.position must not be before the previous stop.`);
    previous = position;
    return { position, color: color(from.color, `${name}.color`) };
  });
}

function meshPoint(value: unknown, name: string): MeshPoint {
  const from = fields(value, name);
  const min = -limits.meshOverhang;
  const max = 1 + limits.meshOverhang;
  return {
    x: number(from.x, `${name}.x`, min, max),
    y: number(from.y, `${name}.y`, min, max),
    color: color(from.color, `${name}.color`),
  };
}
