import type { WordDrawing } from "./collage.ts";

/** How far each point of a drawn word is outside its outline, negative inside, in lines. Each is for the middle of its cell. */
export interface DistanceMap {
  readonly columns: number;
  readonly lines: number;
  readonly distances: Float32Array;
}

/** Of a drawing. More would make a kept collage large without a sharper outline. */
export const MOST_CELLS = 100_000;
export const MOST_LINES = 256;
/** Less of it than this in the letters, and there is hardly a place for a photo. */
const LEAST_INSIDE = 0.03;
/** Further away, a distance only says that it is at least this. In lines. */
const FARTHEST = 40;
/** A cell is written as two characters, from # to [. None of them needs a mark before it in JSON. */
const FIRST_CODE = 35, CODES = 57;
const MIDDLE = (CODES * CODES - 1) / 2;

export function drawingFrom({ columns, distances }: DistanceMap): WordDrawing {
  let cells = "";
  for (const distance of distances) {
    const step = Math.round((Math.max(-1, Math.min(1, distance / FARTHEST)) + 1) * MIDDLE);
    cells += String.fromCharCode(FIRST_CODE + Math.floor(step / CODES), FIRST_CODE + (step % CODES));
  }
  return { columns, cells };
}

const distanceAt = (cells: string, at: number) => (((cells.charCodeAt(at * 2) - FIRST_CODE) * CODES + cells.charCodeAt(at * 2 + 1) - FIRST_CODE) / MIDDLE - 1) * FARTHEST;

/** The drawings in use are few, and asked for with every frame. */
let read: { readonly drawing: WordDrawing; readonly map: DistanceMap }[] = [];

/** The same map for the same drawing. */
export function mapOf(drawing: WordDrawing): DistanceMap {
  const known = read.find(({ drawing: { columns, cells } }) => columns === drawing.columns && cells === drawing.cells);
  if (known) return known.map;
  const { columns, cells } = drawing, count = cells.length / 2;
  const map = { columns, lines: count / columns, distances: Float32Array.from({ length: count }, (_, i) => distanceAt(cells, i)) };
  read = [{ drawing, map }, ...read].slice(0, 4);
  return map;
}

/** From a kept collage, which can say anything. */
export function parseWordDrawing(value: unknown, isOneRow = true): WordDrawing | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const { columns, cells } = value as Partial<Record<keyof WordDrawing, unknown>>;
  const { rows, inRows } = value as { readonly rows?: unknown; readonly inRows?: unknown };
  if (typeof columns !== "number" || !Number.isInteger(columns) || columns < 2 || typeof cells !== "string" || cells.length > MOST_CELLS * 2) return undefined;
  const lines = cells.length / 2 / columns;
  if (!Number.isInteger(lines) || lines < 2 || lines > MOST_LINES || !/^[#-[]*$/.test(cells)) return undefined;
  let inside = 0;
  for (let i = 0; i < cells.length / 2; i++) if (distanceAt(cells, i) < 0) inside++;
  if (inside * 2 < cells.length * LEAST_INSIDE) return undefined;
  if (typeof rows === "number") return (rows === 2 || rows === 3) && lines % rows === 0 && lines / rows >= 2 ? { columns, cells, rows } : undefined;
  const parsed = isOneRow && inRows !== undefined ? parseWordDrawing(inRows, false) : undefined;
  return { columns, cells, ...(parsed?.rows && { inRows: parsed }) };
}

/** Scripts that a font draws, because their letters change with the ones beside them. Another script needs its font in the app and a line here. */
export const scripts = {
  devanagari: { name: "Hindi", letters: "\\u0904-\\u0939\\u093d\\u0950\\u0958-\\u0961\\u0966-\\u096f\\u0972-\\u097f", marks: "\\u0900-\\u0903\\u093a-\\u093c\\u093e-\\u094f\\u0951-\\u0957\\u0962\\u0963", joining: "\\u094d" },
  bengali: { name: "Bengali", letters: "\\u0985-\\u098c\\u098f\\u0990\\u0993-\\u09a8\\u09aa-\\u09b0\\u09b2\\u09b6-\\u09b9\\u09bd\\u09ce\\u09dc\\u09dd\\u09df-\\u09e1\\u09e6-\\u09f1", marks: "\\u0981-\\u0983\\u09bc\\u09be-\\u09c4\\u09c7\\u09c8\\u09cb-\\u09cd\\u09d7\\u09e2\\u09e3", joining: "\\u09cd" },
} as const;
export type Script = keyof typeof scripts;

/** What a person sees as one letter: with its marks, and with the letters that are joined to it. More than eight of them are no writing. */
const letterOf = ({ letters, marks, joining }: (typeof scripts)[Script]) => `[${letters}](?:${joining}[\\u200c\\u200d]?[${letters}]|[${marks}]|[\\u200c\\u200d]){0,8}`;
const byScript = Object.entries(scripts).map(([script, all]) => ({ script: script as Script, letter: new RegExp(`^${letterOf(all)}$`) }));
const EACH_LETTER = new RegExp(`${Object.values(scripts).map(letterOf).join("|")}|.`, "gsu");

/** One for each letter that a person sees. The browser's own way differs from one to the next. */
export const splitLetters = (written: string): readonly string[] => written.normalize("NFC").match(EACH_LETTER) ?? [];
/** The script of one of `splitLetters`, if a font draws it. */
export const scriptOf = (letter: string): Script | undefined => byScript.find((script) => script.letter.test(letter))?.script;
/** Whether a font draws any of it, so that a shape needs a `WordDrawing`. */
export const needsDrawing = (words: string): boolean => splitLetters(words).some((letter) => scriptOf(letter));
