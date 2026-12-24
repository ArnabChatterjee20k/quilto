import { usableCanvasSide, usableMargin } from "./canvas-side.ts";
import type { Collage, Layout, Photo, Placements, TilePlacements } from "./collage.ts";
import { featureSlices } from "./feature.ts";
import { honeycomb } from "./honeycomb.ts";
import { justifiedRows } from "./justified-rows.ts";
import { masonryColumns } from "./masonry.ts";
import { mosaicBlocks, withoutTinyCells } from "./mosaic.ts";
import { scatterPhotos } from "./scatter.ts";
import { arrangeInPlaces, cellRatio, placeSlices } from "./slices.ts";
import type { Slice } from "./slices.ts";

/** Computes every photo's rectangle and angle, in photo order. Only the scatter layout turns photos. */
export function placeLayout(photos: readonly Photo[], collage: Collage): TilePlacements {
  const { placements, angles = new Float32Array(photos.length) } = place(photos, collage);
  return { photoIds: photos.map((photo) => photo.id), placements, angles };
}

/** Computes every photo's rectangle, before it is turned. Pure: the same input always gives the same result. */
export function placePhotos(photos: readonly Photo[], collage: Collage): Placements {
  return place(photos, collage).placements;
}

function place(photos: readonly Photo[], collage: Collage): { placements: Float32Array; angles?: Float32Array } {
  const count = photos.length;
  const placements = new Float32Array(count * 4);
  if (count === 0) return { placements };

  const canvasWidth = usableCanvasSide(collage.canvas.width);
  const canvasHeight = usableCanvasSide(collage.canvas.height);
  const margin = usableMargin(collage.margin, canvasWidth, canvasHeight);
  const width = canvasWidth - margin * 2;
  const height = canvasHeight - margin * 2;
  const requestedGap = lengthOrZero(collage.gap);

  const { layout } = collage;
  if (layout.kind === "honeycomb" || layout.kind === "circles") {
    return { placements: honeycomb(count, layout.kind, margin, margin, width, height, requestedGap) };
  }
  if (layout.kind !== "grid") {
    const shape = arrangementShape(canvasWidth / canvasHeight, width / height);
    if (layout.kind === "scatter") return scatterPhotos(photos, shape, margin, margin, width, height);
    const slices = arrangeInPlaces(photos, (as) => arrange(as, layout, shape));
    // Fitting the cells to swapped photos can make some of them tiny again.
    const evened = layout.kind === "mosaic" ? withoutTinyCells(slices, count) : slices;
    return { placements: placeSlices(evened, count, margin, margin, width, height, requestedGap) };
  }

  const requested = layout.columns;
  const columns =
    typeof requested === "number" && requested >= 1
      ? Math.min(Math.floor(requested), count)
      : bestColumns(photos, width, height, requestedGap);

  const rows = Math.ceil(count / columns);
  const gap = fittingGap(requestedGap, width, height, columns, rows);
  const cellHeight = (height - gap * (rows - 1)) / rows;

  let index = 0;
  for (let row = 0; row < rows; row++) {
    const rowCount = photosInRow(row, rows, columns, count);
    const rowEnd = index + rowCount;
    const cellWidth = (width - gap * (rowCount - 1)) / rowCount;
    const y = margin + row * (cellHeight + gap);
    for (let column = 0; index < rowEnd; column++, index++) {
      placements[index * 4] = margin + column * (cellWidth + gap);
      placements[index * 4 + 1] = y;
      placements[index * 4 + 2] = cellWidth;
      placements[index * 4 + 3] = cellHeight;
    }
  }
  return { placements };
}

function arrange(photos: readonly Photo[], layout: Exclude<Layout, { kind: "grid" | "scatter" | "honeycomb" | "circles" }>, shape: number): Slice {
  switch (layout.kind) {
    case "justified": return justifiedRows(photos, layout, shape);
    case "masonry": return masonryColumns(photos, layout, shape);
    case "feature": return featureSlices(photos, layout, shape);
    case "mosaic": return mosaicBlocks(photos, layout, shape);
  }
}

/**
 * The width over height that photos are arranged for. It follows the space inside the margin in
 * steps of 10%, so photos do not swap places on every small move of the margin slider.
 */
function arrangementShape(canvasShape: number, innerShape: number): number {
  const step = Math.log(1.1);
  const shape = canvasShape * Math.exp(Math.round(Math.log(innerShape / canvasShape) / step) * step);
  return shape > 0 ? Math.min(1e6, Math.max(1e-6, shape)) : 1;
}

function lengthOrZero(length: number): number {
  return length > 0 ? length : 0;
}

/** Shrinks a gap that would be wider or taller than the cells it separates. */
function fittingGap(gap: number, width: number, height: number, columns: number, rows: number): number {
  return Math.min(gap, width / (columns * 2 - 1), height / (rows * 2 - 1));
}

/**
 * Rows are stretched to the full width, so a leftover photo never leaves a hole. The last three rows
 * share their photos evenly, so the cells of a short last row stay close to the others. The first
 * row keeps the chosen columns, unless there are only two rows and under half a row would be left.
 */
function photosInRow(row: number, rows: number, columns: number, count: number): number {
  const leftover = count % columns || columns;
  const sharing = rows > 2 ? Math.min(rows - 1, 3) : leftover * 2 < columns ? rows : 1;
  const full = rows - sharing;
  return row < full ? columns : Math.floor((count - full * columns + rows - 1 - row) / sharing);
}

/** With more photos than this, a shorter last row hardly stands out. */
const MOST_FOR_FULL_ROWS = 16;
/** How much more may be cut off so that all rows have the same number and the lines between photos go through. */
const MOST_LOST_FOR_FULL_ROWS: Losses = { average: 0.12, worst: 0.25 };

