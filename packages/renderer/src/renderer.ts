import {
  adjustmentAmounts, cornerRadiusOf, drawnPhotoStyle, effectOf, figuresOf, FLOATS_PER_TINT, frameMaterial, grainLevels, magnetOf, outlineOf, paperArea, photoArea, photoInTile, photoShadow, SOFT_SIDE, softCopyOf, speckSize, stackLevels, stripUnder, tileCornerRadiusOf, wholeCanvas,
  type Background, type CanvasSize, type Collage, type Point, type Figure, type Outline, type PatternOnTop, type PhotoAdjustments, type PhotoCrop, type PhotoMatch, type PhotoEffect, type PhotoStyle, type Placements, type SurfaceBackground, type SurfaceName, type Thumbnail, type View, type DistanceMap,
} from "@quilto/engine";
import { createFinishedBackground } from "./finished-background.ts";
import { createPatternDrawing, type PatternDrawing } from "./pattern-drawing.ts";
import { createBackgroundDrawing, isOpaque, pictureIdOf, type BackgroundDrawing, type BackgroundPicture, type CanvasPlace } from "./background-drawing.ts";
import { createBitmapUpload } from "./bitmap-upload.ts";
import { EFFECT_KINDS, SOFT_COLUMNS } from "./photo-effects.ts";
import { createTexture, premultiplied, startProgram, type WarmUp } from "./program.ts";
import { FRAME_SHAPES, fragmentShader, SHAPE_PART, vertexShader, VERTICES } from "./shaders.ts";
import type { ShaderParts } from "./shaders.ts";
import {
  copyToMake, isSharpEnough, squareFor, LARGEST_TEXTURE_SIZE, photosNeedingMore, placeInTexture, shareTexture, SHARPER_MIP_LEVELS,
  type PhotoSize, type SharperCopy, type ShownPhoto, type Square,
} from "./sharper-copies.ts";
import type { DrawSheet } from "./surface-drawing.ts";
import type { SurfaceSheet } from "./surface-painting.ts";
import { turnOf } from "./turn.ts";
import {
  coverCrop, LAYER_BYTES, LAYER_SIZE, MAX_CHUNKS, MIP_LEVELS, nextChunkLayers, SLOT_BYTES, SLOT_SIZE, slotsInChunk, SMALLEST_CHUNK_LAYERS,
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
  /** The pixels kept of a finished background, for the frames in which only photos change. */
  readonly finishedBackgroundBytes: number;
  /** Main-thread time of the last draw, in ms. Not GPU time. */
  readonly drawMs: number;
  /** The GPU name the browser reports, to tell software rendering apart. */
  readonly gpuName: string;
}

/** So many times larger, around a point of the canvas that stays where it is. */
export interface Closer {
  readonly zoom: number;
  readonly fixed: Point;
}

export interface Renderer {
  /**
   * Copies an upright thumbnail (aspect ratio kept, longest side at most THUMBNAIL_SIZE) to the GPU.
   * The caller still owns the bitmap and closes it. Replaces an earlier thumbnail for the same photo.
   * `photoSize` is the upright original's size. A photo without it never gets a sharper copy.
   * `sample` is a very small copy whose pixels can be read, for the glow around what is bright. Without it a photo has none.
   * Returns false when there is no GPU memory left for it. Then the photo stays a placeholder until it is given again,
   * which can work once others were removed.
   */
  setThumbnail(photoId: string, thumbnail: ImageBitmap, photoSize?: PhotoSize, sample?: Thumbnail): boolean;
  /** Frees the photo's space for reuse, and gives GPU memory back when a whole part of it is empty. */
  removeThumbnail(photoId: string): void;
  /**
   * `photoIds[i]` is drawn at `placements` index i, later photos on top. Photos without a thumbnail draw as a placeholder.
   * `angles[i]` turns it around its center, in clockwise degrees. The placement is where it is before turning.
   * `crops[i]` is that photo's `crop`, and `adjustments[i]` its own `adjustments`. Changing these or the collage's needs no
   * new thumbnail, so this can follow a drag or a slider.
   * `tints` are those of `TilePlacements`. They come before the adjustments.
   * `matches[i]` brings that photo closer to others, on top of its colors.
   * `whole` shows one photo beyond its tile and the canvas, for choosing its crop.
   */
  setCollage(
    collage: Collage, photoIds: readonly string[], placements: Placements, angles?: Float32Array,
    crops?: readonly (PhotoCrop | undefined)[], whole?: WholePhoto, adjustments?: readonly (PhotoAdjustments | undefined)[], tints?: Float32Array, matches?: readonly (PhotoMatch | undefined)[],
  ): void;
  /**
   * Changes only the background of the last `setCollage`. The photos are not touched, so it can follow a slider.
   * Pass it to the next `setCollage` as well.
   */
  setBackground(background: Collage["background"], patternOnTop?: PatternOnTop): void;
  /** Builds what the collage's pattern needs, or this one. Until then it isn't drawn: `onPatternReady` says when it is. A pattern whose drawings are missing stays out. */
  preparePattern(patternOnTop?: PatternOnTop): Promise<void>;
  /** Call it when `givePatternDrawings` brought what was missing. */
  redrawPattern(): void;
  /**
   * Call it before reading the picture of an image or photo background, and give the number along with the picture. Only
   * the latest request counts. It ends for each photo whose thumbnail is removed or replaced, so a picture that was read
   * before can't bring the old photo back.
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
  /** Of the collage's own canvas. A frame and the background around it are outside of that. */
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
   * Gets ready for sharper copies, without holding anything up. The graphics compile a part when the first one arrives.
   */
  prepareSharperCopies(): Promise<void>;
  /**
   * Copies a bitmap made as `copy` asks to the GPU, one per frame at most. Make it by drawing the part onto an
   * OffscreenCanvas in ordinary memory with high smoothing quality, and handing that over: cropping and shrinking in one
   * createImageBitmap call skips pixels in Chromium. The caller still owns the bitmap and closes it. Ignored unless it is
   * the latest request for its photo and not done yet. Draw afterwards.
   *
   * All of a large one at once would hold up the page. Returns whether there is more of it: call it again with the same,
   * in the next frame. Until all is in, the photo looks as before.
   */
  setSharperCopy(copy: SharperCopy, bitmap: ImageBitmap): boolean;
  /** CSS size and device pixel ratio of the canvas element. */
  resize(width: number, height: number, pixelRatio: number): void;
  /**
   * Gets ready for changed colors of the photos without holding anything up. The graphics compile that part when it is
   * first used, which can take a second. Call it when the controls for the colors come in sight. Again does nothing.
   */
  prepareAdjustments(): Promise<void>;
  /** The same for effects such as light and dust. */
  prepareEffects(): Promise<void>;
  /** The same for shadows and frames. */
  prepareStyles(): Promise<void>;
  /** Builds the faster one for shadows alone. Until then that for styles draws them. */
  prepareShadows(): Promise<void>;
  /** The same for photos in a shape, also with the colors and effects that were used so far. */
  prepareShapes(): Promise<void>;
  /** Whether that has something to do since colors or effects were used. */
  readonly isShapeDue: boolean;
  /** The same for the tints of a photomosaic. */
  prepareTints(): Promise<void>;
  /** The same for blurred background pictures. That takes several programs, with a moment for others after each. */
  prepareBlur(): Promise<void>;
  /** The same for a background that is more than one color, but not for a glow. */
  prepareBackgrounds(): Promise<void>;
  /** The same for one surface. Rejects when that part of the program can't be loaded. */
  prepareSurface(surface: SurfaceName): Promise<void>;
  /** A finished drawing of this surface, which is used from then on, however close it comes. So a file only gets one with enough pixels. Throws when the graphics have no room for it. */
  giveSurface(sheet: SurfaceSheet, background: SurfaceBackground, canvas: CanvasSize): void;
  /** The same for a background with two colors that glow out of a calm area. */
  prepareGlow(): Promise<void>;
  /** The element shows everything that was given, so drawing would change nothing. With software graphics each drawing can hold up the page. */
  readonly isUpToDate: boolean;
  /**
   * Draws now. The caller decides when, once per animation frame at most. With `isRead`, somebody reads the element right after,
   * so it never leaves the picture from before there, see `onShapeReady`, nor a background that is only moved, see `onRest`.
   */
  draw(isRead?: boolean): void;
  /**
   * A small picture of another collage, `width` by `height` device pixels, with the thumbnails that are here. Neither the
   * element nor what it shows next changes. What the graphics have to build for it is built first, on its own. The picture arrives when the GPU has got that far, so nothing waits for it.
   * Undefined when the context is lost. With `closer`, only a part of it is seen.
   */
  drawApart(
    width: number, height: number, collage: Collage, photoIds: readonly string[], placements: Placements, angles?: Float32Array,
    crops?: readonly (PhotoCrop | undefined)[], adjustments?: readonly (PhotoAdjustments | undefined)[], tints?: Float32Array, matches?: readonly (PhotoMatch | undefined)[],
    closer?: Closer,
  ): Promise<ImageData | undefined>;
  /**
   * For a saved picture, whose photos are drawn from their originals by other code. Draws everything that lies directly
   * under the photos of one level of `stackLevels`: on level 0 the background, and on each level its shadows and frames.
   * The rest is left clear. So start with level 0, and on each level lay this over the picture and then the level's
   * photos, each in its `photoArea`. No thumbnails are needed. With `size`, only so much from the top left is needed: a surface takes long for each pixel.
   */
  drawUnderPhotos(level: number, size?: CanvasSize): void;
  readonly stats: RendererStats;
  dispose(): void;
}

/** The whole of one photo, drawn over all others. Its shadow and frame stay at its tile and lie on top. */
export interface WholePhoto {
  /** Of the photo in `photoIds`. */
  readonly index: number;
  /** x, y, width and height before turning, from `wholePhotoPlacement`. */
  readonly placement: readonly [number, number, number, number];
}

/** One thing to draw. `whole` is a photo without its style, as large as all of it is. */
interface Instance {
  readonly photo: number;
  readonly part: "shadow" | "tile" | "whole";
}

interface PlacedThumbnail {
  readonly slot: Slot;
  readonly width: number;
  readonly height: number;
  readonly photoSize: PhotoSize | undefined;
  readonly isSeeThrough: boolean;
  readonly sample: Thumbnail | undefined;
}

/** Where the soft copy of a photo is. Many share a slot. */
interface PlacedSoftCopy {
  readonly shared: SharedSlot;
  readonly index: number;
}

interface SharedSlot {
  readonly slot: Slot;
  readonly free: number[];
}

/** One texture with room for many thumbnails. */
interface Chunk {
  readonly texture: WebGLTexture;
  readonly layers: number;
  readonly freeSlots: Slot[];
}

/** A sharper copy on the GPU, in the top left of its square. */
interface PlacedCopy extends Square {
  readonly copy: SharperCopy;
}

