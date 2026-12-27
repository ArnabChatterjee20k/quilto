import { notebookPaper } from "./background.ts";
import type { Collage, Photo, Placements, PrintsPutDown } from "./collage.ts";
import type { Area } from "./photomosaic.ts";
import { photoArea, visiblePhotoStyle } from "./photo-style.ts";
import type { PhotoFrame } from "./photo-style.ts";

/** Up to this many are put down one by one. More lie in loose rows, where they stay easy to look at. */
export const MOST_BY_HAND = 6;

const MANY = 4;

interface Way {
  /** Degrees, from the least to the most, and at most in rows of many, where every corner reaches into a neighbor. */
  readonly turns: readonly [number, number];
  readonly mostInRows: number;
  /** How far the room of a turned print reaches over the next one, as a part of the side of a square one. Below 0 it is a gap. */
  readonly overlap: number;
  /** The same with 5 or 6, where one in the middle has others on all sides. */
  readonly overlapAmongMany: number;
  /** Of the room that is left beside or above the prints, they use so much to get out of line. */
  readonly outOfLine: number;
  /** How large the prints are, of the largest that fit. What is left goes between them. */
  readonly size: number;
  /** In rows, a print takes so much of its place. */
  readonly inItsPlace: number;
  /** Which way the first one is turned, and to which side the first row goes. */
  readonly begins: 1 | -1;
  /** Of a single one: degrees, and where in the free room its middle is. */
  readonly alone: readonly [degrees: number, across: number, down: number];
}
/** Turned less than 1.6 degrees, a print looks like a mistake instead of put down. */
const ways: Record<PrintsPutDown | "put down", Way> = {
  "put down": { turns: [1.6, 5.5], mostInRows: 2.6, overlap: 0.09, overlapAmongMany: 0.09, outOfLine: 0.5, size: 1, inItsPlace: 0.965, begins: -1, alone: [-3.2, 0.5, 0.5] },
  "stuck in": { turns: [0, 0], mostInRows: 0, overlap: -0.07, overlapAmongMany: -0.07, outOfLine: 0.3, size: 1, inItsPlace: 0.93, begins: -1, alone: [0, 0.5, 0.45] },
  heap: { turns: [3, 9], mostInRows: 4, overlap: 0.085, overlapAmongMany: 0.08, outOfLine: 0.4, size: 1, inItsPlace: 0.98, begins: -1, alone: [-6, 0.5, 0.5] },
  strewn: { turns: [4, 8], mostInRows: 4, overlap: -0.02, overlapAmongMany: -0.02, outOfLine: 0.8, size: 0.93, inItsPlace: 0.92, begins: 1, alone: [5, 0.38, 0.4] },
};
/** Among straight prints, one of so many sits askew by so many degrees: glued in by hand. */
const [ONE_ASKEW_OF, ASKEW] = [9, 2];
/** A single print is at most so large, as parts of the space, and so much stays for what it lies on. */
const ALONE = { width: 0.82, height: 0.88, area: 0.52 };
/** How much larger the prints of one row can be than those of another. */
const MOST_LARGER = 1.32;

/** Where a row has room beside its prints, those that are lower than the others grow by up to this. */
const MOST_GROWN = 1.35;
/** One row fills a wide canvas better than two with nothing beside them, also when its prints are a little smaller. */
const ONE_ROW_COUNTS = 1.03;

const radians = (degrees: number) => (degrees * Math.PI) / 180;
/** Every number gets another one from 0 to 1, spread evenly. */
const spread = (i: number) => (0.35 + i * 0.6180339887) % 1;
/** To one side and the other in turn, and no two the same. */
function turnOf(i: number, count: number, { turns: [least], begins }: Way, most: number): number {
  if (most === 0) return count > 1 && i % ONE_ASKEW_OF === Math.min(count, ONE_ASKEW_OF) - 1 ? (count % 2 ? -ASKEW : ASKEW) : 0;
  return (i % 2 ? -begins : begins) * (least + (most - least) * spread(i));
}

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

/** Where a text has a strip of its own. */
interface Titled {
  readonly top: boolean;
  readonly bottom: boolean;
}

