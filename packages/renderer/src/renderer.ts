import type { Background, Collage, Placements, View } from "@quilto/engine";
import { createBackgroundDrawing, isOpaque, pictureIdOf, type BackgroundPicture } from "./background-drawing.ts";
import { buildProgram } from "./program.ts";
import { FRAGMENT_SHADER, VERTEX_SHADER } from "./shaders.ts";
import {
  copyToMake, isSharpEnough, squareFor, LARGEST_TEXTURE_SIZE, photosNeedingMore, placeInTexture, shareTexture, SHARPER_MIP_LEVELS,
  type PhotoSize, type SharperCopy, type ShownPhoto, type Square,
} from "./sharper-copies.ts";
import { turnOf } from "./turn.ts";
import {
  coverCrop, LAYER_BYTES, LAYER_SIZE, MAX_CHUNKS, MIP_LEVELS, nextChunkLayers, SLOT_BYTES, SLOT_SIZE, slotsInChunk,
  writeSlotPixels, type Slot,
} from "./thumbnail-atlas.ts";

/** Longest side of a thumbnail, in pixels. 1,000 of these take about 90 MB of GPU memory. */
export const THUMBNAIL_SIZE = SLOT_SIZE;

export interface RendererStats {
  readonly drawCalls: number;
  readonly thumbnailCount: number;
  readonly sharperCopyCount: number;
  /** Thumbnails, sharper copies and the background's picture. */
  readonly textureBytes: number;
  /** Main-thread time of the last draw, in ms. Not GPU time. */
  readonly drawMs: number;
  /** The GPU name the browser reports, to tell software rendering apart. */
  readonly gpuName: string;
}

export interface Renderer {
  /**
   * Copies an upright thumbnail (aspect ratio kept, longest side at most THUMBNAIL_SIZE) to the GPU.
   * The caller still owns the bitmap and closes it. Replaces an earlier thumbnail for the same photo.
   * `photoSize` is the upright original's size. A photo without it never gets a sharper copy.
   */
  setThumbnail(photoId: string, thumbnail: ImageBitmap, photoSize?: PhotoSize): void;
  /** Frees the photo's space for reuse. */
  removeThumbnail(photoId: string): void;
  /**
   * `photoIds[i]` is drawn at `placements` index i, later photos on top. Photos without a thumbnail draw as a placeholder.
   * `angles[i]` turns it around its center, in clockwise degrees. The placement is where it is before turning.
   */
  setCollage(collage: Collage, photoIds: readonly string[], placements: Placements, angles?: Float32Array): void;
  /**
   * Changes only the background of the last `setCollage`. The photos are not touched, so it can follow a slider.
   * Pass it to the next `setCollage` as well.
   */
  setBackground(background: Collage["background"]): void;
  /**
   * Call it before reading the picture of the current image or photo background, and give the number along with the
   * picture. Only the latest request counts. It ends when that photo's thumbnail is removed or replaced, so a picture
   * that was read before can't bring the old photo back.
   */
  requestBackgroundPicture(): number;
  /**
   * The pixels for the current image or photo background. Returns whether they were taken: not when the request has
   * ended or the background shows another picture. One request can give several, such as a small one first. The caller
   * still owns the bitmap and closes it. Until a picture arrives, the background's color shows. Undefined frees it and
   * ends the request. Removing or replacing that photo's thumbnail also frees it, and so does a lost context: request
   * it again then.
   */
  setBackgroundPicture(picture: BackgroundPicture | undefined): boolean;
  setView(view: View): void;
  /**
   * The sharper copies missing at the current view, the largest first. Lets go of the ones no longer needed.
   * Call it when the view, size and layout have been still for a moment, not on every frame. The answer replaces the
   * previous one. A copy that is still being made and still good enough keeps its `request` number.
   * Once all have arrived, call it again until it returns nothing: making room can remove a smaller copy.
   * It keeps asking for a photo that never arrives, so skip photos that could not be decoded, also when repeating.
   */
  updateSharperCopies(): readonly SharperCopy[];
  /**
   * Copies a bitmap made as `copy` asks to the GPU, one per frame at most. Make it by drawing the part onto an
   * OffscreenCanvas with high smoothing quality: cropping and shrinking in one createImageBitmap call skips pixels in
   * Chromium. The caller still owns the bitmap and closes it. Ignored unless it is the latest
   * request for its photo and not done yet. Draw afterwards.
   */
  setSharperCopy(copy: SharperCopy, bitmap: ImageBitmap): void;
  /** CSS size and device pixel ratio of the canvas element. */
  resize(width: number, height: number, pixelRatio: number): void;
  /** Draws now. The caller decides when, once per animation frame at most. */
  draw(): void;
  /**
   * The top left `width` by `height` device pixels of what `draw` just drew. It arrives when the GPU has got that far, so
   * nothing waits for it. Call it right after `draw`. Undefined when the context is lost or the area doesn't fit the element.
   */
  readDrawing(width: number, height: number): Promise<ImageData | undefined>;
  readonly stats: RendererStats;
  dispose(): void;
}

