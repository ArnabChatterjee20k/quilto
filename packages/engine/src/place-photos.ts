import { notebookPaper } from "./background.ts";
import { usableCanvasSide, usableMargin, usableTitleHeight } from "./canvas-side.ts";
import type { Collage, Layout, Photo, Placements, PrintsPutDown, ShapeLayout, TilePlacements, TitleRoom, TitleStrip } from "./collage.ts";
import { featureInPlaces, largeSizesIn } from "./feature.ts";
import { honeycomb } from "./honeycomb.ts";
import { justifiedRows } from "./justified-rows.ts";
import { masonryColumns } from "./masonry.ts";
import { mosaicInPlaces } from "./mosaic.ts";
import { placesInShape, roughShapePlaces, stepsInShape, usableOrder } from "./photo-shape.ts";
import type { ShapePlace } from "./photo-shape.ts";
import { photomosaicGrid, placePhotomosaic } from "./photomosaic.ts";
import type { Area } from "./photomosaic.ts";
import { visiblePhotoStyle } from "./photo-style.ts";
import { layPrints } from "./prints.ts";
import { scatterPhotos } from "./scatter.ts";
import { placeStrips, placeStripsInRows } from "./strips.ts";
import { arrangeInPlaces, cellRatio, placeSlices } from "./slices.ts";
import type { Slice } from "./slices.ts";

interface TurnedPlacements {
  readonly placements: Float32Array;
  readonly angles: Float32Array;
}

/** Computes every photo's rectangle and angle, in photo order. Only the scatter layout turns photos, and only a photomosaic repeats them. */
export function placeLayout(photos: readonly Photo[], collage: Collage): TilePlacements {
  if (collage.layout.kind === "photomosaic" && photos.length > 0) {
    const area = areaForPhotos(collage);
    const grid = photomosaicGrid(photos.length, area);
    const cells = Int32Array.from({ length: grid.columns * grid.rows }, (_, cell) => cell % photos.length);
    return placePhotomosaic(photos.map(({ id }) => id), cells, grid, area, lengthOrZero(collage.gap));
  }
  const { placements, angles = new Float32Array(photos.length) } = place(photos, collage);
  return { photoIds: photos.map((photo) => photo.id), placements, angles };
}

/** Like `placeLayout`, but it pauses after each small part of a shape, the only layout that takes long with few photos. So the page doesn't stop for it. */
export function* placeLayoutInSteps(photos: readonly Photo[], collage: Collage): Generator<undefined, TilePlacements> {
  if (collage.layout.kind !== "shape") return placeLayout(photos, collage);
  const places = yield* stepsInShape(photos, collage.layout, areaForPhotos(collage), lengthOrZero(collage.gap));
  return { photoIds: photos.map(({ id }) => id), placements: byPhoto(places, collage.layout, photos.length), angles: new Float32Array(photos.length) };
}

/** Like `placeLayout`, for a slider that would have to search the places in a shape anew at each step. Undefined where that is quick, or known already. */
export function placeRoughly(photos: readonly Photo[], collage: Collage): TilePlacements | undefined {
  const places = roughShapePlaces(photos, collage);
  return places && collage.layout.kind === "shape" ? { photoIds: photos.map(({ id }) => id), placements: byPhoto(places, collage.layout, photos.length), angles: new Float32Array(photos.length) } : undefined;
}

function byPhoto(places: readonly ShapePlace[], { order }: ShapeLayout, count: number): Float32Array {
  const placements = new Float32Array(count * 4);
  usableOrder(order, count).forEach((photo, i) => {
    const place = places[i];
    if (place) placements.set([place.x, place.y, place.width, place.height], photo * 4);
  });
  return placements;
}

/** The canvas without its margin and the strips for texts. */
export function areaForPhotos({ canvas, margin: asked, titleRoom }: Collage): Area {
  const [canvasWidth, canvasHeight] = [usableCanvasSide(canvas.width), usableCanvasSide(canvas.height)];
  const margin = usableMargin(asked, canvasWidth, canvasHeight);
  const { top, bottom } = stripsOf(titleRoom);
  const topHeight = usableTitleHeight(top?.height ?? 0, canvasHeight - margin * 2);
  const bottomHeight = usableTitleHeight(bottom?.height ?? 0, canvasHeight - margin * 2, topHeight);
  return { x: margin, y: margin + topHeight, width: canvasWidth - margin * 2, height: canvasHeight - margin * 2 - topHeight - bottomHeight };
}