/** The crop, the sharper copy and the turn of one photo. */
const FLOATS_PER_CROP = 16;
/** Where the photo is in its tile, its shadow and the radius of its corners. */
const FLOATS_PER_STYLING = 7;
/** Those of `AdjustmentAmounts`. */
const FLOATS_PER_ADJUSTMENT = 16;
/** Packed: see `packedEffect`. */
const FLOATS_PER_EFFECT = 4;
/** Multiplied by 1, and nothing added. */
const NO_TINT = [1, 1, 1, 0, 0, 0];
const SHARPER_UNIT = MAX_CHUNKS;
const SHAPE_UNIT = SHARPER_UNIT + 1;
/** Pixels of a sharper copy uploaded in one go: 4 MB. */
const LARGEST_PART = 2 ** 20;
/** Every pixel of these is calculated from many shapes or colors. All others are about as quick to draw as to copy. */
const COSTLY_BACKGROUNDS: ReadonlySet<Background["kind"]> = new Set(["mesh", "pattern", "glow"]);
/** Longer than between two steps of a wheel. */
const REST_MS = 200;
/** The photo shader may use 16 units, but every WebGL2 device has 32 for different shaders. */
const BACKGROUND_UNIT = SHAPE_UNIT + 1;
const PATTERN_UNIT = BACKGROUND_UNIT + 5;
/** In CSS pixels. */
const CHECK_SIZE = 8;

/**
 * Throws when WebGL2 is unavailable. After a lost context it has no thumbnails, no sharper copies and no background picture:
 * `onRestored` runs when the caller can give them again and draw. The collage, the view and everything else stay.
 * `showsCheckerboard` draws one wherever the background lets something through. Leave it out for an export.
 */