interface Thumbnail {
  readonly slot: Slot;
  readonly width: number;
  readonly height: number;
  /** Kept to refill the GPU after a lost context, at most 64 KB. */
  readonly pixels: Uint8ClampedArray;
  readonly photoSize: PhotoSize | undefined;
}

/** A sharper copy on the GPU, in the top left of its square. */
interface PlacedCopy extends Square {
  readonly copy: SharperCopy;
}

/** The crop, the sharper copy and the turn of one photo. */
const FLOATS_PER_CROP = 16;
const SHARPER_UNIT = MAX_CHUNKS;
/** The photo shader may use 16 units, but every WebGL2 device has 32 for different shaders. */
const BACKGROUND_UNIT = SHARPER_UNIT + 1;
/** In CSS pixels. */
const CHECK_SIZE = 8;

/**
 * Throws when WebGL2 is unavailable. Restores itself after a lost context, calling `onRestored` so the caller can redraw.
 * When GPU memory runs out, further photos stay placeholders and are missing from `thumbnailCount`.
 * `showsCheckerboard` draws one wherever the background lets something through. Leave it out for an export.
 */
export function createRenderer(
  element: HTMLCanvasElement, options: { onRestored(): void; readonly showsCheckerboard?: boolean },
): Renderer {
  const gl = element.getContext("webgl2", {
    antialias: false, depth: false, stencil: false, powerPreference: "high-performance",
  });
  if (!gl) throw new Error("WebGL2 is unavailable");

  const pixelReader = new OffscreenCanvas(SLOT_SIZE, SLOT_SIZE).getContext("2d", { willReadFrequently: true })!;
  const slotPixels = new Uint8Array(SLOT_BYTES);
  const thumbnails = new Map<string, Thumbnail>();
  const freeSlots: Slot[] = [];
  const chunkLayers: number[] = [];
  let chunkLimit = MAX_CHUNKS;

  let collage: Collage | undefined;
  let background: Background = { kind: "transparent" };
  /** The background picture asked for last. Undefined once it has ended. */
  let requestedPicture: { readonly request: number; readonly photoId: string | undefined } | undefined;
  let pictureRequestCount = 0;
  let photoIds: readonly string[] = [];
  let placements: Placements = new Float32Array();
  let angles: Float32Array | undefined;
  let view: View = { scale: 1, offsetX: 0, offsetY: 0 };
  let pixelRatio = 1;
  let placementsChanged = false;
  let cropsChanged = false;
  let drawCalls = 0;
  let drawMs = 0;
  let disposed = false;

  let resources = createResources(gl);
  let backgroundDrawing = createBackgroundDrawing(gl, BACKGROUND_UNIT);
  let chunkTextures: WebGLTexture[] = [];

  /** 0 until the first update: the limit is unknown while the context is lost. */
  let sharperTextureSize = 0;
  const sharperCopies = new Map<string, PlacedCopy>();
  /** Side of the square each photo may have, from the last `updateSharperCopies`. */
  let sharperSides: ReadonlyMap<string, number> = new Map();
  /** What the last `updateSharperCopies` asked for and has not arrived. */
  const requestedCopies = new Map<string, SharperCopy>();
  let requestCount = 0;
  let sharper: SharperTexture | undefined;
  let hasRoomForSharper = true;

  /** The photo is gone or looks different now. */
  function dropBackgroundPhoto(photoId: string): void {
    if (requestedPicture?.photoId === photoId) requestedPicture = undefined;
    backgroundDrawing.releasePictureOf("photo", photoId);
  }

  function releaseSharperTexture(): void {
    sharperCopies.clear();
    requestedCopies.clear();
    sharperSides = new Map();
    if (!sharper) return;
    gl!.deleteTexture(sharper.texture);
    gl!.deleteFramebuffer(sharper.from);
    gl!.deleteFramebuffer(sharper.to);
    sharper = undefined;
  }

  function createSharperTexture(): SharperTexture | undefined {
    const texture = gl!.createTexture();
    gl!.activeTexture(gl!.TEXTURE0 + SHARPER_UNIT);
    gl!.bindTexture(gl!.TEXTURE_2D, texture);
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_MIN_FILTER, gl!.LINEAR_MIPMAP_LINEAR);
    gl!.texStorage2D(gl!.TEXTURE_2D, SHARPER_MIP_LEVELS, gl!.RGBA8, sharperTextureSize, sharperTextureSize);
    if (gl!.getError() === gl!.OUT_OF_MEMORY) {
      gl!.deleteTexture(texture);
      hasRoomForSharper = false;
      return undefined;
    }
    return { texture, from: gl!.createFramebuffer(), to: gl!.createFramebuffer() };
  }

  /** Copies a square's pixels from one mipmap level to another, averaging when the target is smaller. */
  function copyLevel(
    { texture, from, to }: SharperTexture, square: Square, fromLevel: number, toLevel: number, width: number, height: number,
  ): void {
    for (const [target, framebuffer, level] of [[gl!.READ_FRAMEBUFFER, from, fromLevel], [gl!.DRAW_FRAMEBUFFER, to, toLevel]] as const) {
      gl!.bindFramebuffer(target, framebuffer);
      gl!.framebufferTexture2D(target, gl!.COLOR_ATTACHMENT0, gl!.TEXTURE_2D, texture, level);
    }
    const x = square.x >> fromLevel, y = square.y >> fromLevel, toX = square.x >> toLevel, toY = square.y >> toLevel;
    const smallerBy = Math.max(0, toLevel - fromLevel);
    gl!.blitFramebuffer(
      x, y, x + width, y + height, toX, toY, toX + (width >> smallerBy), toY + (height >> smallerBy), gl!.COLOR_BUFFER_BIT, gl!.LINEAR);
  }

  function makeSharperMipmaps(target: SharperTexture, square: Square, width: number, height: number): void {
    gl!.disable(gl!.SCISSOR_TEST); // it would limit the copies too
    for (let level = 1; level < SHARPER_MIP_LEVELS; level++) {
      copyLevel(target, square, level - 1, level, width >> (level - 1), height >> (level - 1));
    }
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, null);
  }

  /** Moves a smaller mipmap level to the top of the square, so the copy takes less room without a new decode. */
  function shrinkSharperCopy(photoId: string, placed: PlacedCopy, side: number): boolean {
    const { copy } = placed;
    const level = Math.log2(placed.side / side);
    const copyWidth = copy.copyWidth >> level, copyHeight = copy.copyHeight >> level;
    if (level >= SHARPER_MIP_LEVELS || copyWidth << level !== copy.copyWidth || copyHeight << level !== copy.copyHeight) return false;
    gl!.disable(gl!.SCISSOR_TEST);
    copyLevel(sharper!, placed, level, 0, copyWidth, copyHeight);
    const smaller = { ...placed, copy: { ...copy, copyWidth, copyHeight }, side };
    makeSharperMipmaps(sharper!, smaller, copyWidth, copyHeight);
    sharperCopies.set(photoId, smaller);
    return true;
  }

  /** Chunk i stays bound to texture unit i. Growing adds a chunk and never moves existing thumbnails. */
  function addChunkTexture(chunk: number, layers: number): void {
    const texture = gl!.createTexture();
    chunkTextures[chunk] = texture;
    gl!.activeTexture(gl!.TEXTURE0 + chunk);
    gl!.bindTexture(gl!.TEXTURE_2D_ARRAY, texture);
    gl!.texParameteri(gl!.TEXTURE_2D_ARRAY, gl!.TEXTURE_MIN_FILTER, gl!.LINEAR_MIPMAP_LINEAR);
    gl!.texStorage3D(gl!.TEXTURE_2D_ARRAY, MIP_LEVELS, gl!.RGBA8, LAYER_SIZE, LAYER_SIZE, layers);
  }

  function takeSlot(): Slot | undefined {
    if (freeSlots.length === 0 && chunkLayers.length < chunkLimit) {
      const chunk = chunkLayers.length;
      const layers = nextChunkLayers(chunkLayers);
      addChunkTexture(chunk, layers);
      if (gl!.getError() === gl!.OUT_OF_MEMORY) {
        gl!.deleteTexture(chunkTextures.pop()!);
        chunkLimit = chunk;
        return undefined;
      }
      chunkLayers.push(layers);
      freeSlots.push(...slotsInChunk(chunk, layers));
    }
    return freeSlots.pop();
  }

  function uploadThumbnail({ slot, width, height, pixels }: Thumbnail): void {
    writeSlotPixels(pixels, width, height, slotPixels);
    gl!.activeTexture(gl!.TEXTURE0 + slot.chunk);
    let offset = 0;
    for (let level = 0; level < MIP_LEVELS; level++) {
      const size = SLOT_SIZE >> level;
      gl!.texSubImage3D(gl!.TEXTURE_2D_ARRAY, level, slot.x >> level, slot.y >> level, slot.layer, size, size, 1,
        gl!.RGBA, gl!.UNSIGNED_BYTE, slotPixels, offset);
      offset += size * size * 4;
    }
  }

  function uploadPlacements(): void {
    gl!.bindBuffer(gl!.ARRAY_BUFFER, resources.placementBuffer);
    gl!.bufferData(gl!.ARRAY_BUFFER, placements, gl!.DYNAMIC_DRAW);
    placementsChanged = false;
  }

  function uploadCrops(): void {
    const crops = new Float32Array(photoIds.length * FLOATS_PER_CROP);
    photoIds.forEach((photoId, i) => {
      crops.set(turnOf(angles?.[i]), i * FLOATS_PER_CROP + 14);
      const thumbnail = thumbnails.get(photoId);
      if (!thumbnail) {
        crops[i * FLOATS_PER_CROP + 4] = -1; // no chunk: placeholder
        return;
      }
      const { slot, width, height } = thumbnail;
      // The original's size, because a wide panorama's thumbnail is rounded to a slightly different shape.
      const photo = thumbnail.photoSize ?? thumbnail;
      const [x, y, cropWidth, cropHeight] = coverCrop(photo.width, photo.height, placements[i * 4 + 2]!, placements[i * 4 + 3]!);
      const scaleX = width / photo.width, scaleY = height / photo.height;
      crops.set([
        slot.x + x * scaleX, slot.y + y * scaleY, cropWidth * scaleX, cropHeight * scaleY, slot.chunk, slot.layer,
      ], i * FLOATS_PER_CROP);
      const placed = sharperCopies.get(photoId);
      if (!placed) return;
      const { copy } = placed;
      crops.set([
        (copy.x - x) / cropWidth, (copy.y - y) / cropHeight, copy.width / cropWidth, copy.height / cropHeight,
        placed.x, placed.y, copy.copyWidth, copy.copyHeight,
      ], i * FLOATS_PER_CROP + 6);
    });
    gl!.bindBuffer(gl!.ARRAY_BUFFER, resources.cropBuffer);
    gl!.bufferData(gl!.ARRAY_BUFFER, crops, gl!.DYNAMIC_DRAW);
    cropsChanged = false;
  }

  function onContextLost(event: Event): void {
    event.preventDefault(); // allows the browser to restore it
  }

  function onContextRestored(): void {
    resources = createResources(gl!);
    backgroundDrawing = createBackgroundDrawing(gl!, BACKGROUND_UNIT);
    chunkTextures = [];
    chunkLayers.forEach((layers, chunk) => addChunkTexture(chunk, layers));
    thumbnails.forEach(uploadThumbnail);
    // Sharper copies are asked for again instead of keeping their pixels.
    sharper = undefined;
    releaseSharperTexture();
    placementsChanged = cropsChanged = true;
    options.onRestored();
  }

  element.addEventListener("webglcontextlost", onContextLost);
  element.addEventListener("webglcontextrestored", onContextRestored);

  const gpuNameParameter = gl.getExtension("WEBGL_debug_renderer_info")?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER;
  const gpuName = String(gl.getParameter(gpuNameParameter));

  return {
    setThumbnail(photoId, bitmap, photoSize) {
      if (disposed) return; // a decode can finish late
      const shrink = Math.min(1, SLOT_SIZE / Math.max(bitmap.width, bitmap.height));
      const width = Math.max(1, Math.round(bitmap.width * shrink));
      const height = Math.max(1, Math.round(bitmap.height * shrink));
      pixelReader.clearRect(0, 0, SLOT_SIZE, SLOT_SIZE);
      pixelReader.drawImage(bitmap, 0, 0, width, height);
      const pixels = pixelReader.getImageData(0, 0, width, height).data;
      if (thumbnails.has(photoId)) dropBackgroundPhoto(photoId);
      const slot = thumbnails.get(photoId)?.slot ?? takeSlot();
      if (!slot) return;
      const thumbnail = { slot, width, height, pixels, photoSize };
      thumbnails.set(photoId, thumbnail);
      sharperCopies.delete(photoId);
      requestedCopies.delete(photoId);
      uploadThumbnail(thumbnail);
      cropsChanged = true;
    },

    removeThumbnail(photoId) {
      dropBackgroundPhoto(photoId);
      const thumbnail = thumbnails.get(photoId);
      if (!thumbnail) return;
      thumbnails.delete(photoId);
      sharperCopies.delete(photoId);
      requestedCopies.delete(photoId);
      freeSlots.push(thumbnail.slot);
      cropsChanged = true;
    },

    setCollage(nextCollage, nextPhotoIds, nextPlacements, nextAngles) {
      if (disposed) return;
      collage = nextCollage;
      background = asBackground(nextCollage.background);
      photoIds = nextPhotoIds;
      placements = nextPlacements;
      angles = nextAngles;
      placementsChanged = cropsChanged = true;
    },

    setBackground(nextBackground) {
      background = asBackground(nextBackground);
    },

    requestBackgroundPicture() {
      const request = ++pictureRequestCount;
      requestedPicture = { request, photoId: background.kind === "photo" ? background.photoId : undefined };
      return request;
    },

    setBackgroundPicture(picture) {
      if (!picture) requestedPicture = undefined;
      if (disposed || gl.isContextLost()) return false;
      if (picture && (picture.request !== requestedPicture?.request || picture.kind !== background.kind
        || picture.id !== pictureIdOf(background))) return false;
      backgroundDrawing.setPicture(picture);
      return true;
    },

    setView(nextView) {
      view = nextView;
    },

    updateSharperCopies() {
      if (disposed || gl.isContextLost()) return [];
      sharperTextureSize ||= Math.min(LARGEST_TEXTURE_SIZE, Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)));
      const shown = collage && hasRoomForSharper
        ? photosNeedingMore(collage, photoIds, placements, view, pixelRatio, element, (photoId) => thumbnails.get(photoId)?.photoSize, angles)
        : new Map<string, ShownPhoto>();
      const sides = shareTexture(shown, sharperTextureSize);
      let freeArea = [...sides.values()].reduce((area, side) => area - side * side, sharperTextureSize ** 2);
      for (const [photoId, placed] of sharperCopies) {
        const side = sides.get(photoId);
        if (side === undefined) {
          // Photos off screen keep theirs until the room is needed, so panning back is sharp at once.
          if (shown.get(photoId)?.visibleArea !== 0) sharperCopies.delete(photoId);
        } else if (placed.side > side) {
          const extraArea = placed.side ** 2 - side ** 2;
          if (extraArea <= freeArea) {
            sides.set(photoId, placed.side);
            freeArea -= extraArea;
          } else if (!shrinkSharperCopy(photoId, placed, side)) sharperCopies.delete(photoId);
        }
      }
      cropsChanged = true;
      if (sharperCopies.size === 0 && sides.size === 0) releaseSharperTexture();
      else sharper ??= createSharperTexture();
      if (!sharper) return [];
      sharperSides = sides;
      const underway = new Map(requestedCopies);
      requestedCopies.clear();
      for (const [photoId, side] of sides) {
        const photo = shown.get(photoId)!;
        const placed = sharperCopies.get(photoId);
        if (placed && isSharpEnough(placed.copy, photo, side)) continue;
        const earlier = underway.get(photoId);
        const isGoodEnough = earlier && squareFor(earlier) <= side && isSharpEnough(earlier, photo, side);
        requestedCopies.set(photoId, isGoodEnough ? earlier : copyToMake(++requestCount, photoId, photo, side));
      }
      return [...requestedCopies.values()]
        .sort((a, b) => b.copyWidth * b.copyHeight - a.copyWidth * a.copyHeight);
    },

    setSharperCopy(copy, bitmap) {
      const { photoId, copyWidth, copyHeight } = copy;
      if (disposed || gl.isContextLost()) return;
      if (bitmap.width !== copyWidth || bitmap.height !== copyHeight) {
        throw new Error(`The sharper copy is ${bitmap.width} x ${bitmap.height}, expected ${copyWidth} x ${copyHeight}`);
      }
      if (!sharper || requestedCopies.get(photoId)?.request !== copy.request) return;
      requestedCopies.delete(photoId);
      const side = squareFor(copy);
      const place = placeInTexture(side, sharperTextureSize, sharperCopies.values(), ({ copy: other, side: otherSide }) => {
        // The one being replaced and those outside the screen go first. One on screen as large as this stays.
        if (other.photoId === photoId || !sharperSides.has(other.photoId)) return 1;
        return otherSide < side ? otherSide ** 2 : Infinity;
      });
      if (!place) return;
      for (const { copy: other } of place.inTheWay) sharperCopies.delete(other.photoId);
      const square = { x: place.x, y: place.y, side };
      gl.activeTexture(gl.TEXTURE0 + SHARPER_UNIT);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, square.x, square.y, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
      makeSharperMipmaps(sharper, square, copyWidth, copyHeight);
      sharperCopies.set(photoId, { copy, ...square });
      cropsChanged = true;
    },

    resize(width, height, nextPixelRatio) {
      if (disposed) return;
      pixelRatio = nextPixelRatio;
      const widthPx = Math.max(1, Math.round(width * pixelRatio));
      const heightPx = Math.max(1, Math.round(height * pixelRatio));
      // Setting either one clears the element, even to the same value.
      if (element.width !== widthPx) element.width = widthPx;
      if (element.height !== heightPx) element.height = heightPx;
    },

    draw() {
      if (disposed) return;
      const startedAt = performance.now();
      drawCalls = 0;
      if (collage) backgroundDrawing.prepare(background, collage.canvas);
      gl.viewport(0, 0, element.width, element.height);
      gl.disable(gl.SCISSOR_TEST);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (collage) {
        const scale = view.scale * pixelRatio;
        const offsetX = view.offsetX * pixelRatio;
        const offsetY = view.offsetY * pixelRatio;
        const right = offsetX + collage.canvas.width * scale;
        const bottom = offsetY + collage.canvas.height * scale;
        const checkerPx = options.showsCheckerboard && !isOpaque(background) ? Math.round(CHECK_SIZE * pixelRatio) : 0;
        const isSolid = checkerPx > 0 || isOpaque(background);
        gl.enable(gl.SCISSOR_TEST);
        // A plain color is a clear limited to the canvas, fainter in pixels the canvas covers only partly.
        const isPlain = background.kind === "solid" && background.grain <= 0 && checkerPx === 0;
        if (background.kind === "solid" && isPlain) {
          const [red, green, blue, opacity] = background.color;
          for (const row of pixelSpans(offsetY, bottom)) {
            for (const column of pixelSpans(offsetX, right)) {
              const alpha = opacity * row.covered * column.covered;
              gl.scissor(column.start, element.height - row.end, column.end - column.start, row.end - row.start);
              gl.clearColor(red * alpha, green * alpha, blue * alpha, alpha);
              gl.clear(gl.COLOR_BUFFER_BIT);
            }
          }
        }
        // Crops everything else to the canvas.
        const left = Math.floor(offsetX);
        const lowest = Math.ceil(bottom);
        gl.scissor(left, element.height - lowest, Math.ceil(right) - left, lowest - Math.floor(offsetY));
        if (!isPlain) {
          backgroundDrawing.draw(background, collage.canvas, { scale, offsetX, offsetY }, element.height, checkerPx);
          drawCalls++;
        }

        const photoCount = Math.min(photoIds.length, placements.length / 4);
        if (photoCount > 0) {
          if (placementsChanged) uploadPlacements();
          if (cropsChanged) uploadCrops();
          const { program, uniforms, vertexArray } = resources;
          gl.useProgram(program);
          gl.bindVertexArray(vertexArray);
          gl.uniform2f(uniforms.elementPx, element.width, element.height);
          gl.uniform3f(uniforms.viewPx, scale, offsetX, offsetY);
          gl.uniform2f(uniforms.canvasSize, collage.canvas.width, collage.canvas.height);
          gl.uniform1f(uniforms.cornerRadius, collage.cornerRadius);
          // Two antialiased edges that touch would let the background through as a thin line.
          gl.uniform1i(uniforms.softEdges, collage.gap > 0 ? 1 : 0);
          gl.enable(gl.BLEND);
          // On a solid background the alpha already drawn is how much of each pixel the canvas covers. Photos take it
          // over, so no background shows beside them. Otherwise they fade themselves.
          gl.uniform1i(uniforms.fadeAtCanvasEdge, isSolid ? 0 : 1);
          if (isSolid) gl.blendFuncSeparate(gl.DST_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
          else gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
          gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, photoCount);
          drawCalls++;
        }
      }
      drawMs = performance.now() - startedAt;
    },

    async readDrawing(width, height) {
      if (disposed || gl.isContextLost() || width > element.width || height > element.height) return undefined;
      const buffer = gl.createBuffer();
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
      gl.bufferData(gl.PIXEL_PACK_BUFFER, width * height * 4, gl.STREAM_READ);
      gl.readPixels(0, element.height - height, width, height, gl.RGBA, gl.UNSIGNED_BYTE, 0);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      const done = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)!;
      gl.flush();
      // Neither object is known any more once the context was lost, even if it has come back.
      while (gl.isSync(done) && gl.clientWaitSync(done, 0, 0) === gl.TIMEOUT_EXPIRED) await new Promise((resolve) => setTimeout(resolve, 4));
      if (!gl.isSync(done)) return undefined;
      const bottomUp = new Uint8Array(width * height * 4);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, bottomUp);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      gl.deleteBuffer(buffer);
      gl.deleteSync(done);
      return uprightImage(bottomUp, width, height);
    },

    get stats() {
      return {
        drawCalls,
        thumbnailCount: thumbnails.size,
        sharperCopyCount: sharperCopies.size,
        textureBytes: chunkLayers.reduce((total, layers) => total + layers * LAYER_BYTES, 0) + backgroundDrawing.textureBytes + (sharper ? sharperBytes(sharperTextureSize) : 0),
        drawMs,
        gpuName,
      };
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      element.removeEventListener("webglcontextlost", onContextLost);
      element.removeEventListener("webglcontextrestored", onContextRestored);
      chunkTextures.forEach((texture) => gl.deleteTexture(texture));
      releaseSharperTexture();
      backgroundDrawing.dispose();
      gl.deleteBuffer(resources.placementBuffer);
      gl.deleteBuffer(resources.cropBuffer);
      gl.deleteVertexArray(resources.vertexArray);
      gl.deleteProgram(resources.program);
      thumbnails.clear();
      freeSlots.length = chunkLayers.length = chunkTextures.length = 0;
      collage = undefined;
      photoIds = [];
      placements = new Float32Array();
      angles = undefined;
    },
  };
}

