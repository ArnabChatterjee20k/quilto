/** Height of a regular hexagon that stands on a corner, for a width of 1. */
export const HEXAGON_HEIGHT = 2 / Math.sqrt(3);
/** Distance between the rows of a honeycomb, for photos that are 1 apart in a row. The same for circles. */
const ROW_DISTANCE = Math.sqrt(3) / 2;
/** Rows and columns may be this much further apart than in an even honeycomb, to come closer to the edges. */
const MOST_STRETCH = 1.08;

/** Rows of a honeycomb: how many photos each has, and how far its middle is moved, in photos. */
interface Rows {
  readonly counts: readonly number[];
  readonly shifts: readonly number[];
  /** Of the whole honeycomb, in photos. */
  readonly width: number;
  readonly middle: number;
}

interface Size {
  /** Between the middles of two photos in a row, and of two rows. */
  readonly across: number;
  readonly down: number;
  /** Of one photo. */
  readonly width: number;
  readonly height: number;
}

/**
 * Whole hexagons or circles of one size, each in the hollow between two of the row above. Nothing is cut off at the
 * edge: the honeycomb is as large as fits, in the middle. Rows differ by one photo at most, and are read left to right.
 */
export function honeycomb(
  count: number, kind: "honeycomb" | "circles", x: number, y: number, width: number, height: number, gap: number,
): Float32Array {
  const placements = new Float32Array(count * 4);
  if (!(width > 0 && height > 0)) return placements;
  // As many rows as would fill the space, if photos could be cut in parts. On a narrow strip each has its own.
  const likely = Math.min(count, Math.sqrt((count / width) * height / ROW_DISTANCE));
  const candidates = new Set<number>();
  for (let step = -3; step <= 3; step++) {
    candidates.add(Math.round(likely) + step);
    // With few photos in each row, what matters is that the rows are full: of the same number, or of two in turns.
    const full = count / (Math.round((count / likely) * 2) / 2 + step / 2);
    candidates.add(Math.floor(full)).add(Math.ceil(full));
  }
  let rows = rowsOf(count, 1);
  let size = sizeIn(rows, kind, width, height, gap);
  for (const rowCount of candidates) {
    if (!(rowCount > 1 && rowCount <= count)) continue;
    const otherRows = rowsOf(count, rowCount);
    const other = sizeIn(otherRows, kind, width, height, gap);
    if (other.width * other.height > size.width * size.height) [rows, size] = [otherRows, other];
  }
  rows = balanced(rows, count);
  let index = 0;
  rows.counts.forEach((inRow, row) => {
    const middleX = x + width / 2 + (rows.shifts[row]! - rows.middle) * size.across;
    const middleY = y + height / 2 + (row - (rows.counts.length - 1) / 2) * size.down;
    for (let column = 0; column < inRow; column++, index++) {
      placements[index * 4] = middleX + (column - (inRow - 1) / 2) * size.across - size.width / 2;
      placements[index * 4 + 1] = middleY - size.height / 2;
      placements[index * 4 + 2] = size.width;
      placements[index * 4 + 3] = size.height;
    }
  });
  return placements;
}

/** Of the width. A honeycomb whose photos are further off its middle leans to one side. */
const MOST_LEAN = 0.01;
/** Trying takes long with more rows, and nobody sees half a photo there. */
const MOST_ROWS_TO_MOVE = 30;

/** The rows that are longer by one are spread evenly, so long and short ones take turns. */
function rowsOf(count: number, rowCount: number): Rows {
  const short = Math.floor(count / rowCount);
  const longRows = count - short * rowCount;
  const counts = new Array<number>(rowCount).fill(short);
  for (let i = 0; i < longRows; i++) counts[Math.round(((i + 0.5) * rowCount) / longRows - 0.5)]!++;
  return rowsWith(counts);
}

/** When a honeycomb leans to one side, some of its rows change places. */
function balanced(rows: Rows, count: number): Rows {
  const rowCount = rows.counts.length;
  let lean = leanOf(rows, count);
  for (let isBetter = rowCount <= MOST_ROWS_TO_MOVE; isBetter && lean > rows.width * MOST_LEAN;) {
    isBetter = false;
    // The nearer two rows are, the less it shows.
    for (let apart = 1; apart < rowCount && !isBetter; apart++) for (let row = apart; row < rowCount; row++) {
      if (rows.counts[row] === rows.counts[row - apart]) continue;
      const moved = rows.counts.slice();
      [moved[row - apart], moved[row]] = [moved[row]!, moved[row - apart]!];
      const other = rowsWith(moved), otherLean = leanOf(other, count);
      if (other.width <= rows.width && otherLean < lean - 1e-9) [rows, lean, isBetter] = [other, otherLean, true];
    }
  }
  return rows;
}

function rowsWith(counts: readonly number[]): Rows {
  // Next to a row of another length a row fits in the middle. Next to one as long it moves by half a photo.
  let shift = 0;
  const shifts = counts.map((inRow, row) => (shift = inRow === counts[row - 1] ? 0.5 - shift : shift));
  const left = counts.reduce((least, inRow, row) => Math.min(least, shifts[row]! - inRow / 2), Infinity);
  const right = counts.reduce((most, inRow, row) => Math.max(most, shifts[row]! + inRow / 2), -Infinity);
  return { counts, shifts, width: right - left, middle: (left + right) / 2 };
}

/** How far the middle of all photos is from the middle of the honeycomb, in photos. */
const leanOf = ({ counts, shifts, middle }: Rows, count: number) => Math.abs(counts.reduce((sum, inRow, row) => sum + inRow * shifts[row]!, 0) / count - middle);

/** The largest photos with which the rows fit. */
function sizeIn(rows: Rows, kind: "honeycomb" | "circles", width: number, height: number, requestedGap: number): Size {
  const rowCount = rows.counts.length;
  const heightOfOne = kind === "honeycomb" ? HEXAGON_HEIGHT : 1;
  // A gap wider than the photos would only shrink them to slivers.
  const gap = Math.min(requestedGap, width / (rows.width * 2 - 1), height / ((rowCount - 1) * ROW_DISTANCE * 2 + heightOfOne));
  const fromWidth = (width + gap) / rows.width;
  const fromHeight = (height + gap * heightOfOne) / ((rowCount - 1) * ROW_DISTANCE + heightOfOne);
  const across = Math.min(fromWidth, fromHeight * MOST_STRETCH);
  const down = Math.min(fromHeight, fromWidth * MOST_STRETCH) * ROW_DISTANCE;
  if (kind === "circles") {
    // Circles are not stretched, so they are as large as their nearest neighbors and the edges allow.
    const beside = Math.max(...rows.counts) > 1 ? across : Infinity;
    const below = rowCount > 1 ? Math.hypot(across / 2, down) : Infinity;
    const diameter = Math.min(beside - gap, below - gap, width - across * (rows.width - 1), height - down * (rowCount - 1));
    return { across, down, width: diameter, height: diameter };
  }
  const cellHeight = down / 0.75;
  // The gap is measured straight across a slanted side, so it takes more of the height.
  const hexagonHeight = cellHeight - (gap * Math.hypot(across, cellHeight / 2)) / across;
  return { across, down, width: across - gap, height: Math.min(hexagonHeight, height - down * (rowCount - 1)) };
}
