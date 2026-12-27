import { drawingFrom, figuresIn, MOST_CELLS, MOST_LINES, outsideFigures, rowsOf, scriptOf, splitLetters } from "@quilto/engine";
import type { DistanceMap, Script, WordDrawing } from "@quilto/engine";

/** The family of each script's font, once it is there. */
export type ScriptFonts = Readonly<Partial<Record<Script, string>>>;

/** Pixels for each cell. Distances from a large picture are exact to a small part of a cell. */
const FINER = 4;
/** Pixels of the height of capitals beside letters with a line on top, which are as high as those. */
const HEIGHT = 512;
/** Between letters that are drawn in different ways, for `HEIGHT`. */
const GAP = 50;
/** Around the word, in cells, so that its outline is never at the edge. */
const ROOM = 2;
const FAR = 1e20;

/** Neighbouring letters that are drawn in the same way. */
interface Run {
  readonly script: Script | undefined;
  words: string;
}

/** The word as a map of distances to its outline, and once more in rows where it can have some. In a worker, because this takes as long as several frames. */
export function drawWord(words: string, fonts: ScriptFonts): WordDrawing | undefined {
  const letters = splitLetters(words), rows = rowsOf(letters);
  const word = drawRows([letters], fonts), inRows = rows && drawRows(rows, fonts);
  return word && { ...word, ...(inRows && { inRows: { ...inRows, rows: rows.length } }) };
}

/** Each row is as high as the others, and in the middle. */
function drawRows(rows: readonly (readonly string[])[], fonts: ScriptFonts): WordDrawing | undefined {
  const measuring = new OffscreenCanvas(1, 1).getContext("2d")!;
  const measuredRows = rows.map((letters) => measureRow(letters, fonts, measuring));
  const width = Math.max(...measuredRows.map((row) => row.width)), over = Math.max(...measuredRows.map((row) => row.over)), under = Math.max(...measuredRows.map((row) => row.under));
  const between = rows.length > 1 ? GAP : 0, each = over + under + between, height = each * rows.length;
  if (!(width > 0 && over + under > 0)) return undefined;
  const ratio = width / height;
  const most = Math.max(8, Math.floor(Math.min(MOST_LINES, Math.sqrt(MOST_CELLS / ratio))) - 1), lines = most - (most % rows.length);
  const columns = Math.max(8, Math.floor(Math.min(MOST_CELLS / lines, (lines - ROOM * 2) * ratio + ROOM * 2)));
  const scale = Math.min(((lines - ROOM * 2) * FINER) / height, ((columns - ROOM * 2) * FINER) / width);
  const canvas = new OffscreenCanvas(columns * FINER, lines * FINER), context = canvas.getContext("2d", { willReadFrequently: true })!;
  for (const [i, row] of measuredRows.entries()) {
    const left = (canvas.width - row.width * scale) / 2, top = ((i + 0.5) * canvas.height) / rows.length - ((over + under) * scale) / 2;
    drawRow(context, row.parts, left, top, over, scale);
  }
  return drawingFrom(distancesIn(context.getImageData(0, 0, canvas.width, canvas.height), columns, lines));
}

type Part = ReturnType<typeof measureRow>["parts"][number];

function measureRow(letters: readonly string[], fonts: ScriptFonts, measuring: OffscreenCanvasRenderingContext2D) {
  const runs: Run[] = [];
  for (const letter of letters) {
    const script = scriptOf(letter), last = runs.at(-1);
    if (last && last.script === script) last.words += letter;
    else runs.push({ script, words: letter });
  }
  let width = 0, over = 0, under = 0;
  const parts = runs.map(({ script, words }) => {
    if (script) {
      const line = measured(measuring, script === "bengali" ? "ক" : "क", fonts[script]!, HEIGHT).actualBoundingBoxAscent;
      const size = (HEIGHT * HEIGHT) / line; // The line on top is as high as capitals.
      const { actualBoundingBoxLeft: left, actualBoundingBoxRight: right, actualBoundingBoxAscent: above, actualBoundingBoxDescent: below } = measured(measuring, words, fonts[script]!, size);
      const part = { from: width + left, words, font: fontOf(fonts[script]!, size) };
      width += left + right + GAP;
      over = Math.max(over, above);
      under = Math.max(under, below);
      return part;
    }
    // The engine draws them as wide as they like to be, from the left.
    const figures = figuresIn({ form: "letters", words }, { x: 0, y: 0, width: HEIGHT * 8, height: HEIGHT });
    const [start, end] = [Math.min(...figures.map(({ box }) => box.x)), Math.max(...figures.map(({ box }) => box.x + box.width))];
    const part = { from: width - start, start, end, figures };
    width += end - start + GAP;
    over = Math.max(over, HEIGHT);
    return part;
  });
  return { parts, width: width - GAP, over, under };
}

