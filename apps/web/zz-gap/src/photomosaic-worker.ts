import { averageColor, cellColors, coverCrop, matchPhotomosaic } from "@quilto/engine";
import type { CanvasSize, PhotomosaicGrid, Thumbnail } from "@quilto/engine";
import type { PhotoShape } from "./photo-shape.ts";
import { SHRINKING } from "./picture-shrinking.ts";

/** Left, top, width and height of the part of a photo that shows, in its pixels. */
export type ShownPart = readonly [number, number, number, number];

export interface PhotomosaicRequest {
  /** In the order in which the answer counts them. */
  readonly photoIds: readonly string[];
  /** Those that the worker doesn't have yet. It lets go of the ones that a request doesn't name. */
  readonly newSamples: ReadonlyMap<string, Thumbnail>;
  /** The photo that the others form. `size` is the upright original's. */
  readonly formed: { readonly photoId: string; readonly file: File; readonly size: PhotoShape; readonly shown: ShownPart };
  readonly grid: PhotomosaicGrid;
  /** Only the shape counts. */
  readonly area: CanvasSize;
  /** By the photo's place in `photoIds`. */
  readonly lockedCells: ReadonlyMap<number, number>;
  readonly seed: number;
  /** For `matchPhotomosaic`. */
  readonly alike: readonly (ReadonlySet<number> | undefined)[];
  /** For `matchPhotomosaic`. */
  readonly clearCells: ReadonlySet<number>;
  /** For `matchPhotomosaic`, to change as little as possible. */
  readonly before: Int32Array | undefined;
}

/** Colors are sRGB from 0 to 1, three numbers each. */
export interface PhotomosaicAnswer {
  /** The place in `photoIds` of the photo in each cell. */
  readonly cells: Int32Array;
  readonly photoColors: Float32Array;
  readonly cellColors: Float32Array;
}

/** Longest side of the copy that the cells are compared with. Each cell needs a few pixels of it. */
const FORMED_SIZE = 640;
const ONE_CELL = { columns: 1, rows: 1 };

const samples = new Map<string, Thumbnail>();
/** The last one, because a Shuffle or another photo needs it again. */
let formedCopy: { readonly file: File; readonly copy: Thumbnail } | undefined;

/** Answers with a `PhotomosaicAnswer`, or `null` when it failed. */
addEventListener("message", async ({ data }: MessageEvent<PhotomosaicRequest>) => {
  for (const [id, sample] of data.newSamples) samples.set(id, sample);
  const named = new Set(data.photoIds);
  for (const id of samples.keys()) if (!named.has(id)) samples.delete(id);
  try {
    const answer = answerTo(data, await copyOf(data.formed));
    postMessage(answer, { transfer: [answer.cells.buffer, answer.photoColors.buffer, answer.cellColors.buffer] });
  } catch (error) { // An error here doesn't reach the page by itself.
    console.warn("The photomosaic can’t be made:", error);
    postMessage(null);
  }
});

function answerTo({ photoIds, formed, grid, area, lockedCells, seed, before, alike, clearCells }: PhotomosaicRequest, copy: Thumbnail | undefined) {
  const [cellWidth, cellHeight] = [area.width / grid.columns, area.height / grid.rows];
  const looks = photoIds.map((id) => colorsIn(samples.get(id), ({ width, height }) => coverCrop(width, height, cellWidth, cellHeight, undefined, "rectangle"), ONE_CELL));
  const photos = new Float32Array(looks.length * (looks[0]?.length ?? 0));
  looks.forEach((colors, i) => photos.set(colors, i * colors.length));
  const ofCells = colorsIn(copy, ({ width, height }) => {
    const [left, top, across, down] = formed.shown;
    const [x, y] = [width / formed.size.width, height / formed.size.height];
    return [left * x, top * y, across * x, down * y];
  }, grid);
  return {
    cells: matchPhotomosaic({ ...grid, cells: ofCells, photos, lockedCells, seed, alike, clearCells, ...(before && { before }) }) as Int32Array<ArrayBuffer>,
    photoColors: averages(photos, photoIds.length), cellColors: averages(ofCells, grid.columns * grid.rows),
  };
}

/** Grey for a photo that can't be read. */
function colorsIn(picture: Thumbnail | undefined, partOf: (picture: Thumbnail) => ShownPart, grid: PhotomosaicGrid): Float32Array {
  const shown = picture ?? { width: 1, height: 1, pixels: new Uint8ClampedArray([128, 128, 128, 255]) };
  return cellColors(shown, partOf(shown), grid);
}

function averages(colors: Float32Array, count: number): Float32Array<ArrayBuffer> {
  const all = new Float32Array(count * 3);
  for (let at = 0; at < count; at++) all.set(averageColor(colors, at), at * 3);
  return all;
}

async function copyOf({ photoId, file, size }: PhotomosaicRequest["formed"]): Promise<Thumbnail | undefined> {
  if (formedCopy?.file === file) return formedCopy.copy;
  const original = await createImageBitmap(file).catch(() => undefined); // Its small copy has to do then, as for one whose original is missing.
  if (!original) return samples.get(photoId);
  const scale = Math.min(1, FORMED_SIZE / Math.max(size.width, size.height));
  const [width, height] = [size.width, size.height].map((side) => Math.max(1, Math.round(side * scale))) as [number, number];
  const context = new OffscreenCanvas(width, height).getContext("2d", { willReadFrequently: true })!;
  context.imageSmoothingQuality = SHRINKING;
  context.drawImage(original, 0, 0, width, height);
  original.close();
  const copy = { width, height, pixels: context.getImageData(0, 0, width, height).data };
  formedCopy = { file, copy };
  return copy;
}