function asBackground(background: Collage["background"]): Background {
  return "kind" in background ? background : { kind: "solid", color: background, grain: 0 };
}

/** From the GPU's order, the bottom row first with premultiplied colors. */
function uprightImage(bottomUp: Uint8Array, width: number, height: number): ImageData {
  const image = new ImageData(width, height);
  for (let row = 0; row < height; row++) image.data.set(bottomUp.subarray((height - 1 - row) * width * 4, (height - row) * width * 4), row * width * 4);
  for (let i = 0; i < image.data.length; i += 4) {
    const alpha = image.data[i + 3]!;
    if (alpha === 0 || alpha === 255) continue;
    for (let channel = i; channel < i + 3; channel++) image.data[channel] = (image.data[channel]! * 255) / alpha;
  }
  return image;
}

/** The texture all sharper copies share, and what is needed to make its mipmaps. */
interface SharperTexture {
  readonly texture: WebGLTexture;
  readonly from: WebGLFramebuffer;
  readonly to: WebGLFramebuffer;
}

function sharperBytes(textureSize: number): number {
  let bytes = 0;
  for (let level = 0; level < SHARPER_MIP_LEVELS; level++) bytes += (textureSize >> level) ** 2 * 4;
  return bytes;
}

interface PixelSpan {
  readonly start: number;
  readonly end: number;
  /** How much of each pixel is covered, 0 to 1. */
  readonly covered: number;
}