const stripsOf = (room: TitleRoom | undefined): { readonly top?: TitleStrip | undefined; readonly bottom?: TitleStrip | undefined } =>
  room?.side === "top" ? { top: room, bottom: room.other } : { top: room?.other, bottom: room };

/** Computes every photo's rectangle, before it is turned. Pure: the same input always gives the same result. */
export function placePhotos(photos: readonly Photo[], collage: Collage): Placements {
  return place(photos, collage).placements;
}

/**
 * Every size of the large photos that this collage has room for, from small to large, for a slider where each step does
 * something. 0 is the usual one, and the only one in other layouts. Finding them takes as long as many layouts, so it
 * pauses after each part. What is found stays for the next search and for layouts, as long as it is about the same photos.
 */
export function* largeSizesFor(photos: readonly Photo[], collage: Collage): Generator<undefined, readonly number[]> {
  return collage.layout.kind === "feature" ? yield* largeSizesIn(photos, collage.layout, roomFor(collage, photos.length)) : [0];
}

/** The space can change this much, up or down, before a fit means nothing. So a slider for the margin doesn't end it at once. */
const MOST_OTHER_SHAPE = 1.2;

function fitted(area: Area, { layout, margin }: Collage, count: number): Area {
  if (!("fit" in layout) || !layout.fit || !(margin > 0)) return area; // Without a margin, the photos are meant to reach the edges.
  const { photos, shape, width, height } = layout.fit;
  if (photos !== count || !(width > 0 && width <= 1 && height > 0 && height <= 1) || !(Math.abs(Math.log(area.width / area.height / shape)) <= Math.log(MOST_OTHER_SHAPE))) return area;
  return { x: area.x + (area.width * (1 - width)) / 2, y: area.y + (area.height * (1 - height)) / 2, width: area.width * width, height: area.height * height };
}

/** `shape` is the width over height that the photos are arranged for, and `untitledShape` what it would be without a title. */
function roomFor(collage: Collage, count: number) {
  const shapeOf = ({ width, height }: Area) => arrangementShape(usableCanvasSide(collage.canvas.width) / usableCanvasSide(collage.canvas.height), width / height);
  const untitled = areaForPhotos({ ...collage, titleRoom: undefined });
  const area = fitted(areaForPhotos(collage), collage, count);
  return { ...area, shape: shapeOf(area), untitledShape: collage.titleRoom ? shapeOf(fitted(untitled, collage, count)) : shapeOf(area) };
}

/** In a notebook, what is stuck in lies on the paper: beside the rings, and closer to the other edges. Unchanged where the page is turned or so small that little would be left of it. */
function onPaper(area: Area, { background, canvas, titleRoom }: Collage, prints: PrintsPutDown | true): Area {
  if (prints !== "stuck in" || !("kind" in background) || background.kind !== "surface" || background.surface !== "notebook") return area;
  const angle = (Math.abs(background.angle % 360) * Math.PI) / 180;
  const left = canvas.width / 2 + (notebookPaper.left - notebookPaper.middle) * background.centimeter / Math.cos(angle) + (canvas.height / 2) * Math.tan(angle);
  if (!(Math.cos(angle) > 0.9) || !(left > area.x) || left > canvas.width * 0.45) return area;
  const less = area.x * 0.4, { top, bottom } = stripsOf(titleRoom), [above, below] = [top?.height ? 0 : less, bottom?.height ? 0 : less];
  return { x: left, y: area.y - above, width: area.x + area.width + less - left, height: area.height + above + below };
}

