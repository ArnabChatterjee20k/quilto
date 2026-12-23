/** Width and height of the square each thumbnail gets in the atlas. */
export const SLOT_SIZE = 128;
/** Every WebGL2 device supports textures of 2048, 256 array layers and 16 textures per shader. One is for sharper copies. */
export const LAYER_SIZE = 1024;
export const MAX_CHUNKS = 15;
/** 128 px down to 1 px. */
export const MIP_LEVELS = 8;

const SLOTS_PER_ROW = LAYER_SIZE / SLOT_SIZE;

/** Bytes of one layer with its mipmaps. */
export const LAYER_BYTES = Array.from({ length: MIP_LEVELS }, (_, level) => (LAYER_SIZE >> level) ** 2 * 4)
  .reduce((total, bytes) => total + bytes, 0);
/** Bytes of one slot's pixels with its mipmaps. */
export const SLOT_BYTES = LAYER_BYTES / SLOTS_PER_ROW ** 2;

/** One thumbnail's place. A chunk is one array texture; x and y are pixels in its layer. */
export interface Slot {
  readonly chunk: number;
  readonly layer: number;
  readonly x: number;
  readonly y: number;
}

/** Layers for the next chunk: at least 256 thumbnails, then a quarter more each time. 15 chunks hold over 12,000. */
export function nextChunkLayers(chunkLayers: readonly number[]): number {
  const total = chunkLayers.reduce((sum, layers) => sum + layers, 0);
  return Math.max(4, Math.ceil(total / 4));
}

/** The slots of a new chunk, last one first so that `pop` hands them out in order. */
export function slotsInChunk(chunk: number, layers: number): Slot[] {
  return Array.from({ length: layers * SLOTS_PER_ROW ** 2 }, (_, i) => ({
    chunk,
    layer: Math.floor(i / SLOTS_PER_ROW ** 2),
    x: (i % SLOTS_PER_ROW) * SLOT_SIZE,
    y: (Math.floor(i / SLOTS_PER_ROW) % SLOTS_PER_ROW) * SLOT_SIZE,
  })).reverse();
}

/**
 * The part of a photo's lost height that comes off the top. The rest comes off the bottom, because heads are usually
 * in the upper part. The sides lose the same on both.
 */
export const TOP_LOSS = 1 / 3;

/** The part of a photo (x, y, width, height) that fills a cell without stretching. */
export function coverCrop(
  photoWidth: number, photoHeight: number, cellWidth: number, cellHeight: number,
): [number, number, number, number] {
  const width = Math.min(photoWidth, photoHeight * cellWidth / cellHeight);
  const height = Math.min(photoHeight, photoWidth * cellHeight / cellWidth);
  return [(photoWidth - width) / 2, (photoHeight - height) * TOP_LOSS, width, height];
}

/**
 * Writes a whole slot, all mipmap levels one after another, as premultiplied RGBA.
 * The photo's right and bottom edges are repeated to fill the square, so no level mixes in anything else.
 */
export function writeSlotPixels(straight: Uint8ClampedArray, width: number, height: number, slot: Uint8Array): void {
  let to = 0;
  for (let y = 0; y < SLOT_SIZE; y++) {
    const row = Math.min(y, height - 1) * width;
    for (let x = 0; x < SLOT_SIZE; x++, to += 4) {
      const from = (row + Math.min(x, width - 1)) * 4;
      const alpha = straight[from + 3]!;
      slot[to] = (straight[from]! * alpha + 127) / 255;
      slot[to + 1] = (straight[from + 1]! * alpha + 127) / 255;
      slot[to + 2] = (straight[from + 2]! * alpha + 127) / 255;
      slot[to + 3] = alpha;
    }
  }
  let from = 0;
  for (let size = SLOT_SIZE; size > 1; size /= 2) {
    const stride = size * 4;
    for (let y = 0; y < size; y += 2, from += stride) {
      for (let x = 0; x < size; x += 2, from += 4) {
        for (let channel = 0; channel < 4; channel++, from++, to++) {
          slot[to] = (slot[from]! + slot[from + 4]! + slot[from + stride]! + slot[from + stride + 4]! + 2) >> 2;
        }
      }
    }
  }
}
