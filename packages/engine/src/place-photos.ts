import { usableCanvasSide, usableMargin } from "./canvas-side.ts";
import type { Collage, Layout, Photo, Placements } from "./collage.ts";
import { justifiedRows } from "./justified-rows.ts";
import { masonryColumns } from "./masonry.ts";
import { mosaicBlocks } from "./mosaic.ts";
import { cellRatio, placeSlices } from "./slices.ts";
import type { Slice } from "./slices.ts";

/** Computes every photo's rectangle. Pure: the same input always gives the same result. */
export function placePhotos(photos: readonly Photo[], collage: Collage): Placements {
  const count = photos.length;
  const placements = new Float32Array(count * 4);
  if (count === 0) return placements;

  const canvasWidth = usableCanvasSide(collage.canvas.width);
  const canvasHeight = usableCanvasSide(collage.canvas.height);
  const margin = usableMargin(collage.margin, canvasWidth, canvasHeight);
  const width = canvasWidth - margin * 2;
  const height = canvasHeight - margin * 2;
  const requestedGap = lengthOrZero(collage.gap);

  if (collage.layout.kind !== "grid") {
    const shape = arrangementShape(canvasWidth / canvasHeight, width / height);
    return placeSlices(arrange(photos, collage.layout, shape), count, margin, margin, width, height, requestedGap);
  }

  const requested = collage.layout.columns;
  const columns =
    typeof requested === "number" && requested >= 1
      ? Math.min(Math.floor(requested), count)
      : bestColumns(photos, width, height, requestedGap);

  const rows = Math.ceil(count / columns);
  const gap = fittingGap(requestedGap, width, height, columns, rows);
  const cellHeight = (height - gap * (rows - 1)) / rows;

  let index = 0;
  for (let row = 0; row < rows; row++) {
    const rowEnd = endOfRow(row, rows, columns, count);
    const rowCount = rowEnd - index;
    const cellWidth = (width - gap * (rowCount - 1)) / rowCount;
    const y = margin + row * (cellHeight + gap);
    for (let column = 0; index < rowEnd; column++, index++) {
      placements[index * 4] = margin + column * (cellWidth + gap);
      placements[index * 4 + 1] = y;
      placements[index * 4 + 2] = cellWidth;
      placements[index * 4 + 3] = cellHeight;
    }
  }
  return placements;
}

function arrange(photos: readonly Photo[], layout: Exclude<Layout, { kind: "grid" }>, shape: number): Slice {
  switch (layout.kind) {
    case "justified": return justifiedRows(photos, layout, shape);
    case "masonry": return masonryColumns(photos, layout, shape);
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
 * Rows are stretched to the full width, so a leftover photo never leaves a hole. When under half
 * a row is left over, the last two rows share their photos, so no cell gets over about twice as wide.
 */
function photosInLastRow(count: number, columns: number): number {
  const leftover = count % columns || columns;
  return leftover * 2 < columns ? Math.floor((columns + leftover) / 2) : leftover;
}

/** The index after a row's last photo. */
function endOfRow(row: number, rows: number, columns: number, count: number): number {
  if (row === rows - 1) return count;
  return row === rows - 2 ? count - photosInLastRow(count, columns) : (row + 1) * columns;
}

/**
 * Weighs how far cells are from the photos' own shapes against how much the last row is stretched.
 * Losing height counts more than losing width, because that is what cuts off heads.
 */
function bestColumns(photos: readonly Photo[], width: number, height: number, requestedGap: number): number {
  const count = photos.length;
  // Wide photos count as nearly square: they look fine without their sides, but wide cells behead the upright photos among them.
  const photoShapes = Float64Array.from(photos, (photo) => Math.log(cellRatio(photo, 0.5, 1.2)));
  let best = 0;
  let bestCost = Infinity;
  for (let columns = 1; columns <= count; columns++) {
    const rows = Math.ceil(count / columns);
    const gap = fittingGap(requestedGap, width, height, columns, rows);
    const cellHeight = (height - gap * (rows - 1)) / rows;
    const cellShape = (photosInRow: number) => (width - gap * (photosInRow - 1)) / photosInRow / cellHeight;
    // More columns always make narrower cells, so far too wide and far too narrow ones need no closer look.
    if (cellShape(columns) > 4 && columns < count) continue;
    if (cellShape(columns) < 1 / 8 && best > 0) break;

    let cost = Math.log(columns / photosInLastRow(count, columns)) ** 2 * 0.1 * count;
    let index = 0;
    for (let row = 0; row < rows && cost < bestCost; row++) {
      const rowEnd = endOfRow(row, rows, columns, count);
      const rowShape = Math.log(cellShape(rowEnd - index));
      for (; index < rowEnd; index++) {
        const crop = rowShape - photoShapes[index]!;
        cost += crop * crop * (crop > 0 ? 1.5 : 1);
      }
    }
    if (cost < bestCost) {
      best = columns;
      bestCost = cost;
    }
  }
  return Math.max(1, best);
}