function place(photos: readonly Photo[], collage: Collage): { placements: Float32Array; angles?: Float32Array } {
  const count = photos.length;
  const placements = new Float32Array(count * 4);
  if (count === 0) return { placements };

  const room = roomFor(collage, count);
  const { x: margin, y: top, width, height, shape } = room;
  const requestedGap = lengthOrZero(collage.gap);

  const { layout, titleRoom } = collage;
  if (layout.kind === "photomosaic") return placeLayout(photos, collage);
  if (layout.kind === "shape") {
    return { placements: byPhoto(placesInShape(photos, layout, { x: margin, y: top, width, height }, requestedGap), layout, count) };
  }
  if (layout.kind === "honeycomb" || layout.kind === "circles") {
    return { placements: honeycomb(count, layout.kind, margin, top, width, height, requestedGap, layout.isCentered) };
  }
  if (layout.kind !== "grid") {
    if (layout.kind === "scatter") {
      const strips = stripsOf(titleRoom);
      const edgeOf = (strip: TitleStrip | undefined, edge: number) => (strip?.keepsCornersOut && strip.height > 0 ? edge : undefined);
      return withoutCornersIn(edgeOf(strips.top, top), edgeOf(strips.bottom, top + height), (above, below) => {
        if (!layout.prints) return scatterPhotos(photos, shape, margin, top + above, width, height - above - below);
        const { x, y, width: wide, height: tall } = onPaper({ x: margin, y: top + above, width, height: height - above - below }, collage, layout.prints);
        const inRows = () => placeSlices(arrangeInPlaces(photos, (as) => arrange(as, { kind: "justified", rows: "auto" }, (shape * (wide / tall)) / (width / (height - above - below)))), count, x, y, wide, tall, 0);
        return layPrints(photos, x, y, wide, tall, visiblePhotoStyle(collage.photoStyle).frame, layout.prints, inRows);
      });
    }
    const slices = layout.kind === "mosaic" ? mosaicInPlaces(photos, layout, shape)
      : layout.kind === "feature" ? featureInPlaces(photos, layout, room)
      : arrangeInPlaces(photos, (as) => arrange(as, layout, shape));
    return { placements: placeSlices(slices, count, margin, top, width, height, requestedGap) };
  }

  if (layout.strips === "rows") return { placements: placeStripsInRows(photos, layout.columns, { x: margin, y: top, width, height }, requestedGap) };
  if (layout.strips) {
    const isBalanced = layout.strips === "reels";
    return { placements: placeStrips(photos, isBalanced ? "film" : layout.strips, layout.columns, { x: margin, y: top, width, height }, requestedGap, isBalanced) };
  }

  let wide = new Set(layout.wide?.filter((photo) => photo < count));
  const requested = layout.columns;
  // For the number of columns, a wide photo is two beside each other.
  const halves = wide.size > 0 ? photos.flatMap((photo, i) => (wide.has(i) ? [{ ...photo, width: photo.width / 2 }, { ...photo, width: photo.width / 2 }] : [photo])) : photos;
  const columns =
    typeof requested === "number" && requested >= 1
      ? Math.min(Math.floor(requested), halves.length)
      : bestColumns(halves, width, height, requestedGap);

  if (columns === 1) wide = new Set(); // One place is as wide as the grid then.
  const places = photos.length + wide.size;
  const rows = Math.ceil(places / columns);
  const gap = fittingGap(requestedGap, width, height, columns, rows);
  const cellHeight = (height - gap * (rows - 1)) / rows;

  const left = photos.map((_, i) => i);
  for (let row = 0; row < rows && left.length > 0; row++) {
    const across = row === rows - 1 ? Infinity : photosInRow(row, rows, columns, places);
    const inRow: number[] = [];
    let used = 0;
    while (used < across && left.length > 0) {
      // Where only one place is left in the row, the next photo that needs no more goes before the wide one.
      const next = wide.has(left[0]!) && across - used < 2 && used > 0 ? left.findIndex((i) => !wide.has(i)) : 0;
      if (next < 0) break;
      const [photo] = left.splice(next, 1) as [number];
      inRow.push(photo);
      used += wide.has(photo) ? 2 : 1;
    }
    const cellWidth = (width - gap * (used - 1)) / used;
    let at = 0;
    for (const photo of inRow) {
      const across = wide.has(photo) ? 2 : 1;
      placements.set([margin + at * (cellWidth + gap), top + row * (cellHeight + gap), cellWidth * across + gap * (across - 1), cellHeight], photo * 4);
      at += across;
    }
  }
  return { placements };
}

