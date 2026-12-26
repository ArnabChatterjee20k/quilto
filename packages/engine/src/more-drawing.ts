import type { Color } from "./background.ts";

/** A drawing from "Get more", which stays with its sticker as an SVG. It has its own colors, all but the main one. */
export interface MoreDrawing {
  readonly name: string;
  /** What it fills, in the units of its paths. */
  readonly box: readonly [x: number, y: number, width: number, height: number];
  /** The main color, as "#rrggbb". */
  readonly color: string;
  /** From 0 to 1: how much of the paper a crayon leaves white. */
  readonly grain: number;
  /** The first one is at the bottom. */
  readonly parts: readonly MorePart[];
}

export interface MorePart {
  readonly path: string;
  /** The width of a line along the path. Without it, the path's inside is filled. */
  readonly line?: number;
  readonly opacity: number;
  /** It is only seen inside of this path. */
  readonly within?: string;
  readonly color: Color;
  /** How much of the main color it is made of, and how much white is added. Undefined for a color that stays. */
  readonly ofMain?: readonly [share: number, white: number];
}

/** The longest one of OpenAssets has 30,000. */
const MOST_LETTERS = 60_000;
const MOST_PARTS = 400;
const NUMBER = String.raw`-?(?:\d{1,4}(?:\.\d{1,3})?|\.\d{1,3})`;
const FIRST = new RegExp(`^<svg xmlns="http://www\\.w3\\.org/2000/svg" viewBox="(${NUMBER}) (${NUMBER}) (${NUMBER}) (${NUMBER})" stroke-linecap="round" stroke-linejoin="round" data-grain="(${NUMBER})"><title>([^<>&]{1,60})</title>$`);
const PART = new RegExp(`^<path(?: id="p\\d+")?( clip-path="url\\(#c\\d+\\)")? (?:fill="(#[\\da-fA-F]{6})"|fill="none" stroke="(#[\\da-fA-F]{6})" stroke-width="(${NUMBER})")(?: stroke-opacity="(${NUMBER})")?(?: data-from="(fill|accent|ink) (${NUMBER}) (${NUMBER})")? d="(M[-MlcLCzZ\\d. ]+)"/>(?:<clipPath id="c\\d+"><use href="#p\\d+"/></clipPath>)?$`);

const colorIn = (hex: string): Color => [parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255, 1];

/**
 * Reads a drawing as the website of OpenAssets has it, line by line, and nothing else: it can also come from a file that somebody sent.
 * So there are only paths and colors, and never an address or a script. Undefined for anything else.
 */
export function readMoreDrawing(svg: unknown): MoreDrawing | undefined {
  if (typeof svg !== "string" || svg.length > MOST_LETTERS) return undefined;
  const lines = svg.trimEnd().split("\n");
  const first = FIRST.exec(lines[0]!);
  if (!first || lines.at(-1) !== "</svg>" || lines.length < 3 || lines.length - 2 > MOST_PARTS) return undefined;
  const [x, y, width, height, grain] = first.slice(1, 6).map(Number) as [number, number, number, number, number];
  if (!(width >= 1 && height >= 1 && grain >= 0 && grain <= 1)) return undefined;
  const read: (Omit<MorePart, "color" | "ofMain"> & { readonly hex: string; readonly role?: string; readonly of: readonly [number, number] })[] = [];
  for (const line of lines.slice(1, -1)) {
    const part = PART.exec(line);
    if (!part) return undefined;
    const [, clip, fill, stroke, wide, opacity = "1", role, share, white, path] = part;
    const within: string | undefined = clip && read.at(-1)?.path;
    if ((clip && !within) || Number(wide ?? 0) < 0 || !(Number(opacity) >= 0 && Number(opacity) <= 1)) return undefined;
    read.push({ path: path!, hex: (fill ?? stroke)!, opacity: Number(opacity), ...(wide !== undefined && { line: Number(wide) }), ...(within && { within }), ...(role && { role }), of: [Number(share), Number(white)] as const });
  }
  const main = ["fill", "ink", "accent"].find((one) => read.some(({ role }) => role === one));
  const color = read.find(({ role, of: [share, white] }) => role === main && share === 1 && white === 0)?.hex ?? read[0]!.hex;
  return {
    name: first[6]!, box: [x, y, width, height], color, grain,
    parts: read.map(({ path, hex, line, opacity, within, role, of }) => ({ path, opacity, color: colorIn(hex), ...(line !== undefined && { line }), ...(within && { within }), ...(role !== undefined && role === main && { ofMain: of }) })),
  };
}

const drawings = new Map<string, MoreDrawing>();
/** As many as a full collage and a page of found ones have. */
const MOST_READ = 200;

/** The same as `readMoreDrawing`, for one that is drawn again and again. */
export function moreDrawingOf(svg: string): MoreDrawing | undefined {
  const known = drawings.get(svg), drawing = known ?? readMoreDrawing(svg);
  if (known || !drawing) return drawing;
  if (drawings.size >= MOST_READ) drawings.delete(drawings.keys().next().value!);
  drawings.set(svg, drawing);
  return drawing;
}
