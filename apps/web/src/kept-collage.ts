import { parseBackground, photoZoomLimits } from "@quilto/engine";
import type { Arrangement, Background, Layout, PhotoCrop, Thumbnail, Tile } from "@quilto/engine";
import type { SwatchPicture } from "./background-worker.ts";
import { canvasSizes, roundestCorners, startingChoices, widestGap } from "./collage-choices.ts";
import type { CollageChoices } from "./collage-choices.ts";

/** Goes up when an older Quilto would misread what is stored. A new field doesn't need that: older versions ignore it. */
export const KEPT_FORMAT = 1;

/** The collage as it is stored. */
export interface KeptCollage {
  readonly format: typeof KEPT_FORMAT;
  readonly changedAt: number;
  readonly choices: CollageChoices;
  /** File names in the order of `choices.photoIds`, to name the photos that were not kept in time. */
  readonly photoNames: readonly string[];
}

/** What is stored of a photo or background image, besides its original. */
export interface KeptPicture extends SwatchPicture {
  readonly name: string;
  /** The thumbnail as a JPEG or PNG file. A background image has none. */
  readonly small?: Uint8Array<ArrayBuffer>;
}

export type ReadCollage =
  | { readonly kind: "newer" }
  | {
    readonly kind: "collage";
    readonly choices: CollageChoices;
    readonly changedAt: number;
    readonly nameOf: ReadonlyMap<string, string>;
    /** Something could not be read and has its usual value. */
    readonly isRepaired: boolean;
  };

const MOST_PHOTOS = 100_000;
const LONGEST_ID = 256;
const LONGEST_NAME = 1000;
const LARGEST_NUMBER = 1e7;

class Unreadable extends Error {}

type Reader<Value> = (value: unknown) => Value;

/** One for every choice. A choice that is missing or broken gets its usual value, and the others stay. */
const readers: { readonly [Name in keyof CollageChoices]-?: Reader<CollageChoices[Name]> } = {
  photoIds: ids,
  lockedPhotoIds: ids,
  crops,
  placesTaken,
  layout,
  isFreeform: yesOrNo,
  arrangement: (value) => (value === null ? null : arrangement(value)),
  keepLayout: yesOrNo,
  size: (value) => {
    if (typeof value !== "string" || !Object.hasOwn(canvasSizes, value)) throw new Unreadable();
    return value;
  },
  gap: (value) => (value === "auto" ? value : number(value, 0, widestGap)),
  margin: (value) => number(value, 0, 500),
  corners: (value) => number(value, 0, roundestCorners),
  background: (value): Background => {
    const parsed = parseBackground(value);
    if (!parsed.ok) throw new Unreadable();
    return parsed.background;
  },
};

/**
 * Checks a stored collage as strictly as if a stranger wrote it. Never throws. `pictureIds` are the pictures that are
 * stored: only those stay, and if the list of photos is broken, it is all of them.
 */
export function readCollage(value: unknown, pictureIds: ReadonlySet<string>): ReadCollage {
  const from = fieldsOf(value);
  const { format, choices: stored } = from ?? {};
  if (typeof format === "number" && format > KEPT_FORMAT) return { kind: "newer" };
  const fields = fieldsOf(stored);
  let isRepaired = !fields;
  const read = { ...startingChoices } as Record<string, unknown>;
  for (const [name, reader] of Object.entries(readers) as [keyof CollageChoices, Reader<unknown>][]) {
    if (fields && !Object.hasOwn(fields, name)) continue; // Stored before there was such a choice.
    try {
      read[name] = reader(fields?.[name]);
    } catch {
      isRepaired = true;
      if (name === "photoIds") read[name] = [...pictureIds].filter((id) => id.startsWith("photo-"));
    }
  }
  const choices = read as unknown as CollageChoices;

  const nameOf = new Map<string, string>();
  const names = from?.photoNames;
  if (Array.isArray(names) && names.length === choices.photoIds.length)
    choices.photoIds.forEach((id, i) => typeof names[i] === "string" && nameOf.set(id, names[i].slice(0, LONGEST_NAME)));

  const inCollage = new Set(choices.photoIds);
  const { background } = choices;
  const pictureBehind = pictureIdOf(background);
  const isBehindGone = pictureBehind !== undefined && !pictureIds.has(pictureBehind);
  return {
    kind: "collage",
    choices: {
      ...choices,
      lockedPhotoIds: choices.lockedPhotoIds.filter((id) => inCollage.has(id)),
      crops: Object.fromEntries(Object.entries(choices.crops).filter(([id]) => inCollage.has(id))),
      placesTaken: Object.fromEntries(Object.entries(choices.placesTaken).filter(([id, place]) => inCollage.has(id) && inCollage.has(place))),
      background: isBehindGone && "color" in background ? { kind: "solid", color: background.color, grain: background.grain } : background,
    },
    changedAt: typeof from?.changedAt === "number" ? from.changedAt : 0,
    nameOf,
    isRepaired: isRepaired || isBehindGone,
  };
}