/** Changing the height changes the turns a little, so what hangs over is measured again. After that, less is left than can be seen. */
const MOST_MEASURED = 4;

/** The photos in a lower area, so that none hangs over the edges where texts begin. Over an edge that isn't given they can hang. */
function withoutCornersIn(top: number | undefined, bottom: number | undefined, within: (above: number, below: number) => TurnedPlacements): TurnedPlacements {
  let turned = within(0, 0);
  for (let [i, above, below] = [0, 0, 0]; i < MOST_MEASURED; i++) {
    const [overTop, overBottom] = [hangingOver(turned, "top", top), hangingOver(turned, "bottom", bottom)];
    if (overTop <= 0 && overBottom <= 0) break;
    turned = within((above += Math.max(0, overTop)), (below += Math.max(0, overBottom)));
  }
  return turned;
}

/** How far the corner that reaches farthest is beyond the edge, if there is one. */
function hangingOver({ placements, angles }: TurnedPlacements, side: "top" | "bottom", edge: number | undefined): number {
  if (edge === undefined) return 0;
  let most = -Infinity;
  for (let i = 0; i < angles.length; i++) {
    const [, y, width, height] = placements.subarray(i * 4, i * 4 + 4) as unknown as [number, number, number, number];
    const turn = (angles[i]! * Math.PI) / 180;
    const half = (Math.abs(Math.sin(turn)) * width + Math.abs(Math.cos(turn)) * height) / 2;
    const middle = y + height / 2;
    most = Math.max(most, side === "top" ? edge - (middle - half) : middle + half - edge);
  }
  return most;
}

function arrange(photos: readonly Photo[], layout: Exclude<Layout, { kind: "grid" | "mosaic" | "feature" | "scatter" | "honeycomb" | "circles" | "photomosaic" | "shape" }>, shape: number): Slice {
  switch (layout.kind) {
    case "justified": return justifiedRows(photos, layout, shape);
    case "masonry": return masonryColumns(photos, layout, shape);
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
/** Of one photo's height or width. Full rows can cut off this much of any, or as much as uneven ones do. */
const MOST_LOST_FOR_FULL_ROWS = 0.4;
/** How much more it counts when more than that is lost of a height. Without half its width a photo mostly keeps what it shows, but half its height takes a head. */
const HEIGHT_WEIGHT = 1.5;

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
  const lossesIn = losses(photos, width, height, requestedGap);
  const uneven = lossesIn(best);
  // Each photo against the one that comes as far down the line: a panorama loses most in any rows, and that excuses nobody else.
  const isGentle = ({ columns }: { readonly columns: number }) => lossesIn(columns).every((loss, i) => loss <= Math.max(MOST_LOST_FOR_FULL_ROWS, uneven[i]!));
  return full.sort((one, other) => one.cost - other.cost).find(isGentle)?.columns ?? best;
}

/**
 * What each photo loses, as it counts for full rows, the most first, in the order of the photos where that is least: the narrowest one in the
 * narrowest cell, and so on. So moving photos around doesn't change it.
 */
function losses(photos: readonly Photo[], width: number, height: number, requestedGap: number): (columns: number) => number[] {
  const ratios = photos.map((photo) => cellRatio(photo, 1 / 3, 3)).sort((one, other) => one - other);
  return (columns) => {
    const rows = Math.ceil(photos.length / columns);
    const gap = fittingGap(requestedGap, width, height, columns, rows);
    const cellHeight = (height - gap * (rows - 1)) / rows;
    const cells = Array.from({ length: rows }, (_, row) => {
      const across = photosInRow(row, rows, columns, photos.length);
      return Array<number>(across).fill((width - gap * (across - 1)) / across / cellHeight);
    }).flat().sort((one, other) => one - other);
    return ratios.map((ratio, i) => {
      const height = 1 - ratio / cells[i]!;
      return height > MOST_LOST_FOR_FULL_ROWS ? height * HEIGHT_WEIGHT : Math.max(height, 1 - cells[i]! / ratio);
    }).sort((one, other) => other - one);
  };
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
