/** Height of a regular hexagon that stands on a corner, for a width of 1. */
export const HEXAGON_HEIGHT = 2 / Math.sqrt(3);
/** Distance between the rows of a honeycomb, for photos that are 1 apart in a row. The same for circles. */
const ROW_DISTANCE = Math.sqrt(3) / 2;
/** Rows and columns may be this much further apart than in an even honeycomb, to come closer to the edges. */
const MOST_STRETCH = 1.08;

/**
 * Rows with one middle are taken when their photos have at least this part of the largest area. Rows of one length lie in turns to the left
 * and right, which looks even too. So those only give way when hardly anything is lost, or wide bands would stay empty above and below.
 */
const LEAST_CENTRED = { insteadOfEven: 0.85, insteadOfUneven: 0.7 };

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
 * With `isCentered` all rows have the same middle, if that leaves the photos large enough.
 */
export function honeycomb(
  count: number, kind: "honeycomb" | "circles", x: number, y: number, width: number, height: number, gap: number, isCentered = false,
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
  if (isCentered) {
    const isEven = rows.counts.every((inRow) => inRow === rows.counts[0]);
    const least = size.width * size.height * LEAST_CENTRED[isEven ? "insteadOfEven" : "insteadOfUneven"];
    let largest = 0;
    for (const rowCount of candidates) {
      if (!(rowCount > 0 && rowCount <= count)) continue;
      const usual = Math.ceil(count / rowCount);
      for (const most of [usual, usual + 1, usual + 2]) for (const startsLong of [false, true]) {
        const centred = centredRows(count, rowCount, most, startsLong);
        const other = centred && sizeIn(centred, kind, width, height, gap);
        if (!other || other.width * other.height < least || other.width * other.height <= largest) continue;
        [rows, size, largest] = [centred, other, other.width * other.height];
      }
    }
  }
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

/** The rows that are longer by one are spread evenly, so long and short ones take turns. */
function rowsOf(count: number, rowCount: number): Rows {
  const short = Math.floor(count / rowCount);
  const longRows = count - short * rowCount;
  const counts = new Array<number>(rowCount).fill(short);
  for (let i = 0; i < longRows; i++) counts[Math.round(((i + 0.5) * rowCount) / longRows - 0.5)]!++;
  return rowsWith(counts);
}

function rowsWith(counts: readonly number[]): Rows {
  // Next to a row of another length a row fits in the middle. Next to one as long it moves by half a photo.
  let shift = 0;
  const shifts = counts.map((inRow, row) => (shift = inRow === counts[row - 1] ? 0.5 - shift : shift));
  const left = counts.reduce((least, inRow, row) => Math.min(least, shifts[row]! - inRow / 2), Infinity);
  const right = counts.reduce((most, inRow, row) => Math.max(most, shifts[row]! + inRow / 2), -Infinity);
  return { counts, shifts, width: right - left, middle: (left + right) / 2 };
}

/**
 * Rows that all have the same middle: each is one photo longer or shorter than the next, so it fits in the hollows without being moved.
 * The longest has `most`. Where that is too many photos, rows at the top and bottom become shorter by two. None if it doesn't come out.
 */
function centredRows(count: number, rowCount: number, most: number, startsLong: boolean): Rows | undefined {
  const counts = Array.from({ length: rowCount }, (_, row) => ((row % 2 === 0) === startsLong ? most : most - 1));
  const tooMany = counts.reduce((sum, inRow) => sum + inRow, 0) - count;
  const long = counts.flatMap((inRow, row) => (inRow === most ? [row] : []));
  if (tooMany < 0 || tooMany % 2 !== 0 || tooMany / 2 >= long.length) return undefined;
  for (let i = 0; i < tooMany / 2; i++) counts[long[i % 2 === 0 ? long.length - 1 - i / 2 : (i - 1) / 2]!]! -= 2;
  return counts.every((inRow) => inRow > 0) ? rowsWith(counts) : undefined;
}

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