/** Undefined when a part of it is broken. */
export function readPicture(value: unknown): KeptPicture | undefined {
  try {
    const { name, width, height, sample, small } = fieldsOf(value) ?? {};
    if (typeof name !== "string" || (small !== undefined && !(small instanceof Uint8Array && small.buffer instanceof ArrayBuffer))) return undefined;
    return {
      name: name.slice(0, LONGEST_NAME), width: wholeNumber(width, 1, LARGEST_NUMBER), height: wholeNumber(height, 1, LARGEST_NUMBER),
      sample: thumbnail(sample), ...(small && { small: small as Uint8Array<ArrayBuffer> }),
    };
  } catch {
    return undefined;
  }
}

/** The photo or image behind the collage. */
export function pictureIdOf(background: Background): string | undefined {
  return background.kind === "photo" ? background.photoId : background.kind === "image" ? background.imageId : undefined;
}

/** Every picture that the collage needs. One without photos isn't kept, so nothing stays for it. */
export function pictureIdsOf({ photoIds, background }: CollageChoices): Set<string> {
  if (photoIds.length === 0) return new Set();
  const behind = pictureIdOf(background);
  return new Set(behind === undefined ? photoIds : [...photoIds, behind]);
}

function fieldsOf(value: unknown): Readonly<Record<string, unknown>> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
}

function number(value: unknown, min: number, max: number): number {
  if (typeof value !== "number" || !(value >= min && value <= max)) throw new Unreadable();
  return value;
}

function wholeNumber(value: unknown, min: number, max: number): number {
  if (!Number.isInteger(value)) throw new Unreadable();
  return number(value, min, max);
}

function yesOrNo(value: unknown): boolean {
  if (typeof value !== "boolean") throw new Unreadable();
  return value;
}

function id(value: unknown): string {
  if (typeof value !== "string" || value === "" || value.length > LONGEST_ID) throw new Unreadable();
  return value;
}

function ids(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > MOST_PHOTOS) throw new Unreadable();
  const read = Array.from(value, id);
  if (new Set(read).size < read.length) throw new Unreadable();
  return read;
}

function crops(value: unknown): Record<string, PhotoCrop> {
  const entries = Object.entries(fieldsOf(value) ?? {});
  if (!fieldsOf(value) || entries.length > MOST_PHOTOS) throw new Unreadable();
  return Object.fromEntries(entries.map(([photoId, crop]) => [id(photoId), photoCrop(crop)]));
}

function placesTaken(value: unknown): Record<string, string> {
  const entries = Object.entries(fieldsOf(value) ?? {});
  if (!fieldsOf(value) || entries.length > MOST_PHOTOS) throw new Unreadable();
  const read = entries.map(([photoId, place]) => [id(photoId), id(place)] as const);
  if (new Set(read.map(([, place]) => place)).size < read.length) throw new Unreadable();
  return Object.fromEntries(read);
}

function photoCrop(value: unknown): PhotoCrop {
  const { zoom, x, y } = fieldsOf(value) ?? {};
  return {
    zoom: number(zoom, photoZoomLimits.min, photoZoomLimits.max),
    ...(x !== undefined && { x: number(x, 0, 1) }), ...(y !== undefined && { y: number(y, 0, 1) }),
  };
}

function layout(value: unknown): Layout {
  const { kind, columns, rows, seed, at } = fieldsOf(value) ?? {};
  const count = (from: unknown) => (from === "auto" ? from : wholeNumber(from, 1, MOST_PHOTOS));
  switch (kind) {
    case "grid":
    case "masonry": return { kind, columns: count(columns) };
    case "justified": return { kind, rows: count(rows) };
    case "mosaic": return { kind, seed: wholeNumber(seed, -Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER) };
    case "feature":
      if (at !== "corner" && at !== "center") throw new Unreadable();
      return { kind, at };
    case "scatter": return { kind };
    default: throw new Unreadable();
  }
}

function arrangement(value: unknown): Arrangement {
  const { width, height, tiles } = fieldsOf(value) ?? {};
  if (!Array.isArray(tiles) || tiles.length > MOST_PHOTOS) throw new Unreadable();
  const read = Array.from(tiles, tile);
  if (new Set(read.map(({ photoId }) => photoId)).size < read.length) throw new Unreadable();
  return { width: number(width, 1, LARGEST_NUMBER), height: number(height, 1, LARGEST_NUMBER), tiles: read };
}

function tile(value: unknown): Tile {
  const from = fieldsOf(value) ?? {};
  const place = (part: unknown) => number(part, -LARGEST_NUMBER, LARGEST_NUMBER);
  const side = (part: unknown) => number(part, Number.MIN_VALUE, LARGEST_NUMBER);
  return {
    photoId: id(from.photoId), x: place(from.x), y: place(from.y), width: side(from.width), height: side(from.height),
    angle: number(from.angle, -180, 180), locked: yesOrNo(from.locked),
  };
}

function thumbnail(value: unknown): Thumbnail {
  const { width: across, height: down, pixels } = fieldsOf(value) ?? {};
  const width = wholeNumber(across, 1, 4096), height = wholeNumber(down, 1, 4096);
  if (!(pixels instanceof Uint8ClampedArray) || pixels.length !== width * height * 4) throw new Unreadable();
  return { width, height, pixels };
}