export function createRenderer(
  element: HTMLCanvasElement | OffscreenCanvas, options: {
    onRestored(): void; onPatternReady?(): void; readonly showsCheckerboard?: boolean;
    /**
     * Called when drawing again would show a surface behind the photos better. With it, a surface is there within a moment and gets
     * good over the next ones. Without it, as for a file, each drawing waits until it is as good as it can be, after `prepareSurface`.
     */
    onImproved?(): void;
    /** Goes with `onImproved`. Draws surfaces elsewhere, with `createSheetDrawing`, so that the page never waits for one. */
    readonly drawSheet?: DrawSheet;
    /** With it, the picture from before stays when photos go into a shape before the program for that is built, and this is called once it is. Without it, that drawing waits. */
    onShapeReady?(): void;
    /** With it, a costly background is moved and stretched while the view moves, and this is called once it rests and can be drawn sharp. */
    onRest?(): void;
    /** So that nothing is built for photos until there are some. */
    readonly startsWithoutPhotos?: boolean;
  },
): Renderer {
  const gl = (element as HTMLCanvasElement).getContext("webgl2", {
    antialias: false, depth: false, stencil: false, powerPreference: "high-performance",
  });
  if (!gl) throw new Error("WebGL2 is unavailable");

  const pixelReader = new OffscreenCanvas(SLOT_SIZE, SLOT_SIZE).getContext("2d", { willReadFrequently: true })!;
  const slotPixels = new Uint8Array(SLOT_BYTES);
  const thumbnails = new Map<string, PlacedThumbnail>();
  /** The one at index i stays bound to texture unit i. */
  let chunks: (Chunk | undefined)[] = [];
  /** No further chunk fits, so there is no need to try with every photo. */
  let isFull = false;
  /** The outline of the word that photos form, when a font drew it. */
  let shapeMap: { readonly map: DistanceMap; readonly texture: WebGLTexture } | undefined;
  const softCopies = new Map<string, PlacedSoftCopy>();
  let softSlots: SharedSlot[] = [];

  let collage: Collage | undefined;
  let background: Background = { kind: "transparent" };
  let patternOnTop: PatternOnTop | undefined;
  let patternDrawing = createPatternDrawing(gl, PATTERN_UNIT);
  /** One after the other. */
  let patternPreparation: Promise<void> | undefined;
  /** The background picture asked for last. Undefined once it has ended. */
  let requestedPicture: {
    readonly request: number;
    /** They were removed or replaced since. */
    readonly gonePhotoIds: Set<string>;
  } | undefined;
  let pictureRequestCount = 0;
  let outline: Outline = "rectangle";
  let figures: readonly Figure[] | undefined;
  let cornerRadius = 0;
  let tileCornerRadius = 0;
  let photoIds: readonly string[] = [];
  let placements: Placements = new Float32Array();
  let angles: Float32Array | undefined;
  let photoCrops: readonly (PhotoCrop | undefined)[] | undefined;
  let whole: WholePhoto | undefined;
  let photoStyle: PhotoStyle = {};
  /** Undefined when no photo is adjusted. */
  let adjustments: Float32Array | undefined;
  /** The same for effects. */
  let effects: readonly (PhotoEffect | undefined)[] | undefined;
  let tints: Float32Array | undefined;
  /** The size of each photo without its frame, at the places of `placements`. */
  let photoPlacements: Placements = placements;
  /** Set while only what lies under the photos of this level is drawn. */
  let levelToDraw: number | undefined;
  /** Of the element, from its top left corner, when the rest isn't needed. */
  let neededSize: CanvasSize | undefined;
  /** What the buffers hold. A whole photo comes after these, then its own shadow and tile if it has a style. */
  let tileInstanceCount = 0;
  let instanceCount = 0;
  let uploadedLevel: number | undefined;
  let uploadedFor: readonly Resources[] = [];
  let view: View = { scale: 1, offsetX: 0, offsetY: 0 };
  let pixelRatio = 1;
  let placementsChanged = false;
  let cropsChanged = false;
  let isUpToDate = false;
  let drawCalls = 0;
  let drawMs = 0;
  /** What is drawn to, when it isn't the element. */
  let apart: { readonly framebuffer: WebGLFramebuffer; readonly width: number; readonly height: number } | undefined;
  let disposed = false;
  /** Whether the element still shows photos, so that they can stay while something is built. */
  let showsPhotos = false;
  let waitingFor: PhotoProgram | undefined;

  /** Each is built when it is first drawn. */
  let resources = new Map<PhotoProgram, Resources>();
  /** For each instance in the buffers. */
  let isShadowAt: readonly boolean[] = [];
  if (!options.startsWithoutPhotos) {
    resources.set("plain", createResources(gl, "plain"));
    warmUp(gl, resources.get("plain")!);
  }
  /** Linked ahead of time by `prepare`, until something is drawn with it. */
  const started = new Map<PhotoProgram, StartedProgram>();
  const preparations = new Map<PhotoProgram, Promise<void>>();
  let blurPreparation: Promise<void> | undefined;
  let glowPreparation: Promise<void> | undefined;
  let backgroundPreparation: Promise<void> | undefined;
  let backgroundDrawing = startBackgroundDrawing();
  let finishedBackground = createFinishedBackground(gl);
  /** What the element shows a little beside its place or too soft, because the view moved. */
  let movedKey: string | undefined;
  let isRestDue = false;
  let restTimer: ReturnType<typeof setTimeout> | undefined;
  /** Goes up whenever the background's picture is another one, or gone. */
  let backgroundPictureCount = 0;
  const uploadBitmap = createBitmapUpload(gl);

  /** 0 until the first update: the limit is unknown while the context is lost. */
  let sharperTextureSize = 0;
  const sharperCopies = new Map<string, PlacedCopy>();
  /** Side of the square each photo may have, from the last `updateSharperCopies`. */
  let sharperSides: ReadonlyMap<string, number> = new Map();
  /** What the last `updateSharperCopies` asked for and has not arrived. */
  const requestedCopies = new Map<string, SharperCopy>();
  let requestCount = 0;
  /** How often the graphics were given something to do that takes them a while. */
  let askedCount = 0;
  let sharper: SharperTexture | undefined;
  /** The large copy whose parts are being uploaded, in a texture of its own. */
  let incoming: { readonly request: number; readonly texture: WebGLTexture; readonly width: number; readonly height: number; rowsIn: number; lastPart: WebGLSync } | undefined;
  let hasRoomForSharper = true;

  /** The photo is gone or looks different now. */
  function dropBackgroundPhoto(photoId: string): void {
    requestedPicture?.gonePhotoIds.add(photoId);
    if (backgroundDrawing.releasePictureOf("photo", photoId)) backgroundPictureCount++;
    isUpToDate = false;
  }

  function releaseSharperTexture(): void {
    sharperCopies.clear();
    requestedCopies.clear();
    sharperSides = new Map();
    releaseIncoming();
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

  /** Tells when the graphics have done all that they were asked for so far. */
  function startBackgroundDrawing(): BackgroundDrawing {
    const { onImproved } = options;
    return createBackgroundDrawing(gl!, BACKGROUND_UNIT, { linked, finished }, onImproved && (() => {
      isUpToDate = false;
      onImproved();
    }), options.drawSheet);
  }

  function fence(): WebGLSync {
    const sync = gl!.fenceSync(gl!.SYNC_GPU_COMMANDS_COMPLETE, 0)!;
    gl!.flush();
    return sync;
  }

  function releaseIncoming(): void {
    if (!incoming) return;
    gl!.deleteTexture(incoming.texture);
    gl!.deleteSync(incoming.lastPart);
    incoming = undefined;
  }

  /**
   * Uploads the next rows of a large copy once the graphics are done with the ones before, which it never waits for.
   * Returns whether all are in, or undefined when there is no memory for a second texture.
   */
  function uploadPart({ request }: SharperCopy, bitmap: ImageBitmap, mayBeSeeThrough: boolean): boolean | undefined {
    const { width, height } = bitmap;
    if (incoming?.request !== request) {
      releaseIncoming();
      const texture = gl!.createTexture();
      gl!.activeTexture(gl!.TEXTURE0 + SHARPER_UNIT);
      gl!.bindTexture(gl!.TEXTURE_2D, texture);
      gl!.texStorage2D(gl!.TEXTURE_2D, 1, gl!.RGBA8, width, height);
      incoming = { request, texture, width, height, rowsIn: 0, lastPart: fence() };
    } else {
      if (gl!.clientWaitSync(incoming.lastPart, 0, 0) === gl!.TIMEOUT_EXPIRED) return false;
      if (incoming.rowsIn === height) return true;
      if (incoming.rowsIn === 0 && gl!.getError() === gl!.OUT_OF_MEMORY) {
        releaseIncoming();
        return undefined;
      }
      gl!.activeTexture(gl!.TEXTURE0 + SHARPER_UNIT);
      gl!.bindTexture(gl!.TEXTURE_2D, incoming.texture);
      const rows = Math.min(Math.floor(LARGEST_PART / width), height - incoming.rowsIn);
      uploadBitmap(bitmap, mayBeSeeThrough, 0, incoming.rowsIn, { top: incoming.rowsIn, rows });
      incoming.rowsIn += rows;
      gl!.deleteSync(incoming.lastPart);
      incoming.lastPart = fence();
    }
    gl!.bindTexture(gl!.TEXTURE_2D, sharper!.texture);
    return false;
  }

  function moveIncomingTo({ x, y }: Square): void {
    const { texture, width, height } = incoming!;
    gl!.disable(gl!.SCISSOR_TEST);
    for (const [target, framebuffer, from] of [[gl!.READ_FRAMEBUFFER, sharper!.from, texture], [gl!.DRAW_FRAMEBUFFER, sharper!.to, sharper!.texture]] as const) {
      gl!.bindFramebuffer(target, framebuffer);
      gl!.framebufferTexture2D(target, gl!.COLOR_ATTACHMENT0, gl!.TEXTURE_2D, from, 0);
    }
    gl!.blitFramebuffer(0, 0, width, height, x, y, x + width, y + height, gl!.COLOR_BUFFER_BIT, gl!.NEAREST);
    releaseIncoming();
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

  /** Makes mipmaps once, in a texture of its own. */
  async function prepareCopies(): Promise<void> {
    if (disposed || gl!.isContextLost()) return;
    const texture = gl!.createTexture();
    gl!.activeTexture(gl!.TEXTURE0 + SHARPER_UNIT);
    const before = gl!.getParameter(gl!.TEXTURE_BINDING_2D) as WebGLTexture | null;
    gl!.bindTexture(gl!.TEXTURE_2D, texture);
    const size = 2 ** (SHARPER_MIP_LEVELS - 1);
    gl!.texStorage2D(gl!.TEXTURE_2D, SHARPER_MIP_LEVELS, gl!.RGBA8, size, size);
    const target = { texture, from: gl!.createFramebuffer(), to: gl!.createFramebuffer() };
    makeSharperMipmaps(target, { x: 0, y: 0, side: size }, size, size);
    gl!.deleteFramebuffer(target.from);
    gl!.deleteFramebuffer(target.to);
    gl!.deleteTexture(texture);
    gl!.bindTexture(gl!.TEXTURE_2D, before);
    await finished();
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

  /** Undefined when the GPU has no memory for it. */
  function createChunk(unit: number, layers: number): Chunk | undefined {
    const texture = gl!.createTexture();
    gl!.activeTexture(gl!.TEXTURE0 + unit);
    gl!.bindTexture(gl!.TEXTURE_2D_ARRAY, texture);
    gl!.texParameteri(gl!.TEXTURE_2D_ARRAY, gl!.TEXTURE_MIN_FILTER, gl!.LINEAR_MIPMAP_LINEAR);
    gl!.texStorage3D(gl!.TEXTURE_2D_ARRAY, MIP_LEVELS, gl!.RGBA8, LAYER_SIZE, LAYER_SIZE, layers);
    if (gl!.getError() !== gl!.OUT_OF_MEMORY) return { texture, layers, freeSlots: slotsInChunk(unit, layers) };
    gl!.deleteTexture(texture);
    return undefined;
  }

  /** The first chunk with room gives it, so that the later ones get empty. Growing adds a chunk and never moves thumbnails. */
  function takeSlot(): Slot | undefined {
    const withRoom = chunks.find((chunk) => chunk !== undefined && chunk.freeSlots.length > 0);
    if (withRoom) return withRoom.freeSlots.pop();
    const unit = Array.from({ length: MAX_CHUNKS }, (_, i) => chunks[i]).indexOf(undefined);
    if (isFull || unit < 0) return undefined;
    let layers = nextChunkLayers(chunkLayers());
    let chunk = createChunk(unit, layers);
    while (!chunk && layers > SMALLEST_CHUNK_LAYERS) chunk = createChunk(unit, (layers = Math.max(SMALLEST_CHUNK_LAYERS, layers >> 1)));
    chunks[unit] = chunk;
    isFull = !chunk;
    return chunk?.freeSlots.pop();
  }

  function giveBack(slot: Slot): void {
    const { texture, layers, freeSlots } = chunks[slot.chunk]!;
    freeSlots.push(slot);
    if (freeSlots.length * SLOT_BYTES < layers * LAYER_BYTES) return;
    gl!.deleteTexture(texture);
    chunks[slot.chunk] = undefined;
    isFull = false;
    hasRoomForSharper = true;
  }

  function chunkLayers(): number[] {
    return chunks.flatMap((chunk) => chunk?.layers ?? []);
  }

  /** Where the shader finds the soft copy of a photo, which is made when it is first needed. Undefined when there is none, or no room. */
  function softCopyFor(photoId: string): PlacedSoftCopy | undefined {
    const known = softCopies.get(photoId), sample = thumbnails.get(photoId)?.sample;
    if (known || !sample) return known;
    let shared = softSlots.find(({ free }) => free.length > 0);
    if (!shared) {
      const slot = takeSlot();
      if (!slot) return undefined;
      softSlots.push((shared = { slot, free: Array.from({ length: SOFT_COLUMNS ** 2 }, (_, i) => i) }));
    }
    const { slot } = shared, placed = { shared, index: shared.free.pop()! };
    gl!.activeTexture(gl!.TEXTURE0 + slot.chunk);
    gl!.texSubImage3D(gl!.TEXTURE_2D_ARRAY, 0, slot.x + (placed.index % SOFT_COLUMNS) * SOFT_SIDE, slot.y + Math.floor(placed.index / SOFT_COLUMNS) * SOFT_SIDE, slot.layer, SOFT_SIDE, SOFT_SIDE, 1,
      gl!.RGBA, gl!.UNSIGNED_BYTE, softCopyOf(sample));
    softCopies.set(photoId, placed);
    return placed;
  }

  function dropSoftCopy(photoId: string): void {
    const placed = softCopies.get(photoId);
    if (!placed) return;
    softCopies.delete(photoId);
    const { slot, free } = placed.shared;
    free.push(placed.index);
    if (free.length < SOFT_COLUMNS ** 2) return;
    softSlots.splice(softSlots.indexOf(placed.shared), 1);
    giveBack(slot);
  }

  /** What the shader's `readEffect` takes apart again. Each fits in a 32-bit float without loss. */
  function packedEffect({ kind, strength, seed, tones }: PhotoEffect, photoId: string): readonly [number, number, number, number] {
    const what = (EFFECT_KINDS.indexOf(kind) + 1) | (seed << 4) | (Math.round(strength * 255) << 16), placed = kind === "glow" ? softCopyFor(photoId) : undefined;
    const [deep, middle, soft] = tones?.map(([red, green, blue]) => (Math.round(red * 255) << 16) | (Math.round(green * 255) << 8) | Math.round(blue * 255)) ?? [];
    if (!placed) return [what, (kind !== "glow" && deep) || 0, kind === "glow" ? -1 : soft ?? -1, middle ?? -1];
    const { width, height } = thumbnails.get(photoId)!, { slot } = placed.shared;
    return [what, (width - 1) | ((height - 1) << 7) | (placed.index << 14), (slot.x / SLOT_SIZE) | ((slot.y / SLOT_SIZE) << 3) | (slot.layer << 6) | (slot.chunk << 18), middle ?? -1];
  }

  /** Returns whether it is see-through somewhere. */
  function uploadThumbnail(bitmap: ImageBitmap, slot: Slot, width: number, height: number): boolean {
    pixelReader.clearRect(0, 0, SLOT_SIZE, SLOT_SIZE);
    pixelReader.drawImage(bitmap, 0, 0, width, height);
    const pixels = pixelReader.getImageData(0, 0, width, height).data;
    writeSlotPixels(pixels, width, height, slotPixels);
    gl!.activeTexture(gl!.TEXTURE0 + slot.chunk);
    let offset = 0;
    for (let level = 0; level < MIP_LEVELS; level++) {
      const size = SLOT_SIZE >> level;
      gl!.texSubImage3D(gl!.TEXTURE_2D_ARRAY, level, slot.x >> level, slot.y >> level, slot.layer, size, size, 1,
        gl!.RGBA, gl!.UNSIGNED_BYTE, slotPixels, offset);
      offset += size * size * 4;
    }
    for (let i = 3; i < pixels.length; i += 4) if (pixels[i]! < 255) return true;
    return false;
  }

  /** The crop, sharper copy and turn of photo i. */
  function writeCrop(crops: Float32Array, at: number, i: number, tileWidth: number, tileHeight: number, crop: PhotoCrop | undefined): void {
    const photoId = photoIds[i]!;
    crops.set(turnOf(angles?.[i]), at + 14);
    const thumbnail = thumbnails.get(photoId);
    if (!thumbnail) {
      crops[at + 4] = -1; // no chunk: placeholder
      return;
    }
    const { slot, width, height } = thumbnail;
    // The original's size, because a wide panorama's thumbnail is rounded to a slightly different shape.
    const photo = thumbnail.photoSize ?? thumbnail;
    const [x, y, cropWidth, cropHeight] = coverCrop(photo.width, photo.height, tileWidth, tileHeight, crop, outline);
    const scaleX = width / photo.width, scaleY = height / photo.height;
    crops.set([
      slot.x + x * scaleX, slot.y + y * scaleY, cropWidth * scaleX, cropHeight * scaleY, slot.chunk, slot.layer,
    ], at);
    const placed = sharperCopies.get(photoId);
    if (!placed) return;
    const { copy } = placed;
    crops.set([
      (copy.x - x) / cropWidth, (copy.y - y) / cropHeight, copy.width / cropWidth, copy.height / cropHeight,
      placed.x, placed.y, copy.copyWidth, copy.copyHeight,
    ], at + 6);
  }

  function cropsOfPhotos(): Float32Array {
    const crops = new Float32Array(photoIds.length * FLOATS_PER_CROP);
    photoIds.forEach((_, i) => writeCrop(crops, i * FLOATS_PER_CROP, i, photoPlacements[i * 4 + 2]!, photoPlacements[i * 4 + 3]!, photoCrops?.[i]));
    return crops;
  }

  /** What shows of each photo, so that a sharper copy has all of it. */
  function placementsWithWhole(): Placements {
    if (!whole) return photoPlacements;
    const shown = Float32Array.from(photoPlacements);
    shown.set(whole.placement, whole.index * 4);
    return shown;
  }

  function upload(buffer: WebGLBuffer, values: Float32Array): void {
    gl!.bindBuffer(gl!.ARRAY_BUFFER, buffer);
    gl!.bufferData(gl!.ARRAY_BUFFER, values, gl!.DYNAMIC_DRAW);
  }

  /** The lowest first. Each level's shadows come before its photos, so all can be drawn at once. */
  function instancesToDraw(photoCount: number, hasStyle: boolean): Instance[] {
    const { shadow, frame } = photoStyle;
    const levels = shadow || levelToDraw !== undefined
      ? stackLevels(placements.subarray(0, photoCount * 4), angles, outline) : new Uint32Array(photoCount);
    const byLevel: number[][] = [];
    levels.forEach((level, i) => {
      if (i !== wholeIndex()) (byLevel[level] ??= []).push(i);
    });
    const drawsPhotos = levelToDraw === undefined || frame !== undefined;
    const instancesOf = (photos: readonly number[] = []): Instance[] => [
      ...(shadow ? photos.map((photo) => ({ photo, part: "shadow" as const })) : []),
      ...(drawsPhotos ? photos.map((photo) => ({ photo, part: "tile" as const })) : []),
    ];
    const instances = levelToDraw === undefined ? byLevel.flatMap(instancesOf) : instancesOf(byLevel[levelToDraw]);
    tileInstanceCount = instances.length;
    if (wholeIndex() === undefined) return instances;
    return [...instances, { photo: wholeIndex()!, part: "whole" }, ...(hasStyle ? instancesOf([wholeIndex()!]) : [])];
  }

  /** A saved picture has none. */
  function wholeIndex(): number | undefined {
    return levelToDraw === undefined ? whole?.index : undefined;
  }

  /** Where the photo in the tile of `whole` is, from the middle of that whole photo and along its sides, in device pixels: a vignette stays there. */
  function tileInWhole(scale: number): readonly [number, number, number, number] {
    const { index, placement } = whole!;
    const [x, y, width, height] = placements.subarray(index * 4, index * 4 + 4) as unknown as [number, number, number, number];
    const area = photoArea(width, height, cornerRadius, photoStyle.frame, outline, stripUnder(collage!, index));
    const angle = ((angles?.[index] ?? 0) * Math.PI) / 180, [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const [right, down] = [x + width / 2 - placement[0] - placement[2] / 2, y + height / 2 - placement[1] - placement[3] / 2];
    return [
      (right * cos + down * sin + area.x + area.width / 2 - width / 2) * scale, (down * cos - right * sin + area.y + area.height / 2 - height / 2) * scale,
      (area.width / 2) * scale, (area.height / 2) * scale,
    ];
  }

  function uploadInstances(all: readonly Resources[], instances: readonly Instance[]): void {
    const { shadow, frame } = photoStyle;
    const [adjustmentBuffer, tintBuffer, effectBuffer] = [all[0]!.adjustmentBuffer, all[0]!.tintBuffer, all[0]!.effectBuffer]; // A shadow has no colors.
    const hasStyling = all.some(({ stylingBuffer }) => stylingBuffer);
    isShadowAt = instances.map(({ part }) => part === "shadow");
    const tiles = new Float32Array(instances.length * 4);
    const crops = new Float32Array(instances.length * FLOATS_PER_CROP);
    const stylings = new Float32Array(instances.length * FLOATS_PER_STYLING);
    const adjusting = new Float32Array(adjustmentBuffer ? instances.length * FLOATS_PER_ADJUSTMENT : 0);
    const tinting = new Float32Array(tintBuffer ? instances.length * FLOATS_PER_TINT : 0);
    const effecting = new Float32Array(effectBuffer ? instances.length * FLOATS_PER_EFFECT : 0);
    const photoCropValues = cropsOfPhotos();
    instances.forEach(({ photo, part }, i) => {
      const tile = part === "whole" ? whole!.placement : placements.subarray(photo * 4, photo * 4 + 4);
      const [width, height] = [tile[2]!, tile[3]!];
      tiles.set(tile, i * 4);
      if (part === "whole") writeCrop(crops, i * FLOATS_PER_CROP, photo, width, height, undefined);
      else crops.set(photoCropValues.subarray(photo * FLOATS_PER_CROP, (photo + 1) * FLOATS_PER_CROP), i * FLOATS_PER_CROP);
      if (tintBuffer) tinting.set(tints?.subarray(photo * FLOATS_PER_TINT, (photo + 1) * FLOATS_PER_TINT) ?? NO_TINT, i * FLOATS_PER_TINT);
      if (adjustmentBuffer && adjustments) adjusting.set(adjustments.subarray(photo * FLOATS_PER_ADJUSTMENT, (photo + 1) * FLOATS_PER_ADJUSTMENT), i * FLOATS_PER_ADJUSTMENT);
      const effect = effectBuffer && part !== "shadow" && effects?.[photo];
      if (effect) effecting.set(packedEffect(effect, photoIds[photo]!), i * FLOATS_PER_EFFECT);
      if (!hasStyling) return;
      if (part === "shadow") {
        const { x, y, width: paperWidth, height: paperHeight, cutInto } = paperArea(width, height, frame, outline);
        const { deviation, distance } = photoShadow(width, height, shadow!);
        stylings.set([x, y, paperWidth, paperHeight, deviation, distance, cutInto], i * FLOATS_PER_STYLING);
        return;
      }
      const area = part === "whole"
        ? photoArea(width, height, outline === "rectangle" ? cornerRadius : 0, undefined, "rectangle") : photoArea(width, height, cornerRadius, frame, outline, stripUnder(collage!, photo));
      const magnet = frame?.kind === "magnet" ? magnetOf(frame, photoIds[photo]!, photoIds.length) : 0;
      stylings.set([area.x, area.y, area.width, area.height, -1, magnet, area.cornerRadius], i * FLOATS_PER_STYLING);
    });
    for (const { placementBuffer, cropBuffer, stylingBuffer } of all) {
      upload(placementBuffer, tiles);
      upload(cropBuffer, crops);
      if (stylingBuffer) upload(stylingBuffer, stylings);
    }
    if (adjustmentBuffer) upload(adjustmentBuffer, adjusting);
    if (tintBuffer) upload(tintBuffer, tinting);
    if (effectBuffer) upload(effectBuffer, effecting);
    instanceCount = instances.length;
  }

  /** Once nothing moves any more, the background is drawn as it should be. */
  function waitForRest(): void {
    clearTimeout(restTimer);
    isRestDue = false;
    restTimer = setTimeout(() => {
      if (disposed || movedKey === undefined) return;
      isRestDue = true;
      isUpToDate = false;
      options.onRest?.();
    }, REST_MS);
  }

  function draw(isRead = false): void {
    askedCount++;
    if (disposed || (!isRead && isWaitingForShape())) return;
    const startedAt = performance.now();
    drawCalls = 0;
    const { width: widthPx, height: heightPx } = apart ?? element;
    const place = { scale: view.scale * pixelRatio, offsetX: view.offsetX * pixelRatio, offsetY: view.offsetY * pixelRatio };
    // The background is also around a frame.
    const outer = collage && wholeCanvas(collage);
    const behind = { ...place, offsetX: place.offsetX - (collage?.within?.x ?? 0) * place.scale, offsetY: place.offsetY - (collage?.within?.y ?? 0) * place.scale };
    if (outer && !levelToDraw) backgroundDrawing.prepare(background, outer, behind, neededSize ?? { width: widthPx, height: heightPx }, apart !== undefined);
    if (apart) gl!.bindFramebuffer(gl!.FRAMEBUFFER, apart.framebuffer);
    gl!.viewport(0, 0, widthPx, heightPx);
    gl!.disable(gl!.SCISSOR_TEST);
    gl!.clearColor(0, 0, 0, 0);
    gl!.clear(gl!.COLOR_BUFFER_BIT);
    if (collage) {
      const { scale, offsetX, offsetY } = behind;
      const right = offsetX + outer!.width * scale;
      const bottom = offsetY + outer!.height * scale;
      const checkerPx = options.showsCheckerboard && !isOpaque(background) ? Math.round(CHECK_SIZE * pixelRatio) : 0;
      // Crops everything to the pixels the canvas touches. Those it covers only partly are drawn in full, then faded.
      const left = Math.floor(offsetX);
      const lowest = Math.ceil(bottom);
      const keepToCanvas = () => gl!.scissor(left, heightPx - lowest, Math.ceil(right) - left, lowest - Math.floor(offsetY));
      gl!.enable(gl!.SCISSOR_TEST);
      keepToCanvas();
      if (levelToDraw) {
        // The background is on level 0.
      } else {
        // One color is filled faster than it is copied.
        const plain = background.kind === "solid" && background.grain <= 0 && checkerPx === 0 ? background.color : undefined;
        // Everything it depends on.
        const look = apart || (plain && !patternOnTop) ? undefined
          : JSON.stringify([background, backgroundPictureCount, backgroundDrawing.surfaceCount, patternOnTop, outer, widthPx, heightPx, checkerPx]);
        const key = look && JSON.stringify([look, behind]);
        const isMissing = patternOnTop !== undefined && !patternDrawing.isReady(patternOnTop);
        const paint = (at: CanvasPlace) => {
          if (plain) {
            const [red, green, blue, opacity] = plain;
            gl!.clearColor(red * opacity, green * opacity, blue * opacity, opacity);
            gl!.clear(gl!.COLOR_BUFFER_BIT);
          } else {
            backgroundDrawing.draw(background, outer!, at, heightPx, checkerPx);
            drawCalls++;
          }
          // It goes with the background, so it is also around a frame.
          if (patternOnTop && !isMissing) {
            patternDrawing.draw(patternOnTop, outer!, at, heightPx);
            drawCalls++;
          }
        };
        const partAt = (at: CanvasPlace) => {
          const [x, y] = [Math.max(0, Math.floor(at.offsetX)), Math.max(0, heightPx - Math.ceil(at.offsetY + outer!.height * at.scale))];
          return { x, y, width: Math.min(widthPx, Math.ceil(at.offsetX + outer!.width * at.scale)) - x, height: Math.min(heightPx, heightPx - Math.floor(at.offsetY)) - y };
        };
        // The squares of the checkerboard stay where they are on the screen.
        const canMove = options.onRest !== undefined && !isMissing && checkerPx === 0 && (patternOnTop !== undefined || COSTLY_BACKGROUNDS.has(background.kind));
        if (key === undefined || look === undefined) {
          if (!apart) {
            finishedBackground.release();
            movedKey = undefined;
          }
          paint(behind);
        } else if (finishedBackground.show(key)) movedKey = undefined;
        else {
          const isAtRest = key === movedKey && isRestDue;
          if (canMove && !isRead && !isAtRest && finishedBackground.showMoved(look, behind, partAt, (at, { x, y, width, height }) => {
            gl!.scissor(x, y, width, height);
            paint(at);
          })) {
            // Photos may go on moving while the view rests.
            if (key !== movedKey) waitForRest();
            movedKey = key;
          } else {
            movedKey = undefined;
            keepToCanvas();
            paint(behind);
            if (!isMissing) finishedBackground.drawn(key, look, behind, partAt(behind), canMove);
          }
          keepToCanvas();
        }
        if (isMissing && !apart && patternDrawing.canPrepare(patternOnTop!)) void preparePattern(patternOnTop);
      }

      const photoCount = Math.min(photoIds.length, placements.length / 4);
      const used = photoCount > 0 ? preparePhotos(collage, photoCount, place) : undefined;
      if (used) {
        // Firefox on a Mac leaves out some shadows and frames with a scissor. So what hangs over is cleared afterwards.
        gl!.disable(gl!.SCISSOR_TEST);
        drawInstances(used, 0, tileInstanceCount);
        gl!.enable(gl!.SCISSOR_TEST);
        gl!.clearColor(0, 0, 0, 0);
        for (const [x, y, width, height] of around(left, heightPx - lowest, Math.ceil(right), heightPx - Math.floor(offsetY), widthPx, heightPx)) {
          gl!.scissor(x, y, width, height);
          gl!.clear(gl!.COLOR_BUFFER_BIT);
        }
      }

      // Fading the finished picture once, not each photo, keeps what is covered from showing through.
      for (const { at, covered } of partlyCovered(offsetX, right)) {
        gl!.scissor(at, 0, 1, heightPx);
        backgroundDrawing.fade(covered);
        drawCalls++;
      }
      for (const { at, covered } of partlyCovered(offsetY, bottom)) {
        gl!.scissor(0, heightPx - at - 1, widthPx, 1);
        backgroundDrawing.fade(covered);
        drawCalls++;
      }

      if (used && wholeIndex() !== undefined) {
        const { program, uniforms } = used.photos;
        gl!.useProgram(program);
        gl!.uniform1i(uniforms.showsOutside, 1);
        gl!.uniform1i(uniforms.hasFrame, 0);
        gl!.uniform1i(uniforms.frameShape, 0);
        gl!.uniform4f(uniforms.tileInWhole, ...tileInWhole(scale));
        // All of the photo is a rectangle, whatever its tile is.
        gl!.uniform1f(uniforms.hexagonReach, 0);
        if (outline !== "rectangle") gl!.uniform1f(uniforms.cornerRadius, 0);
        gl!.uniform1i(uniforms.shapeFigureCount, 0);
        gl!.disable(gl!.SCISSOR_TEST);
        drawInstances(used, tileInstanceCount, 1);
        gl!.uniform1i(uniforms.showsOutside, 0);
        gl!.uniform4f(uniforms.tileInWhole, 0, 0, 0, 0);
        gl!.uniform1f(uniforms.hexagonReach, hexagonReach());
        gl!.uniform1i(uniforms.shapeFigureCount, figures?.length ?? 0);
        gl!.uniform1f(uniforms.cornerRadius, tileCornerRadius);
        gl!.uniform1i(uniforms.hasFrame, photoStyle.frame ? 1 : 0);
        gl!.uniform1i(uniforms.frameShape, frameShape());
        gl!.enable(gl!.SCISSOR_TEST);
        keepToCanvas();
        drawInstances(used, tileInstanceCount + 1, instanceCount - tileInstanceCount - 1);
      }
    }
    drawMs = performance.now() - startedAt;
    if (apart || levelToDraw !== undefined) return;
    isUpToDate ||= !gl!.isContextLost();
    showsPhotos = photoIds.length > 0;
  }

  /** Has what is missing built beside the page. Whoever draws light on a clear background reads it from the element at once, so that one waits. */
  function isWaitingForShape(): boolean {
    if (!options.onShapeReady || apart || levelToDraw !== undefined || !figures || !showsPhotos || !isOpaque(background) || gl!.isContextLost()) return false;
    const kind = programNeeded();
    if (resources.has(kind)) return false;
    if (waitingFor === kind) return true;
    waitingFor = kind;
    void prepare(kind).catch(() => {}).then(() => {
      if (waitingFor !== kind) return;
      waitingFor = undefined;
      if (!resources.has(kind)) showsPhotos = false; // The next drawing builds it, or says why it can't.
      isUpToDate = false;
      options.onShapeReady!();
    });
    return true;
  }

  function resourcesFor(kind: PhotoProgram): Resources {
    let found = resources.get(kind);
    if (found) return found;
    found = createResources(gl!, kind, started.get(kind));
    started.delete(kind);
    resources.set(kind, found);
    return found;
  }

  /** One after the other. */
  async function prepareAll(kinds: readonly PhotoProgram[]): Promise<void> {
    for (const kind of kinds) await prepare(kind);
  }

  function prepare(kind: PhotoProgram): Promise<void> {
    if (disposed || gl!.isContextLost() || resources.has(kind)) return Promise.resolve();
    let preparation = preparations.get(kind);
    if (!preparation) {
      preparation = buildAhead(kind).finally(() => {
        if (preparations.get(kind) === preparation) preparations.delete(kind);
      });
      preparations.set(kind, preparation);
    }
    return preparation;
  }

  /** The programs that the next press may need because it puts photos with these colors into a shape or out of it. */
  function missingForShapes(): PhotoProgram[] {
    const pairs = [["adjusted", "adjusted in a shape"], ["effects", "effects in a shape"]] as const;
    return pairs.flatMap((pair) => (pair.some((kind) => resources.has(kind)) ? pair.filter((kind) => !resources.has(kind)) : []));
  }

  async function prepareShapes(): Promise<void> {
    await prepare("styled in a shape");
    for (const kind of missingForShapes()) await prepare(kind);
  }

  /** Until it can be used without waiting, or nobody needs it any more. */
  async function linked(program: WebGLProgram, isStillNeeded: () => boolean): Promise<void> {
    const parallel = gl!.getExtension("KHR_parallel_shader_compile");
    while (parallel && isStillNeeded() && !gl!.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR)) await pause();
  }

  /** Outside the element: the browser then has nothing to put on the screen, and doesn't wait for the graphics. */
  async function buildAhead(kind: PhotoProgram): Promise<void> {
    const starting = startPhotoProgram(gl!, kind);
    started.set(kind, starting);
    // A change that comes first takes it over, and a lost context ends it.
    const isStillNeeded = () => started.get(kind) === starting && !disposed && !gl!.isContextLost();
    await linked(starting.program, isStillNeeded);
    if (!isStillNeeded()) return;
    const [framebuffer, pixels] = [gl!.createFramebuffer(), gl!.createRenderbuffer()];
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, framebuffer);
    gl!.bindRenderbuffer(gl!.RENDERBUFFER, pixels);
    gl!.renderbufferStorage(gl!.RENDERBUFFER, gl!.RGBA8, WARM_UP_SIZE, WARM_UP_SIZE);
    gl!.framebufferRenderbuffer(gl!.FRAMEBUFFER, gl!.COLOR_ATTACHMENT0, gl!.RENDERBUFFER, pixels);
    gl!.viewport(0, 0, WARM_UP_SIZE, WARM_UP_SIZE);
    gl!.disable(gl!.SCISSOR_TEST);
    warmUp(gl!, resourcesFor(kind));
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, null);
    gl!.deleteFramebuffer(framebuffer);
    gl!.deleteRenderbuffer(pixels);
    await finished();
  }

  /** One after the other, so that others get their turn in between. */
  async function drawAhead(drawing: BackgroundDrawing | PatternDrawing, warmUps: readonly WarmUp[]): Promise<void> {
    const isStillNeeded = () => (backgroundDrawing === drawing || patternDrawing === drawing) && !disposed && !gl!.isContextLost();
    for (const { program, draw } of warmUps) {
      await linked(program, isStillNeeded);
      if (!isStillNeeded()) return;
      draw();
      await finished();
    }
  }

  function prepareBackgrounds(): Promise<void> {
    if (disposed || gl!.isContextLost() || (backgroundDrawing.isBuilt && !backgroundPreparation)) return Promise.resolve();
    return (backgroundPreparation ??= drawAhead(backgroundDrawing, backgroundDrawing.warmUps()));
  }

  function prepareGlow(): Promise<void> {
    if (disposed || gl!.isContextLost()) return Promise.resolve();
    return (glowPreparation ??= drawAhead(backgroundDrawing, backgroundDrawing.glowWarmUps()));
  }

  function preparePattern(needed = patternOnTop): Promise<void> {
    if (patternPreparation) return patternPreparation.then(() => preparePattern(needed));
    if (!needed || disposed || gl!.isContextLost() || !patternDrawing.canPrepare(needed)) return Promise.resolve();
    const drawing = patternDrawing;
    return (patternPreparation = drawAhead(drawing, drawing.warmUps(needed)).then(() => {
      if (drawing !== patternDrawing) return; // After a lost context there is another one.
      patternPreparation = undefined;
      isUpToDate = false;
      options.onPatternReady?.();
    }));
  }

  function prepareBlur(): Promise<void> {
    if (disposed || gl!.isContextLost()) return Promise.resolve();
    return (blurPreparation ??= drawAhead(backgroundDrawing, backgroundDrawing.blurWarmUps()));
  }

  /** Waits until the graphics have done everything so far, without holding up the page. False when the context was lost. */
  async function finished(): Promise<boolean> {
    const done = fence();
    // It isn't known any more once the context was lost, even if it has come back.
    while (gl!.isSync(done) && gl!.clientWaitSync(done, 0, 0) === gl!.TIMEOUT_EXPIRED) await pause();
    if (!gl!.isSync(done)) return false;
    gl!.deleteSync(done);
    return true;
  }

  /**
   * Shadows have one of their own, except where a shape cuts them. The page draws them with that for frames until it is built,
   * which looks the same: the first picture would wait for both.
   */
  const hasShadowsApart = () => photoStyle.shadow !== undefined && !figures && levelToDraw === undefined && (!options.onShapeReady || resources.has("shadow"));

  /** That for the photos first, then that for their shadows if it is another one. */
  const programsNeeded = (): readonly PhotoProgram[] => (hasShadowsApart() ? [programNeeded(), "shadow"] : [programNeeded()]);

  function programNeeded(): PhotoProgram {
    const hasStyle = (photoStyle.shadow !== undefined && !hasShadowsApart()) || photoStyle.frame !== undefined;
    if (levelToDraw === undefined) {
      if (figures && effects) return "effects in a shape";
      if (figures && (adjustments || tints)) return "adjusted in a shape";
      if (effects) return "effects";
      if (adjustments || (tints && (hasStyle || photoStyle.shadow))) return "adjusted";
      if (tints) return "tinted";
    } // Without the photos themselves there is nothing to adjust.
    return figures ? "styled in a shape" : hasStyle ? "styled" : "plain";
  }

  /** Fills the buffers if they are out of date and sets the shader up. Undefined if there is nothing to draw. */
  function preparePhotos({ canvas, gap, within }: Collage, photoCount: number, { scale, offsetX, offsetY }: CanvasPlace): PhotoDrawing | undefined {
    const { shadow, frame } = photoStyle;
    const hasStyle = shadow !== undefined || frame !== undefined;
    if (!hasStyle && levelToDraw !== undefined) return undefined;
    const [used, shadows = used] = programsNeeded().map(resourcesFor) as [Resources, Resources?];
    const { placementBuffer, cropBuffer, stylingBuffer, tintBuffer } = used;
    if (stylingBuffer || whole || shadows !== used) {
      const users = shadows === used ? [used] : [used, shadows];
      if (placementsChanged || cropsChanged || levelToDraw !== uploadedLevel || users.some((user) => !uploadedFor.includes(user))) uploadInstances(users, instancesToDraw(photoCount, hasStyle));
      uploadedLevel = levelToDraw;
      uploadedFor = users;
      if (instanceCount === 0) return undefined;
    } else {
      if (placementsChanged) upload(placementBuffer, placements);
      if (cropsChanged) upload(cropBuffer, cropsOfPhotos());
      if (tintBuffer && placementsChanged) upload(tintBuffer, tints!);
      tileInstanceCount = instanceCount = photoCount;
    }
    placementsChanged = cropsChanged = false;
    for (const { program, uniforms, stylingBuffer } of new Set([used, shadows])) {
      gl!.useProgram(program);
      gl!.uniform2f(uniforms.elementPx, (apart ?? element).width, (apart ?? element).height);
      gl!.uniform3f(uniforms.viewPx, scale, offsetX, offsetY);
      gl!.uniform2f(uniforms.canvasSize, canvas.width, canvas.height);
      gl!.uniform2fv(uniforms.canvasCorners, within?.corners ?? [-1, -1]);
      gl!.uniform1f(uniforms.cornerRadius, tileCornerRadius);
      // Two antialiased edges that touch would let the background through as a thin line.
      gl!.uniform1i(uniforms.softEdges, gap > 0 || outline !== "rectangle" ? 1 : 0);
      gl!.uniform1f(uniforms.hexagonReach, hexagonReach());
      cutInto(uniforms);
      if (adjustments || effects) {
        const speckPx = speckSize(canvas) * scale;
        gl!.uniform4f(uniforms.grainLevels, ...grainLevels(speckPx));
        gl!.uniform1f(uniforms.speckPx, speckPx);
      }
      if (stylingBuffer) {
        const strength = shadow?.strength ?? 0;
        gl!.uniform1f(uniforms.shadowStrength, strength);
        // Further out it changes a color by less than half a step.
        gl!.uniform1f(uniforms.shadowReach, Math.sqrt(2 * Math.log(Math.max(1, strength * 255 / 2))) + 0.1);
        gl!.uniform1i(uniforms.isLying, shadow?.lying ? 1 : 0);
        gl!.uniform1i(uniforms.hasFrame, frame ? 1 : 0);
        gl!.uniform1i(uniforms.frameShape, frameShape());
        gl!.uniform1i(uniforms.leavesOutPhotos, levelToDraw === undefined ? 0 : 1);
        if (frame) {
          const { color, isPaper, secondColor } = frameMaterial(frame, collage!.captionStrips?.color);
          gl!.uniform4fv(uniforms.secondColor, premultiplied(secondColor));
          gl!.uniform4fv(uniforms.frameColor, premultiplied(color));
          gl!.uniform1f(uniforms.edgeAlongShape, frame.kind === "border" ? frame.edge ?? 0 : 0);
          gl!.uniform1i(uniforms.isPaper, isPaper ? 1 : 0);
        }
      }
    }
    return { photos: used, shadows };
  }

  function cutInto(uniforms: Resources["uniforms"]): void {
    gl!.uniform1i(uniforms.shapeFigureCount, figures?.length ?? 0);
    if (!figures) return;
    const drawn = figures.find(({ map }) => map);
    if (drawn) uploadShape(drawn.map!);
    gl!.uniform4f(uniforms.shapeMapArea, drawn?.box.x ?? 0, drawn?.box.y ?? 0, drawn?.box.width ?? 0, drawn?.box.height ?? 0);
    if (drawn) return;
    let first = 0;
    const ranges = figures.flatMap(({ box, parts }, i) => {
      const next = figures![i + 1]?.box, bottom = box.y + box.height;
      const tops = figures!.slice(i + 1).map(({ box }) => box.y).filter((y) => y >= bottom);
      const right = next && next.y < bottom ? (box.x + box.width + next.x) / 2 : FAR, down = tops.length > 0 ? (bottom + Math.min(...tops)) / 2 : FAR;
      return [right, down, first, (first += parts.length)];
    });
    const parts = figures.flatMap(({ parts }) => parts);
    gl!.uniform4fv(uniforms.shapeFigures, ranges);
    gl!.uniform4fv(uniforms.shapeParts, parts.flatMap(({ numbers }) => numbers));
    gl!.uniform1iv(uniforms.shapeKinds, parts.map(({ kind, isHole, beginsGroup }) => (kind === "quad" ? SHAPE_PART.quad : 0) | (isHole ? SHAPE_PART.hole : 0) | (beginsGroup ? SHAPE_PART.beginsGroup : 0)));
  }

  function uploadShape(map: DistanceMap): void {
    if (shapeMap?.map === map) return;
    if (shapeMap) gl!.deleteTexture(shapeMap.texture);
    shapeMap = { map, texture: createTexture(gl!, SHAPE_UNIT, gl!.LINEAR) };
    gl!.texImage2D(gl!.TEXTURE_2D, 0, gl!.R16F, map.columns, map.lines, 0, gl!.RED, gl!.FLOAT, map.distances);
  }

  /** Around circles and hexagons, film has no holes and nothing is taped. Along the cut of a shape, a stamp and torn paper would have no edge of their own either. */
  function frameShape(): number {
    const kind = photoStyle.frame?.kind;
    if (figures && kind !== "double" && kind !== "framed") return 0;
    if (kind === undefined || !(kind in FRAME_SHAPES) || (outline !== "rectangle" && (kind === "film" || kind === "tape" || kind === "magnet"))) return 0;
    return FRAME_SHAPES[kind === "film" && collage!.captionStrips ? "filmWithCaption" : kind as keyof typeof FRAME_SHAPES];
  }

  /** Slanted edges are always smoothed, so without a gap each reaches over the next. */
  function hexagonReach(): number {
    return outline !== "hexagon" ? 0 : collage!.gap > 0 ? 0.5 : 1;
  }

  /** With a program of their own, shadows and photos take turns, once for each level. The program for photos is the last. */
  function drawInstances({ photos, shadows }: PhotoDrawing, first: number, count: number): void {
    if (photos === shadows) return drawWith(photos, first, count);
    const end = first + count;
    for (let from = first, to = from; from < end; from = to) {
      while (to < end && isShadowAt[to] === isShadowAt[from]) to++;
      drawWith(isShadowAt[from] ? shadows : photos, from, to - from);
    }
  }

  function drawWith({ program, vertexArray, startAt, stylingBuffer }: Resources, first: number, count: number): void {
    if (count === 0) return;
    gl!.useProgram(program);
    gl!.bindVertexArray(vertexArray);
    startAt(first);
    gl!.enable(gl!.BLEND);
    gl!.blendFunc(gl!.ONE, gl!.ONE_MINUS_SRC_ALPHA);
    gl!.drawArraysInstanced(gl!.TRIANGLE_STRIP, 0, stylingBuffer ? VERTICES.styled : VERTICES.plain, count);
    drawCalls++;
  }

  function setCollage(...[nextCollage, nextPhotoIds, nextPlacements, nextAngles, nextCrops, nextWhole, nextAdjustments, nextTints, nextMatches]: Parameters<Renderer["setCollage"]>): void {
    if (disposed) return;
    collage = nextCollage;
    background = asBackground(nextCollage.background);
    ({ patternOnTop } = nextCollage);
    outline = outlineOf(nextCollage);
    figures = figuresOf(nextCollage);
    cornerRadius = cornerRadiusOf(nextCollage);
    tileCornerRadius = tileCornerRadiusOf(nextCollage);
    photoIds = nextPhotoIds;
    placements = nextPlacements;
    angles = nextAngles;
    photoCrops = nextCrops;
    whole = nextWhole;
    photoStyle = drawnPhotoStyle(nextCollage);
    adjustments = adjustmentsOfPhotos(nextPhotoIds.length, nextCollage.adjustments, nextAdjustments, nextMatches);
    effects = effectsOfPhotos(nextPhotoIds, nextCollage.adjustments, nextAdjustments);
    tints = nextTints;
    photoPlacements = placementsOfPhotos(nextPlacements, nextAngles, cornerRadius, photoStyle.frame, nextCollage);
    placementsChanged = cropsChanged = true;
    isUpToDate = false;
  }

  /**
   * What was just drawn, from the framebuffer that is bound now. Reading holds up the page in Firefox until the graphics
   * have done everything that they were asked for, also after this. So it waits for a moment when nothing is left.
   */
  async function readPixels(width: number, height: number): Promise<ImageData | undefined> {
    const buffer = gl!.createBuffer();
    gl!.bindBuffer(gl!.PIXEL_PACK_BUFFER, buffer);
    gl!.bufferData(gl!.PIXEL_PACK_BUFFER, width * height * 4, gl!.STREAM_READ);
    gl!.readPixels(0, 0, width, height, gl!.RGBA, gl!.UNSIGNED_BYTE, 0);
    gl!.bindBuffer(gl!.PIXEL_PACK_BUFFER, null);
    let askedBefore;
    do {
      askedBefore = askedCount;
      if (!(await finished())) return undefined;
    } while (askedCount !== askedBefore);
    const bottomUp = new Uint8Array(width * height * 4);
    gl!.bindBuffer(gl!.PIXEL_PACK_BUFFER, buffer);
    gl!.getBufferSubData(gl!.PIXEL_PACK_BUFFER, 0, bottomUp);
    gl!.bindBuffer(gl!.PIXEL_PACK_BUFFER, null);
    gl!.deleteBuffer(buffer);
    return uprightImage(bottomUp, width, height);
  }

  const drawApart: Renderer["drawApart"] = (width, height, nextCollage, nextPhotoIds, nextPlacements, nextAngles, crops, nextAdjustments, nextTints, nextMatches, closer) => {
    if (disposed || gl.isContextLost()) return Promise.resolve(undefined);
    const before = { collage, background, patternOnTop, outline, figures, cornerRadius, tileCornerRadius, photoIds, placements, angles, photoCrops, whole, photoStyle, adjustments, effects, tints, photoPlacements, view, isUpToDate, drawCalls, drawMs };
    setCollage(nextCollage, nextPhotoIds, nextPlacements, nextAngles, crops, undefined, nextAdjustments, nextTints, nextMatches);
    const programs = programsNeeded();
    const surface = background.kind === "surface" ? background : undefined, [outer, target] = [wholeCanvas(nextCollage), { width: width * (closer?.zoom ?? 1), height: height * (closer?.zoom ?? 1) }];
    const isGlow = background.kind === "glow";
    const isBuilt = programs.every((program) => resources.has(program)) && backgroundDrawing.isBuilt && (!isGlow || backgroundDrawing.isGlowBuilt)
      && (!surface || backgroundDrawing.isSurfaceReadyApart(surface, outer, target)) && !(nextCollage.patternOnTop && patternDrawing.canPrepare(nextCollage.patternOnTop));
    const image = isBuilt ? drawInto(width, height, nextCollage, closer) : undefined;
    ({ collage, background, patternOnTop, outline, figures, cornerRadius, tileCornerRadius, photoIds, placements, angles, photoCrops, whole, photoStyle, adjustments, effects, tints, photoPlacements, view, isUpToDate, drawCalls, drawMs } = before);
    placementsChanged = cropsChanged = true; // The buffers hold the other collage.
    // Built together with the rest, the graphics could do nothing else for a second.
    return image ?? prepareBackgrounds().then(() => (isGlow ? prepareGlow() : undefined)).then(() => prepareAll(programs)).then(() => surface && backgroundDrawing.prepareSurfaceApart(surface, outer, target)).then(() => nextCollage.patternOnTop && preparePattern(nextCollage.patternOnTop)).then(() => drawApart(width, height, nextCollage, nextPhotoIds, nextPlacements, nextAngles, crops, nextAdjustments, nextTints, nextMatches, closer));
  };

  function drawInto(width: number, height: number, nextCollage: Collage, { zoom, fixed }: Closer = { zoom: 1, fixed: { x: 0, y: 0 } }): Promise<ImageData | undefined> {
    const [framebuffer, pixels] = [gl!.createFramebuffer(), gl!.createRenderbuffer()];
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, framebuffer);
    gl!.bindRenderbuffer(gl!.RENDERBUFFER, pixels);
    gl!.renderbufferStorage(gl!.RENDERBUFFER, gl!.RGBA8, width, height);
    gl!.framebufferRenderbuffer(gl!.FRAMEBUFFER, gl!.COLOR_ATTACHMENT0, gl!.RENDERBUFFER, pixels);
    const scale = width / wholeCanvas(nextCollage).width / pixelRatio;
    view = { scale: scale * zoom, offsetX: ((nextCollage.within?.x ?? 0) + fixed.x * (1 - zoom)) * scale, offsetY: ((nextCollage.within?.y ?? 0) + fixed.y * (1 - zoom)) * scale };
    apart = { framebuffer, width, height };
    draw();
    apart = undefined;
    const image = readPixels(width, height);
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, null);
    gl!.deleteFramebuffer(framebuffer);
    gl!.deleteRenderbuffer(pixels);
    return image;
  }

  function onContextLost(event: Event): void {
    event.preventDefault(); // allows the browser to restore it
    backgroundDrawing.stop();
  }

  function onContextRestored(): void {
    resources = new Map(options.startsWithoutPhotos ? [] : [["plain", createResources(gl!, "plain")]]);
    started.clear();
    preparations.clear();
    blurPreparation = glowPreparation = backgroundPreparation = patternPreparation = undefined;
    patternDrawing = createPatternDrawing(gl!, PATTERN_UNIT);
    backgroundDrawing = startBackgroundDrawing();
    finishedBackground = createFinishedBackground(gl!);
    chunks = [];
    isFull = false;
    shapeMap = undefined;
    thumbnails.clear();
    softCopies.clear();
    softSlots = [];
    sharper = incoming = undefined;
    hasRoomForSharper = true;
    releaseSharperTexture();
    placementsChanged = cropsChanged = true;
    isUpToDate = showsPhotos = false;
    options.onRestored();
  }

  element.addEventListener("webglcontextlost", onContextLost);
  element.addEventListener("webglcontextrestored", onContextRestored);

  const gpuNameParameter = gl.getExtension("WEBGL_debug_renderer_info")?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER;
  const gpuName = String(gl.getParameter(gpuNameParameter));

  return {
    setThumbnail(photoId, bitmap, photoSize, sample) {
      if (disposed) return true; // a decode can finish late
      if (gl.isContextLost()) return true; // All are given again when it is back.
      askedCount++;
      const shrink = Math.min(1, SLOT_SIZE / Math.max(bitmap.width, bitmap.height));
      const width = Math.max(1, Math.round(bitmap.width * shrink));
      const height = Math.max(1, Math.round(bitmap.height * shrink));
      if (thumbnails.has(photoId)) dropBackgroundPhoto(photoId);
      const slot = thumbnails.get(photoId)?.slot ?? takeSlot();
      if (!slot) return false;
      thumbnails.set(photoId, { slot, width, height, photoSize, isSeeThrough: uploadThumbnail(bitmap, slot, width, height), sample });
      dropSoftCopy(photoId);
      sharperCopies.delete(photoId);
      requestedCopies.delete(photoId);
      cropsChanged = true;
      isUpToDate = false;
      return true;
    },

    removeThumbnail(photoId) {
      dropBackgroundPhoto(photoId);
      const thumbnail = thumbnails.get(photoId);
      if (!thumbnail) return;
      thumbnails.delete(photoId);
      sharperCopies.delete(photoId);
      requestedCopies.delete(photoId);
      dropSoftCopy(photoId);
      giveBack(thumbnail.slot);
      cropsChanged = true;
    },

    setCollage,

    setBackground(nextBackground, nextPattern) {
      background = asBackground(nextBackground);
      patternOnTop = nextPattern;
      isUpToDate = false;
    },

    requestBackgroundPicture() {
      const request = ++pictureRequestCount;
      if (!disposed && pictureIdOf(background) !== undefined) backgroundDrawing.startBlur();
      requestedPicture = { request, gonePhotoIds: new Set() };
      return request;
    },

    setBackgroundPicture(picture) {
      if (!picture) requestedPicture = undefined;
      if (disposed || gl.isContextLost()) return false;
      if (picture && (picture.request !== requestedPicture?.request || picture.kind !== background.kind
        || picture.id !== pictureIdOf(background) || (picture.kind === "photo" && requestedPicture.gonePhotoIds.has(picture.id)))) return false;
      backgroundPictureCount++;
      backgroundDrawing.setPicture(picture);
      isUpToDate = false;
      return true;
    },

    setView(nextView) {
      isUpToDate &&= nextView.scale === view.scale && nextView.offsetX === view.offsetX && nextView.offsetY === view.offsetY;
      view = nextView;
    },

    updateSharperCopies() {
      if (disposed || gl.isContextLost()) return [];
      sharperTextureSize ||= Math.min(LARGEST_TEXTURE_SIZE, Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)));
      const shown = collage && hasRoomForSharper
        ? photosNeedingMore(collage, photoIds, placementsWithWhole(), view, pixelRatio, element, (photoId) => thumbnails.get(photoId)?.photoSize, angles,
          whole ? photoCrops?.map((crop, i) => (i === whole!.index ? undefined : crop)) : photoCrops)
        : new Map<string, ShownPhoto>();
      const sides = shareTexture(shown, sharperTextureSize);
      let freeArea = [...sides.values()].reduce((area, side) => area - side * side, sharperTextureSize ** 2);
      const before = [...sharperCopies.values()];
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
      isUpToDate &&= before.every((placed) => sharperCopies.get(placed.copy.photoId) === placed);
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
      if (![...requestedCopies.values()].some(({ request }) => request === incoming?.request)) releaseIncoming();
      return [...requestedCopies.values()]
        .sort((a, b) => b.copyWidth * b.copyHeight - a.copyWidth * a.copyHeight);
    },

    prepareSharperCopies: prepareCopies,

    setSharperCopy(copy, bitmap) {
      askedCount++;
      const { photoId, copyWidth, copyHeight } = copy;
      if (disposed || gl.isContextLost()) return false;
      if (bitmap.width !== copyWidth || bitmap.height !== copyHeight) {
        throw new Error(`The sharper copy is ${bitmap.width} x ${bitmap.height}, expected ${copyWidth} x ${copyHeight}`);
      }
      if (!sharper || requestedCopies.get(photoId)?.request !== copy.request) {
        if (incoming?.request === copy.request) releaseIncoming();
        return false;
      }
      const mayBeSeeThrough = thumbnails.get(photoId)?.isSeeThrough ?? true;
      const isAllIn = copyWidth * copyHeight > LARGEST_PART ? uploadPart(copy, bitmap, mayBeSeeThrough) : undefined;
      if (isAllIn === false) return true;
      requestedCopies.delete(photoId);
      const side = squareFor(copy);
      const place = placeInTexture(side, sharperTextureSize, sharperCopies.values(), ({ copy: other, side: otherSide }) => {
        // The one being replaced and those outside the screen go first. One on screen as large as this stays.
        if (other.photoId === photoId || !sharperSides.has(other.photoId)) return 1;
        return otherSide < side ? otherSide ** 2 : Infinity;
      });
      if (!place) {
        if (isAllIn) releaseIncoming();
        return false;
      }
      for (const { copy: other } of place.inTheWay) sharperCopies.delete(other.photoId);
      const square = { x: place.x, y: place.y, side };
      gl.activeTexture(gl.TEXTURE0 + SHARPER_UNIT);
      if (isAllIn) moveIncomingTo(square);
      else uploadBitmap(bitmap, mayBeSeeThrough, square.x, square.y);
      makeSharperMipmaps(sharper, square, copyWidth, copyHeight);
      sharperCopies.set(photoId, { copy, ...square });
      cropsChanged = true;
      isUpToDate = false;
      return false;
    },

    resize(width, height, nextPixelRatio) {
      if (disposed) return;
      isUpToDate = false;
      pixelRatio = nextPixelRatio;
      const widthPx = Math.max(1, Math.round(width * pixelRatio));
      const heightPx = Math.max(1, Math.round(height * pixelRatio));
      // Setting either one clears the element, even to the same value.
      if (element.width !== widthPx || element.height !== heightPx) showsPhotos = false;
      if (element.width !== widthPx) element.width = widthPx;
      if (element.height !== heightPx) element.height = heightPx;
    },

    prepareAdjustments: () => prepare(figures ? "adjusted in a shape" : "adjusted"),
    prepareEffects: () => prepare(figures ? "effects in a shape" : "effects"),
    prepareStyles: () => prepare("styled"),
    prepareShadows: () => prepare("shadow"),
    prepareShapes,
    prepareTints: () => prepare("tinted"),
    prepareBlur,
    prepareBackgrounds,
    prepareSurface: (surface) => backgroundDrawing.prepareSurface(surface),
    giveSurface: (sheet, surface, canvas) => backgroundDrawing.giveSurface(sheet, surface, canvas),
    prepareGlow,
    preparePattern,
    redrawPattern: () => void (isUpToDate = false),

    get isShapeDue() {
      return missingForShapes().length > 0;
    },

    get isUpToDate() {
      return isUpToDate;
    },

    draw,

    drawUnderPhotos(level, size) {
      [levelToDraw, neededSize] = [level, size];
      draw();
      levelToDraw = neededSize = undefined;
    },

    drawApart,

    get stats() {
      return {
        drawCalls,
        thumbnailCount: thumbnails.size,
        sharperCopyCount: sharperCopies.size,
        textureBytes: chunkLayers().reduce((total, layers) => total + layers * LAYER_BYTES, 0) + backgroundDrawing.textureBytes + patternDrawing.textureBytes + (sharper ? sharperBytes(sharperTextureSize) : 0)
          + (incoming ? incoming.width * incoming.height * 4 : 0),
        finishedBackgroundBytes: finishedBackground.bytes,
        drawMs,
        gpuName,
      };
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      clearTimeout(restTimer);
      element.removeEventListener("webglcontextlost", onContextLost);
      element.removeEventListener("webglcontextrestored", onContextRestored);
      for (const chunk of chunks) if (chunk) gl.deleteTexture(chunk.texture);
      if (shapeMap) gl.deleteTexture(shapeMap.texture);
      releaseSharperTexture();
      backgroundDrawing.dispose();
      patternDrawing.dispose();
      finishedBackground.release();
      for (const { placementBuffer, cropBuffer, stylingBuffer, adjustmentBuffer, tintBuffer, effectBuffer, vertexArray, program } of resources.values()) {
        for (const buffer of [placementBuffer, cropBuffer, stylingBuffer, adjustmentBuffer, tintBuffer, effectBuffer]) if (buffer) gl.deleteBuffer(buffer);
        gl.deleteVertexArray(vertexArray);
        gl.deleteProgram(program);
      }
      thumbnails.clear();
      chunks = [];
      collage = undefined;
      photoIds = [];
      placements = photoPlacements = new Float32Array();
      photoStyle = {};
      adjustments = tints = undefined;
      effects = undefined;
      softCopies.clear();
      softSlots = [];
      angles = undefined;
      photoCrops = undefined;
      whole = undefined;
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

/** Each photo's size without its frame. The middle hardly differs from the tile's, and only the size decides what is cropped. */
function placementsOfPhotos(placements: Placements, angles: Float32Array | undefined, cornerRadius: number, frame: PhotoStyle["frame"], collage: Collage): Placements {
  if (!frame) return placements;
  const outline = outlineOf(collage);
  const inside = Float32Array.from(placements);
  for (let i = 0; i + 3 < inside.length; i += 4) {
    inside.set(photoInTile(placements.subarray(i, i + 4), angles?.[i / 4] ?? 0, cornerRadius, frame, outline, stripUnder(collage, i / 4)), i);
  }
  return inside;
}

/** Undefined when none changes, so that it costs nothing. */
function adjustmentsOfPhotos(
  count: number, ofCollage: PhotoAdjustments | undefined, own: readonly (PhotoAdjustments | undefined)[] | undefined,
  matches: readonly (PhotoMatch | undefined)[] | undefined,
): Float32Array | undefined {
  if (!ofCollage && !own && !matches) return undefined;
  const all = new Float32Array(count * FLOATS_PER_ADJUSTMENT);
  let isAny = false;
  for (let i = 0; i < count; i++) {
    const amounts = adjustmentAmounts(ofCollage, own?.[i], matches?.[i]);
    if (!amounts) continue;
    all.set(amounts, i * FLOATS_PER_ADJUSTMENT);
    isAny = true;
  }
  return isAny ? all : undefined;
}

/** Undefined when no photo has one. */
function effectsOfPhotos(photoIds: readonly string[], ofCollage: PhotoAdjustments | undefined, own: readonly (PhotoAdjustments | undefined)[] | undefined): readonly (PhotoEffect | undefined)[] | undefined {
  if (!ofCollage && !own) return undefined;
  const all = photoIds.map((id, i) => effectOf(ofCollage, own?.[i], id));
  return all.some(Boolean) ? all : undefined;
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

/** The parts of the element next to the canvas, as x, y, width and height. Without empty ones. */
function around(left: number, bottom: number, right: number, top: number, width: number, height: number): [number, number, number, number][] {
  const parts: [number, number, number, number][] = [
    [0, 0, left, height], [right, 0, width - right, height], [0, 0, width, bottom], [0, top, width, height - top],
  ];
  return parts.filter(([, , partWidth, partHeight]) => partWidth > 0 && partHeight > 0);
}

/** The first and last pixel between two positions, where they cover only a part of it, and how much: 0 to 1. */
function partlyCovered(from: number, to: number): { at: number; covered: number }[] {
  const first = Math.floor(from);
  const last = Math.ceil(to) - 1;
  const pixels = last <= first
    ? [{ at: first, covered: Math.max(0, to - from) }]
    : [{ at: first, covered: first + 1 - from }, { at: last, covered: to - last }];
  // A thousandth is less than a color step, and comes from rounding.
  return pixels.filter(({ covered }) => covered < 0.999);
}

/** Farther than any place on a canvas. */
const FAR = 1e9;
const WARM_UP_SIZE = 8;

/**
 * Draws one small placeholder and clears it. Graphics drivers finish compiling at the first draw, and the first frame
 * that needs it would wait for that.
 */
function warmUp(gl: WebGL2RenderingContext, { program, uniforms, vertexArray, placementBuffer, cropBuffer, stylingBuffer, adjustmentBuffer, tintBuffer, effectBuffer }: Resources): void {
  const crop = new Float32Array(FLOATS_PER_CROP);
  crop[4] = -1; // No chunk, so it is a placeholder.
  const values: [WebGLBuffer, Float32Array][] = [[placementBuffer, new Float32Array([0, 0, WARM_UP_SIZE, WARM_UP_SIZE])], [cropBuffer, crop]];
  if (stylingBuffer) values.push([stylingBuffer, new Float32Array(FLOATS_PER_STYLING)]);
  if (adjustmentBuffer) values.push([adjustmentBuffer, new Float32Array(FLOATS_PER_ADJUSTMENT)]);
  if (tintBuffer) values.push([tintBuffer, new Float32Array(FLOATS_PER_TINT)]);
  if (effectBuffer) values.push([effectBuffer, new Float32Array(FLOATS_PER_EFFECT)]);
  for (const [buffer, floats] of values) {
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, floats, gl.DYNAMIC_DRAW);
  }
  gl.useProgram(program);
  gl.bindVertexArray(vertexArray);
  gl.uniform2f(uniforms.elementPx, WARM_UP_SIZE, WARM_UP_SIZE);
  gl.uniform3f(uniforms.viewPx, 1, 0, 0);
  gl.uniform2f(uniforms.canvasSize, WARM_UP_SIZE, WARM_UP_SIZE);
  gl.uniform2f(uniforms.canvasCorners, -1, -1);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, stylingBuffer ? VERTICES.styled : VERTICES.plain, 1);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.flush();
}

