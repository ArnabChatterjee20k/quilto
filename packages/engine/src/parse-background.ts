import { backgroundLimits as limits } from "./background.ts";
import type { Background, Color, ColorStop, MeshPoint } from "./background.ts";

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
    return { ok: false, error: error instanceof InvalidBackground ? error.message : "The background could not be read." };
  }
}

class InvalidBackground extends Error {}

type Fields = Readonly<Record<string, unknown>>;

function background(value: unknown): Background {
  const from = fields(value, "The background");
  const kind = oneOf(from.kind, "kind", [
    "solid", "linear-gradient", "radial-gradient", "mesh", "pattern", "image", "photo", "transparent",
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
        shape: oneOf(from.shape, "shape", ["dots", "lines", "checks"]),
        spacing: number(from.spacing, "spacing", limits.minSpacing, limits.maxSpacing),
        size: number(from.size, "size", 0, 1),
        angle: number(from.angle, "angle", -360, 360),
        shapeColor: color(from.shapeColor, "shapeColor"),
        color: color(from.color, "color"),
        grain,
      };
    case "image":
      return {
        kind,
        imageId: id(from.imageId, "imageId"),
        fit: oneOf(from.fit, "fit", ["cover", "contain", "tile"]),
        blur: number(from.blur, "blur", 0, 1),
        color: color(from.color, "color"),
        grain,
      };
    case "photo":
      return {
        kind,
        photoId: id(from.photoId, "photoId"),
        blur: number(from.blur, "blur", 0, 1),
        color: color(from.color, "color"),
        grain,
      };
  }
}

function fields(value: unknown, name: string): Fields {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new InvalidBackground(`${name} must be an object.`);
  }
  return value as Fields;
}

function number(value: unknown, name: string, min: number, max: number): number {
  if (typeof value !== "number" || !(value >= min && value <= max)) {
    throw new InvalidBackground(`${name} must be a number from ${min} to ${max}.`);
  }
  return value;
}

function oneOf<const T extends string>(value: unknown, name: string, choices: readonly T[]): T {
  const choice = choices.find((candidate) => candidate === value);
  if (choice === undefined) throw new InvalidBackground(`${name} must be one of: ${choices.join(", ")}.`);
  return choice;
}

function id(value: unknown, name: string): string {
  if (typeof value !== "string" || value.length === 0 || value.length > limits.idLength) {
    throw new InvalidBackground(`${name} must be text of 1 to ${limits.idLength} characters.`);
  }
  return value;
}

/** Checks the length before reading any item. */
function list<T>(value: unknown, name: string, min: number, max: number, item: (value: unknown, name: string) => T): T[] {
  const length = Array.isArray(value) ? value.length : -1;
  if (length < min || length > max) throw new InvalidBackground(`${name} must be a list of ${min} to ${max} items.`);
  return Array.from({ length }, (_, i) => item((value as unknown[])[i], `${name}[${i}]`));
}

function color(value: unknown, name: string): Color {
  if (!Array.isArray(value) || value.length !== 4) {
    throw new InvalidBackground(`${name} must be a list of 4 numbers: red, green, blue and alpha.`);
  }
  const part = (i: number) => number(value[i], `${name}[${i}]`, 0, 1);
  return [part(0), part(1), part(2), part(3)];
}

function colorStops(value: unknown): ColorStop[] {
  let previous = 0;
  return list(value, "stops", 2, limits.colorStops, (item, name) => {
    const from = fields(item, name);
    const position = number(from.position, `${name}.position`, 0, 1);
    if (position < previous) throw new InvalidBackground(`${name}.position must not be before the previous stop.`);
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