/**
 * Weighs how far cells are from the photos' own shapes against how much the last row is stretched.
 * Every photo is weighed against every row, so moving photos around never changes the columns.
 */
function bestColumns(photos: readonly Photo[], width: number, height: number, requestedGap: number): number {
  const count = photos.length;
  const cropAt = averageCrop(photos);
  let best = 0;
  let bestCost = Infinity;
  /** Those with as many photos in the last row as in the others. One row or one column is a strip, not a grid. */
  const full: { readonly columns: number; readonly cost: number }[] = [];
  for (let columns = 1; columns <= count; columns++) {
    const rows = Math.ceil(count / columns);
    const gap = fittingGap(requestedGap, width, height, columns, rows);
    const cellHeight = (height - gap * (rows - 1)) / rows;
    const cellShape = (across: number) => (width - gap * (across - 1)) / across / cellHeight;
    // More columns always make narrower cells, so far too wide and far too narrow ones need no closer look.
    if (cellShape(columns) > 4 && columns < count) continue;
    if (cellShape(columns) < 1 / 8 && best > 0) break;

    const lastRow = photosInRow(rows - 1, rows, columns, count);
    let cost = Math.log(columns / lastRow) ** 2 * 0.1 * count;
    // All rows above the last three are full.
    const fullRows = Math.max(0, rows - 3);
    if (fullRows > 0) cost += fullRows * columns * cropAt(cellShape(columns));
    for (let row = fullRows; row < rows; row++) {
      const across = photosInRow(row, rows, columns, count);
      cost += across * cropAt(cellShape(across));
    }
    if (cost < bestCost) {
      best = columns;
      bestCost = cost;
    }
    if (columns > 1 && columns < count && count % columns === 0) full.push({ columns, cost });
  }
  if (best === 0) return 1;
  if (count > MOST_FOR_FULL_ROWS || count % best === 0) return best;
  const least = lossesWith(photos, best, width, height, requestedGap);
  return full.sort((one, other) => one.cost - other.cost).find(({ columns }) => {
    const { average, worst } = lossesWith(photos, columns, width, height, requestedGap);
    return average <= least.average + MOST_LOST_FOR_FULL_ROWS.average && worst <= least.worst + MOST_LOST_FOR_FULL_ROWS.worst;
  })?.columns ?? best;
}

/** The part of a photo that is cut off: on average, and of the one that loses most. */
interface Losses { readonly average: number; readonly worst: number }

/** Every photo is weighed against every row here too. */
function lossesWith(photos: readonly Photo[], columns: number, width: number, height: number, requestedGap: number): Losses {
  const count = photos.length;
  const rows = Math.ceil(count / columns);
  const gap = fittingGap(requestedGap, width, height, columns, rows);
  const cellHeight = (height - gap * (rows - 1)) / rows;
  const cells = new Map<number, number>(); // How many photos are in rows of each length.
  for (let row = 0; row < rows; row++) {
    const across = photosInRow(row, rows, columns, count);
    cells.set(across, (cells.get(across) ?? 0) + across);
  }
  let [sum, worst] = [0, 0];
  for (const photo of photos) {
    const ratio = cellRatio(photo, 1 / 3, 3);
    let lost = 0;
    for (const [across, cellCount] of cells) {
      const kept = (ratio * cellHeight * across) / (width - gap * (across - 1));
      lost += (cellCount / count) * (1 - Math.min(kept, 1 / kept));
    }
    sum += lost;
    worst = Math.max(worst, lost);
  }
  return { average: sum / count, worst };
}

function between(from: number, to: number, part: number): number {
  return from + (to - from) * part;
}

/**
 * How badly cells of a given shape crop the photos on average: the squared log ratio of the shapes.
 * Losing height counts more than losing width, because that is what cuts off heads.
 */
function averageCrop(photos: readonly Photo[]): (cellShape: number) => number {
  const count = photos.length;
  // From 1 when all photos are wide down to 0 when one in twenty is not, so one more photo changes little. Squares are not wide.
  // Few photos leave too few grids to choose from: there it would trade sides for tops, or make tall strips.
  const wide = count < 10 ? 0 : Math.max(0, 1 - (photos.filter((photo) => cellRatio(photo, 0.5, 2) < 1.1).length / count) * 20);
  // Among upright photos, wide ones count as nearly square: they look fine without their sides, but wide cells behead the
  // upright ones. On their own they count as they are, up to 16:9.
  const widest = between(1.2, 16 / 9, wide);
  // Cells for wide photos are easily stretched so far that they cut off tops.
  const heightWeight = between(1.5, 8, wide);
  const shapes = Float64Array.from(photos, (photo) => Math.log(cellRatio(photo, 0.5, widest))).sort();
  // Running totals over the sorted shapes give the sum for any cell shape without a look at every photo.
  const sums = new Float64Array(count + 1);
  const squares = new Float64Array(count + 1);
  shapes.forEach((shape, i) => {
    sums[i + 1] = sums[i]! + shape;
    squares[i + 1] = squares[i]! + shape * shape;
  });
  return (cellShape) => {
    const cell = Math.log(cellShape);
    let narrower = 0;
    for (let end = count; narrower < end;) {
      const middle = (narrower + end) >> 1;
      if (shapes[middle]! < cell) narrower = middle + 1;
      else end = middle;
    }
    const crop = (photos: number, sum: number, square: number) => cell * cell * photos - 2 * cell * sum + square;
    const losingHeight = crop(narrower, sums[narrower]!, squares[narrower]!);
    const losingWidth = crop(count - narrower, sums[count]! - sums[narrower]!, squares[count]! - squares[narrower]!);
    return (losingHeight * heightWeight + losingWidth) / count;
  };
}