const pause = () => new Promise((resolve) => setTimeout(resolve, 4));

type StartedProgram = ReturnType<typeof startProgram>;

/**
 * Compiling a program can take a second, so there is only one for adjusted photos. It can draw shadows and frames too,
 * and tints, which makes it slower than one without them would be. That with effects can do the same, and is only built for them. The one for a photomosaic's tiles has nothing but tints.
 * Photos that only have a shadow are drawn by the plain one, and shadows by one of their own: with the one for frames, software graphics took twice as long.
 * Finding where a shape cuts a photo made each frame take up to half as long again. So only collages in a shape have it, in three more programs that can do the same.
 */
type PhotoProgram = "plain" | "shadow" | "styled" | "adjusted" | "tinted" | "effects" | "styled in a shape" | "adjusted in a shape" | "effects in a shape";

const partsOf: Record<PhotoProgram, ShaderParts> = {
  plain: { isStyled: false, isAdjusted: false, isTinted: false, hasEffects: false, isShaped: false, isShadow: false },
  shadow: { isStyled: true, isAdjusted: false, isTinted: false, hasEffects: false, isShaped: false, isShadow: true },
  styled: { isStyled: true, isAdjusted: false, isTinted: false, hasEffects: false, isShaped: false, isShadow: false },
  adjusted: { isStyled: true, isAdjusted: true, isTinted: true, hasEffects: false, isShaped: false, isShadow: false },
  tinted: { isStyled: false, isAdjusted: false, isTinted: true, hasEffects: false, isShaped: false, isShadow: false },
  effects: { isStyled: true, isAdjusted: true, isTinted: true, hasEffects: true, isShaped: false, isShadow: false },
  "styled in a shape": { isStyled: true, isAdjusted: false, isTinted: false, hasEffects: false, isShaped: true, isShadow: false },
  "adjusted in a shape": { isStyled: true, isAdjusted: true, isTinted: true, hasEffects: false, isShaped: true, isShadow: false },
  "effects in a shape": { isStyled: true, isAdjusted: true, isTinted: true, hasEffects: true, isShaped: true, isShadow: false },
};