function drawRow(context: OffscreenCanvasRenderingContext2D, parts: readonly Part[], left: number, top: number, over: number, scale: number): void {
  for (const part of parts) {
    if (!("figures" in part)) {
      context.setTransform(scale, 0, 0, scale, left + part.from * scale, top + over * scale);
      context.font = part.font;
      context.fillText(part.words, 0, 0);
      continue;
    }
    const from = Math.floor(left + (part.from + part.start) * scale) - 1, across = Math.ceil((part.end - part.start) * scale) + 2, down = Math.ceil(HEIGHT * scale) + 2, y = Math.floor(top + (over - HEIGHT) * scale) - 1;
    const picture = new ImageData(across, down);
    for (let row = 0, at = 3; row < down; row++) for (let column = 0; column < across; column++, at += 4) {
      const outside = outsideFigures(part.figures, (from + column + 0.5 - left) / scale - part.from, (y + row + 0.5 - top) / scale - over + HEIGHT) * scale;
      picture.data[at] = 255 * Math.min(1, Math.max(0, 0.5 - outside));
    }
    context.putImageData(picture, from, y);
  }
}

const fontOf = (family: string, size: number) => `800 ${size}px ${family}`;

function measured(context: OffscreenCanvasRenderingContext2D, words: string, family: string, size: number): TextMetrics {
  context.font = fontOf(family, size);
  return context.measureText(words);
}

/** From how much of each pixel is covered. */
function distancesIn({ data, width, height }: ImageData, columns: number, lines: number): DistanceMap {
  const [outside, inside] = [new Float64Array(width * height), new Float64Array(width * height)];
  for (let i = 0; i < outside.length; i++) {
    const covered = data[i * 4 + 3]! / 255;
    outside[i] = covered === 1 ? 0 : covered === 0 ? FAR : Math.max(0, 0.5 - covered) ** 2;
    inside[i] = covered === 1 ? FAR : covered === 0 ? 0 : Math.max(0, covered - 0.5) ** 2;
  }
  spread(outside, width, height);
  spread(inside, width, height);
  const distances = new Float32Array(columns * lines);
  const at = (x: number, y: number) => Math.sqrt(outside[y * width + x]!) - Math.sqrt(inside[y * width + x]!);
  // The middle of a cell is where four pixels meet.
  for (let line = 0; line < lines; line++) for (let column = 0; column < columns; column++) {
    const [x, y] = [column * FINER + FINER / 2, line * FINER + FINER / 2];
    distances[line * columns + column] = (at(x - 1, y - 1) + at(x, y - 1) + at(x - 1, y) + at(x, y)) / 4 / FINER;
  }
  return { columns, lines, distances };
}

/** Squared distances to the nearest pixel with 0, first along columns and then along rows. The lowest of the parabolas over all pixels is the distance at each place. */
function spread(squares: Float64Array, width: number, height: number): void {
  const longest = Math.max(width, height), line = new Float64Array(longest), lowest = new Uint16Array(longest), starts = new Float64Array(longest + 1);
  const along = (first: number, step: number, count: number) => {
    lowest[0] = 0;
    starts[0] = -FAR;
    starts[1] = FAR;
    for (let i = 0; i < count; i++) line[i] = squares[first + i * step]!;
    for (let i = 1, last = 0; i < count; i++) {
      let start: number;
      do {
        const other = lowest[last]!;
        start = (line[i]! - line[other]! + i * i - other * other) / (i - other) / 2;
      } while (start <= starts[last]! && --last > -1);
      last++;
      lowest[last] = i;
      starts[last] = start;
      starts[last + 1] = FAR;
    }
    for (let i = 0, last = 0; i < count; i++) {
      while (starts[last + 1]! < i) last++;
      squares[first + i * step] = line[lowest[last]!]! + (i - lowest[last]!) ** 2;
    }
  };
  for (let x = 0; x < width; x++) along(x, width, height);
  for (let y = 0; y < height; y++) along(y * width, 1, width);
}