/** In a notebook, what is stuck in lies on the paper: beside the rings, and closer to the other edges. Unchanged where the page is turned or so small that little would be left of it. */
function onPaper(area: Area, { background, canvas }: Collage, prints: PrintsPutDown | true, titled: Titled): Area {
  if (prints !== "stuck in" || !("kind" in background) || background.kind !== "surface" || background.surface !== "notebook") return area;
  const angle = (Math.abs((((background.angle % 360) + 540) % 360) - 180) * Math.PI) / 180; // To either side it takes as much room.
  const left = canvas.width / 2 + (notebookPaper.left - notebookPaper.middle) * background.centimeter / Math.cos(angle) + (canvas.height / 2) * Math.tan(angle);
  if (!(Math.cos(angle) > 0.9) || !(left > area.x) || left > canvas.width * 0.45) return area;
  const less = area.x * 0.4, [above, below] = [titled.top ? 0 : less, titled.bottom ? 0 : less];
  return { x: left, y: area.y - above, width: area.x + area.width + less - left, height: area.height + above + below };
}

/** How a layout with `prints` places its photos in the space that it has. */
export function placePrints(photos: readonly Photo[], space: Area, collage: Collage, putDown: PrintsPutDown | true, titled: Titled, inRows: (area: Area) => Placements) {
  const area = onPaper(space, collage, putDown, titled);
  return layPrints(photos, area.x, area.y, area.width, area.height, visiblePhotoStyle(collage.photoStyle).frame, putDown, () => inRows(area));
}

/**
 * Photos as prints that somebody put down: each in its own shape, so nothing is cut off, and each turned its own way. `rows` gives places in
 * rows for more than `MOST_BY_HAND`. With `frame`, the photo inside has its own shape, not the paper around it.
 */
