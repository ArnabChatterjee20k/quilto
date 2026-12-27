import type { Photo, Placements } from "./collage.ts";
import { photoArea } from "./photo-style.ts";
import type { PhotoFrame } from "./photo-style.ts";

/** Up to this many are put down one by one. More lie in loose rows, where they stay easy to look at. */
export const MOST_BY_HAND = 6;

/** Degrees. Below the least, a print looks like a mistake instead of put down. */
const LEAST_TURN = 1.6;
const MOST_TURN = 5.5;
/** In rows of many, where every corner reaches into a neighbor. */
const MOST_TURN_IN_ROWS = 2.6;
/** A single print is at most so large, as parts of the space, and so much stays for what it lies on. */
const ALONE = { width: 0.82, height: 0.88, area: 0.52 };
/** How far a print reaches over the next one, as a part of the side of a square one. */
const OVERLAP = 0.09;
/** Of the room that is left beside or above the prints, they use so much to get out of line. */
const OUT_OF_LINE = 0.5;
/** How much larger the prints of one row can be than those of another. */
const MOST_LARGER = 1.32;
/** In rows, a print takes so much of its place. */
const IN_ITS_PLACE = 0.965;

const radians = (degrees: number) => (degrees * Math.PI) / 180;
/** Every number gets another one from 0 to 1, spread evenly. */
const spread = (i: number) => (0.35 + i * 0.6180339887) % 1;
/** To one side and the other in turn, and no two the same. */
const turnOf = (i: number, most: number) => (i % 2 ? 1 : -1) * (LEAST_TURN + (most - LEAST_TURN) * spread(i));

/** The room that a print takes when it is turned. */
function turnedSize(width: number, height: number, degrees: number): readonly [number, number] {
  const [cos, sin] = [Math.cos(radians(degrees)), Math.abs(Math.sin(radians(degrees)))];
  return [width * cos + height * sin, height * cos + width * sin];
}

/** All ways to put so many into rows, each with how many are in it. */
function* rowsOf(count: number): Generator<readonly number[]> {
  if (count === 0) yield [];
  for (let first = 1; first <= count; first++) for (const others of rowsOf(count - first)) yield [first, ...others];
}

/**
 * Photos as prints that somebody put down: each in its own shape, so nothing is cut off, and each turned its own way. `rows` gives places in
 * rows for more than `MOST_BY_HAND`. With `frame`, the photo inside has its own shape, not the paper around it.
 */