const startPhotoProgram = (gl: WebGL2RenderingContext, kind: PhotoProgram): StartedProgram =>
  startProgram(gl, vertexShader(partsOf[kind]), fragmentShader(partsOf[kind]));

/** Everything on the GPU except the thumbnails. */
type Resources = ReturnType<typeof createResources>;

/** The same twice when one program draws both. */
interface PhotoDrawing {
  readonly photos: Resources;
  readonly shadows: Resources;
}

function createResources(gl: WebGL2RenderingContext, kind: PhotoProgram, { program, check } = startPhotoProgram(gl, kind)) {
  check();
  const uniforms = {
    elementPx: gl.getUniformLocation(program, "elementPx"),
    viewPx: gl.getUniformLocation(program, "viewPx"),
    canvasSize: gl.getUniformLocation(program, "canvasSize"),
    cornerRadius: gl.getUniformLocation(program, "cornerRadius"),
    softEdges: gl.getUniformLocation(program, "softEdges"),
    showsOutside: gl.getUniformLocation(program, "showsOutside"),
    canvasCorners: gl.getUniformLocation(program, "canvasCorners"),
    hexagonReach: gl.getUniformLocation(program, "hexagonReach"),
    shapeFigureCount: gl.getUniformLocation(program, "shapeFigureCount"),
    shapeFigures: gl.getUniformLocation(program, "shapeFigures"),
    shapeParts: gl.getUniformLocation(program, "shapeParts"),
    shapeKinds: gl.getUniformLocation(program, "shapeKinds"),
    shapeMapArea: gl.getUniformLocation(program, "shapeMapArea"),
    shadowStrength: gl.getUniformLocation(program, "shadowStrength"),
    shadowReach: gl.getUniformLocation(program, "shadowReach"),
    isLying: gl.getUniformLocation(program, "isLying"),
    hasFrame: gl.getUniformLocation(program, "hasFrame"),
    edgeAlongShape: gl.getUniformLocation(program, "edgeAlongShape"),
    frameColor: gl.getUniformLocation(program, "frameColor"),
    frameShape: gl.getUniformLocation(program, "frameShape"),
    secondColor: gl.getUniformLocation(program, "secondColor"),
    isPaper: gl.getUniformLocation(program, "isPaper"),
    leavesOutPhotos: gl.getUniformLocation(program, "leavesOutPhotos"),
    grainLevels: gl.getUniformLocation(program, "grainLevels"),
    speckPx: gl.getUniformLocation(program, "speckPx"),
    tileInWhole: gl.getUniformLocation(program, "tileInWhole"),
  };
  gl.useProgram(program);
  gl.uniform1iv(gl.getUniformLocation(program, "chunks"), Array.from({ length: MAX_CHUNKS }, (_, i) => i));
  gl.uniform1i(gl.getUniformLocation(program, "sharperCopies"), SHARPER_UNIT);
  gl.uniform1i(gl.getUniformLocation(program, "shapeMap"), SHAPE_UNIT);

  const vertexArray = gl.createVertexArray();
  gl.bindVertexArray(vertexArray);
  const attributes: (() => void)[] = [];
  let firstInstance = 0;
  const perPhotoAttribute = (buffer: WebGLBuffer, location: number, size: number, strideFloats: number, offsetFloats: number) => {
    gl.enableVertexAttribArray(location);
    gl.vertexAttribDivisor(location, 1);
    attributes.push(() => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.vertexAttribPointer(location, size, gl.FLOAT, false, strideFloats * 4, (firstInstance * strideFloats + offsetFloats) * 4);
    });
  };
  const placementBuffer = gl.createBuffer();
  perPhotoAttribute(placementBuffer, 0, 4, 4, 0);
  const cropBuffer = gl.createBuffer();
  perPhotoAttribute(cropBuffer, 1, 4, FLOATS_PER_CROP, 0);
  perPhotoAttribute(cropBuffer, 2, 2, FLOATS_PER_CROP, 4);
  perPhotoAttribute(cropBuffer, 3, 4, FLOATS_PER_CROP, 6);
  perPhotoAttribute(cropBuffer, 4, 4, FLOATS_PER_CROP, 10);
  perPhotoAttribute(cropBuffer, 5, 2, FLOATS_PER_CROP, 14);

  let stylingBuffer: WebGLBuffer | undefined;
  if (partsOf[kind].isStyled) {
    stylingBuffer = gl.createBuffer();
    perPhotoAttribute(stylingBuffer, 6, 4, FLOATS_PER_STYLING, 0);
    perPhotoAttribute(stylingBuffer, 7, 3, FLOATS_PER_STYLING, 4);
  }
  let adjustmentBuffer: WebGLBuffer | undefined;
  if (partsOf[kind].isAdjusted) {
    adjustmentBuffer = gl.createBuffer();
    perPhotoAttribute(adjustmentBuffer, 8, 4, FLOATS_PER_ADJUSTMENT, 0);
    perPhotoAttribute(adjustmentBuffer, 9, 4, FLOATS_PER_ADJUSTMENT, 4);
    perPhotoAttribute(adjustmentBuffer, 12, 4, FLOATS_PER_ADJUSTMENT, 8);
    perPhotoAttribute(adjustmentBuffer, 13, 4, FLOATS_PER_ADJUSTMENT, 12);
  }
  let tintBuffer: WebGLBuffer | undefined;
  if (partsOf[kind].isTinted) {
    tintBuffer = gl.createBuffer();
    perPhotoAttribute(tintBuffer, 10, 3, FLOATS_PER_TINT, 0);
    perPhotoAttribute(tintBuffer, 11, 3, FLOATS_PER_TINT, 3);
  }
  let effectBuffer: WebGLBuffer | undefined;
  if (partsOf[kind].hasEffects) {
    effectBuffer = gl.createBuffer();
    perPhotoAttribute(effectBuffer, 14, 4, FLOATS_PER_EFFECT, 0);
  }
  attributes.forEach((pointToBuffer) => pointToBuffer());

  /** WebGL2 always draws from the first instance on, so to skip some the attributes move. Needs the bound vertex array. */
  function startAt(instance: number): void {
    if (instance === firstInstance) return;
    firstInstance = instance;
    attributes.forEach((pointToBuffer) => pointToBuffer());
  }

  return { program, uniforms, vertexArray, placementBuffer, cropBuffer, stylingBuffer, adjustmentBuffer, tintBuffer, effectBuffer, startAt };
}