export function layPrints(photos: readonly Photo[], x: number, y: number, width: number, height: number, frame: PhotoFrame | undefined, putDown: PrintsPutDown | true, rows: () => Placements): { placements: Float32Array; angles: Float32Array } {
  const placements = new Float32Array(photos.length * 4), angles = new Float32Array(photos.length);
  if (!(width > 0 && height > 0)) return { placements, angles };
  const way = ways[putDown === true ? "put down" : putDown], { outOfLine } = way, overlap = photos.length > MANY ? way.overlapAmongMany : way.overlap;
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
    const [degrees, toRight, toBottom] = way.alone, ratio = ratios[0]!;
    const [across, down] = turnedSize(ratio, 1, degrees);
    const tall = Math.min((ALONE.width * width) / across, (ALONE.height * height) / down, Math.sqrt((ALONE.area * width * height) / ratio));
    angles[0] = degrees;
    put(0, x + (width - across * tall) * toRight + (across * tall) / 2, y + (height - down * tall) * toBottom + (down * tall) / 2, tall * ratio);
    return { placements, angles };
  }

  if (photos.length > MOST_BY_HAND) {
    const cells = rows();
    // In a few hundred, small prints turned as far as large ones would look restless.
    const least = Math.min(way.turns[0], way.mostInRows), most = least + (way.mostInRows - least) * Math.min(1, 40 / photos.length);
    for (let i = 0; i < photos.length; i++) {
      const [cellX, cellY, cellWidth, cellHeight] = cells.subarray(i * 4, i * 4 + 4) as unknown as [number, number, number, number];
      if (!(cellWidth > 0 && cellHeight > 0)) continue;
      const degrees = (angles[i] = turnOf(i, photos.length, way, most));
      if (overlap < 0) {
        const ratio = ratios[i]!, [across, down] = turnedSize(ratio, 1, degrees);
        put(i, cellX + cellWidth / 2, cellY + cellHeight / 2, Math.min(cellWidth / across, cellHeight / down) * ratio * way.inItsPlace);
        continue;
      }
      put(i, cellX + cellWidth / 2, cellY + cellHeight / 2, Math.min(cellWidth, cellHeight * ratios[i]!) * way.inItsPlace);
    }
    return { placements, angles };
  }

  // All about as large, however long they are. For a square print with sides of 1.
  let sizes = ratios.map((ratio, i): readonly [number, number] => {
    const degrees = (angles[i] = turnOf(i, photos.length, way, way.turns[1]));
    return turnedSize(Math.sqrt(ratio), 1 / Math.sqrt(ratio), degrees);
  });
  const rowsWith = (counts: readonly number[]) => {
    let next = 0;
    return counts.map((count) => {
      const prints = Array.from({ length: count }, () => next++);
      return { prints, across: prints.reduce((sum, i) => sum + sizes[i]![0], 0) - overlap * (count - 1), down: Math.max(...prints.map((i) => sizes[i]![1])) };
    });
  };
  /** How much each print of a row grows. The first way keeps to what it has always been. */
  const grownIn = ({ prints, across, down }: ReturnType<typeof rowsWith>[number], scale: number): readonly number[] => {
    const most = prints.map((i) => (putDown === true ? 1 : Math.min(MOST_GROWN, down / sizes[i]![1])));
    const more = prints.reduce((sum, i, at) => sum + sizes[i]![0] * (most[at]! - 1), 0);
    const part = more > 0 ? Math.min(1, Math.max(0, width / scale - across) / more) : 0;
    return most.map((each) => 1 + (each - 1) * part);
  };
  let best: { readonly counts: readonly number[]; readonly grown: readonly number[]; readonly scales: readonly number[]; readonly covered: number } | undefined;
  for (const counts of rowsOf(photos.length)) {
    // One print above five others leaves a hole beside it. The first way keeps to what it has always been.
    if (putDown !== true && Math.max(...counts) > Math.min(...counts) + 1) continue;
    const rows = rowsWith(counts);
    // A short row can have larger prints than a long one.
    const scalesFor = (least: number) => rows.map(({ across }) => Math.min(least * MOST_LARGER, width / across));
    const tallWith = (scales: readonly number[]) => rows.reduce((sum, { down }, row) => sum + down * scales[row]!, 0) - overlap * scales.slice(1).reduce((sum, each) => sum + each, 0);
    let [fits, tooLarge] = [0, Math.min(...rows.map(({ across }) => width / across))];
    if (tallWith(scalesFor(tooLarge)) <= height) fits = tooLarge;
    else for (let k = 0; k < 20; k++) {
      const middle = (fits + tooLarge) / 2;
      if (tallWith(scalesFor(middle)) <= height) fits = middle;
      else tooLarge = middle;
    }
    const scales = scalesFor(fits), grown = rows.map((row, at) => grownIn(row, scales[at]!));
    const all = scales.reduce((sum, each, row) => sum + each * each * grown[row]!.reduce((of, one) => of + one * one, 0), 0);
    const covered = putDown !== true && rows.length === 1 ? all * ONE_ROW_COUNTS : all;
    if (!best || covered > best.covered) best = { counts, grown: grown.flat(), scales, covered };
  }
  const { grown } = best!;
  sizes = sizes.map(([wide, tall], i) => [wide * grown[i]!, tall * grown[i]!]);
  const chosen = rowsWith(best!.counts), scales = best!.scales.map((scale) => scale * way.size);
  const allDown = chosen.reduce((sum, { down }, row) => sum + (down - (row ? overlap : 0)) * scales[row]!, 0);
  /** Those that lie by themselves also share the room that is left. */
  const share = (spare: number, count: number) => (way.size < 1 ? spare / (count + 1) : 0);
  const between = share(height - allDown, chosen.length);
  let top = y + (height - allDown - between * (chosen.length - 1)) / 2;
  const above = top - y;
  chosen.forEach(({ prints, across, down }, row) => {
    const scale = scales[row]!, beside = share(width - across * scale, prints.length), spare = width - across * scale - beside * (prints.length - 1);
    if (row > 0) top += between - overlap * scale;
    // Rows go to the left and the right in turn, and in a single one the prints go up and down.
    let left = x + spare / 2 + (chosen.length > 1 ? (row % 2 ? -way.begins : way.begins) * (spare / 2) * outOfLine : 0);
    prints.forEach((i, at) => {
      const [wide, tall] = sizes[i]!;
      const loose = ((down - tall) * scale) / 2 + (chosen.length === 1 ? above * outOfLine : 0);
      put(i, left + (wide * scale) / 2, top + (down * scale) / 2 + (at % 2 ? 1 : -1) * loose * (0.75 + 0.25 * spread(i)), Math.sqrt(ratios[i]!) * grown[i]! * scale);
      left += (wide - overlap) * scale + beside;
    });
    top += down * scale;
  });
  return { placements, angles };
}