export function layPrints(photos: readonly Photo[], x: number, y: number, width: number, height: number, frame: PhotoFrame | undefined, rows: () => Placements): { placements: Float32Array; angles: Float32Array } {
  const placements = new Float32Array(photos.length * 4), angles = new Float32Array(photos.length);
  if (!(width > 0 && height > 0)) return { placements, angles };
  const ratios = photos.map((photo) => (photo.width > 0 && photo.height > 0 ? photo.width / photo.height : 1));
  /** Around this middle, as tall as it takes for all of the photo to show. */
  const put = (i: number, centerX: number, centerY: number, printWidth: number) => {
    const ratio = ratios[i]!, wide = printWidth;
    let tall = wide / ratio;
    for (let k = 0; k < 6; k++) {
      const inside = photoArea(wide, tall, 0, frame, "rectangle");
      tall += (inside.width / ratio - inside.height) * 0.9;
    }
    placements.set([centerX - wide / 2, centerY - tall / 2, wide, tall], i * 4);
  };

  if (photos.length === 1) {
    const degrees = (angles[0] = -3.2), ratio = ratios[0]!;
    const [across, down] = turnedSize(ratio, 1, degrees);
    const tall = Math.min((ALONE.width * width) / across, (ALONE.height * height) / down, Math.sqrt((ALONE.area * width * height) / ratio));
    put(0, x + width / 2, y + height / 2, tall * ratio);
    return { placements, angles };
  }

  if (photos.length > MOST_BY_HAND) {
    const cells = rows();
    // In a few hundred, small prints turned as far as large ones would look restless.
    const most = LEAST_TURN + (MOST_TURN_IN_ROWS - LEAST_TURN) * Math.min(1, 40 / photos.length);
    for (let i = 0; i < photos.length; i++) {
      const [cellX, cellY, cellWidth, cellHeight] = cells.subarray(i * 4, i * 4 + 4) as unknown as [number, number, number, number];
      if (!(cellWidth > 0 && cellHeight > 0)) continue;
      angles[i] = turnOf(i, most);
      put(i, cellX + cellWidth / 2, cellY + cellHeight / 2, Math.min(cellWidth, cellHeight * ratios[i]!) * IN_ITS_PLACE);
    }
    return { placements, angles };
  }

  // All about as large, however long they are. For a square print with sides of 1.
  const sizes = ratios.map((ratio, i) => {
    const degrees = (angles[i] = turnOf(i, MOST_TURN));
    return turnedSize(Math.sqrt(ratio), 1 / Math.sqrt(ratio), degrees);
  });
  const rowsWith = (counts: readonly number[]) => {
    let next = 0;
    return counts.map((count) => {
      const prints = Array.from({ length: count }, () => next++);
      return { prints, across: prints.reduce((sum, i) => sum + sizes[i]![0], 0) - OVERLAP * (count - 1), down: Math.max(...prints.map((i) => sizes[i]![1])) };
    });
  };
  let best: { readonly rows: ReturnType<typeof rowsWith>; readonly scales: readonly number[]; readonly covered: number } | undefined;
  for (const counts of rowsOf(photos.length)) {
    const rows = rowsWith(counts);
    // A short row can have larger prints than a long one.
    const scalesFor = (least: number) => rows.map(({ across }) => Math.min(least * MOST_LARGER, width / across));
    const tallWith = (scales: readonly number[]) => rows.reduce((sum, { down }, row) => sum + down * scales[row]!, 0) - OVERLAP * scales.slice(1).reduce((sum, each) => sum + each, 0);
    let [fits, tooLarge] = [0, Math.min(...rows.map(({ across }) => width / across))];
    if (tallWith(scalesFor(tooLarge)) <= height) fits = tooLarge;
    else for (let k = 0; k < 20; k++) {
      const middle = (fits + tooLarge) / 2;
      if (tallWith(scalesFor(middle)) <= height) fits = middle;
      else tooLarge = middle;
    }
    const scales = scalesFor(fits), covered = scales.reduce((sum, each, row) => sum + each * each * counts[row]!, 0);
    if (!best || covered > best.covered) best = { rows, scales, covered };
  }
  const { rows: chosen, scales } = best!;
  const allDown = chosen.reduce((sum, { down }, row) => sum + (down - (row ? OVERLAP : 0)) * scales[row]!, 0);
  let top = y + (height - allDown) / 2;
  const above = top - y;
  chosen.forEach(({ prints, across, down }, row) => {
    const scale = scales[row]!, spare = width - across * scale;
    if (row > 0) top -= OVERLAP * scale;
    // Rows go to the left and the right in turn, and in a single one the prints go up and down.
    let left = x + spare / 2 + (chosen.length > 1 ? (row % 2 ? 1 : -1) * (spare / 2) * OUT_OF_LINE : 0);
    prints.forEach((i, at) => {
      const [wide, tall] = sizes[i]!;
      const loose = ((down - tall) * scale) / 2 + (chosen.length === 1 ? above * OUT_OF_LINE : 0);
      put(i, left + (wide * scale) / 2, top + (down * scale) / 2 + (at % 2 ? 1 : -1) * loose * (0.75 + 0.25 * spread(i)), Math.sqrt(ratios[i]!) * scale);
      left += (wide - OVERLAP) * scale;
    });
    top += down * scale;
  });
  return { placements, angles };
}