/** The whole pixels between two positions, and the partly covered ones at both ends. */
function pixelSpans(from: number, to: number): PixelSpan[] {
  const first = Math.floor(from);
  const last = Math.ceil(to) - 1;
  if (last <= first) return [{ start: first, end: first + 1, covered: Math.max(0, to - from) }];
  return [
    { start: first, end: first + 1, covered: first + 1 - from },
    { start: first + 1, end: last, covered: 1 },
    { start: last, end: last + 1, covered: to - last },
  ];
}

/** Everything on the GPU except the thumbnails. */
function createResources(gl: WebGL2RenderingContext) {
  const program = buildProgram(gl, VERTEX_SHADER, FRAGMENT_SHADER);
  const uniforms = {
    elementPx: gl.getUniformLocation(program, "elementPx"),
    viewPx: gl.getUniformLocation(program, "viewPx"),
    canvasSize: gl.getUniformLocation(program, "canvasSize"),
    cornerRadius: gl.getUniformLocation(program, "cornerRadius"),
    softEdges: gl.getUniformLocation(program, "softEdges"),
    fadeAtCanvasEdge: gl.getUniformLocation(program, "fadeAtCanvasEdge"),
  };
  gl.useProgram(program);
  gl.uniform1iv(gl.getUniformLocation(program, "chunks"), Array.from({ length: MAX_CHUNKS }, (_, i) => i));
  gl.uniform1i(gl.getUniformLocation(program, "sharperCopies"), SHARPER_UNIT);

  const vertexArray = gl.createVertexArray();
  gl.bindVertexArray(vertexArray);
  const perPhotoAttribute = (location: number, size: number, strideFloats: number, offsetFloats: number) => {
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, size, gl.FLOAT, false, strideFloats * 4, offsetFloats * 4);
    gl.vertexAttribDivisor(location, 1);
  };
  const placementBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, placementBuffer);
  perPhotoAttribute(0, 4, 4, 0);
  const cropBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, cropBuffer);
  perPhotoAttribute(1, 4, FLOATS_PER_CROP, 0);
  perPhotoAttribute(2, 2, FLOATS_PER_CROP, 4);
  perPhotoAttribute(3, 4, FLOATS_PER_CROP, 6);
  perPhotoAttribute(4, 4, FLOATS_PER_CROP, 10);
  perPhotoAttribute(5, 2, FLOATS_PER_CROP, 14);

  return { program, uniforms, vertexArray, placementBuffer, cropBuffer };
}
