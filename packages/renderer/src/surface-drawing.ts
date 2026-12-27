import { surfaceColors } from "@quilto/engine";
import type { CanvasSize, SurfaceBackground } from "@quilto/engine";
import type { CanvasPlace } from "./background-drawing.ts";
import { createSurfacePainting, samplesFor, wholeCanvas } from "./surface-painting.ts";
import type { SheetRequest, SurfaceSheet, Waiting } from "./surface-painting.ts";

/** Longest side of the good drawing that stands for a surface on screen. It takes up to 31 MB of GPU memory. */
const LARGEST_SHEET = 2400;
/** On a smaller canvas, so that it is still sharp when somebody looks closer. */
const SMALLEST_SHEET = 1024;
/** As many pixels as the canvas has, if it can: a picture that is saved in its own size then uses the same one. */
export const sheetSide = (canvas: CanvasSize) => Math.min(LARGEST_SHEET, Math.max(SMALLEST_SHEET, Math.round(longerSide(canvas))));
/** Of the drawing that is there at once, also in every step of a slider. The first one is for graphics that are slow, or not known yet. */
const QUICK_SIDES = [224, 512] as const;
/** Graphics that take at most this long for the first one are quick enough for the second. */
const QUICK_MS = 15;
/** The same when it is drawn elsewhere, with the way there and back. */
const QUICK_THERE_MS = 40;
/** The good drawing starts once nothing changed for this long. */
const STILL_FOR_MS = 200;
/** Previews that are asked for together. */
const MOST_FOR_PREVIEWS = 16;
/** Rows of a sheet that are handed to the graphics in one go. */
const ROWS_AT_ONCE = 256;

/** Draws a surface somewhere else. Gives nothing where that isn't possible, and rejects when a part of the program can't be loaded. */
export type DrawSheet = (request: SheetRequest) => Promise<SurfaceSheet | "impossible" | undefined>;

/** A part of the canvas, drawn as linear light. */
interface Drawn {
  readonly key: string;
  readonly surface: string;
  readonly texture: WebGLTexture;
  readonly size: CanvasSize;
  readonly isGood: boolean;
  /** Scale and start of a canvas pixel in it. */
  readonly area: readonly [number, number, number, number];
}

const keyOf = ({ surface, centimeter, angle }: SurfaceBackground, { width, height }: CanvasSize) => [surface, centimeter, angle, width, height].join();
const areaOf = ({ width, height }: CanvasSize, { scale, offsetX, offsetY }: CanvasPlace) => [scale / width, scale / height, offsetX / width, offsetY / height] as const;
const longerSide = ({ width, height }: CanvasSize) => Math.max(width, height);

/**
 * Surfaces take many times as long to work out as patterns. With `onImproved`, one is drawn once and shown from then on: roughly at
 * once, then well, a little at a time. `onImproved` is called when something better can be shown. `drawSheet` does that somewhere else,
 * because the page stands still when it asks these graphics for anything while they work on a surface. Without `onImproved`, as for a
 * file, `update` draws every pixel that is needed as well as it can be. Until there is something to show, a surface is only its color.
 */
export function createSurfaceDrawing(gl: WebGL2RenderingContext, unit: number, waiting: Waiting, onImproved: (() => void) | undefined, drawSheet: DrawSheet | undefined) {
  const { finished } = waiting;
  const painting = createSurfacePainting(gl, unit, waiting);
  const { programs, isGone } = painting;
  let shown: Drawn | undefined;
  /** For a preview, which leaves what the element shows as it is. */
  let apart: Drawn | undefined;
  let inUse: Drawn | undefined;
  /** What the last frame of the element showed, and how often that was another one. */
  let inFrame: WebGLTexture | undefined;
  let shownCount = 0;
  let quickSide: number = QUICK_SIDES[0];
  /** What the good drawing that waits or is being made is for. */
  let improving: string | undefined;

  function free(drawn: Drawn | undefined): undefined {
    if (drawn) gl.deleteTexture(drawn.texture);
    return undefined;
  }

  function finishTexture(texture: WebGLTexture): void {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  async function improve(background: SurfaceBackground, canvas: CanvasSize, key: string, side: number): Promise<void> {
    const wanted = improving = `${key} ${side}`;
    const isOver = () => improving !== wanted || isGone();
    const askedAt = performance.now();
    if (!(await finished()) || isOver()) return;
    if (performance.now() - askedAt <= QUICK_MS) quickSide = QUICK_SIDES[1];
    await new Promise((resolve) => setTimeout(resolve, STILL_FOR_MS));
    if (isOver()) return;
    const { size, place } = wholeCanvas(canvas, side);
    const texture = await painting.drawInStrips(background, canvas, { size, place }, 1, true, isOver);
    if (!texture) return;
    finishTexture(texture);
    free(shown);
    shown = { key, surface: background.surface, texture, size, isGood: true, area: areaOf(size, place) };
    improving = undefined;
    onImproved?.();
  }

  /* With `drawSheet`. */
  let isImpossible = drawSheet === undefined;
  /** What the element should show. */
  let wanted: { readonly background: SurfaceBackground; readonly canvas: CanvasSize; readonly key: string; readonly side: number } | undefined;
  /** The last one that was started. Those before it are over. */
  let following: object | undefined;
  let isDrawingQuickly = false;
  /** For previews, the last one at the end. Undefined for what could not be loaded. */
  const previews = new Map<string, Drawn | undefined>();

  /** Hands it to the graphics some rows at a time. */
  async function uploaded(sheet: SurfaceSheet, background: SurfaceBackground, canvas: CanvasSize, isGood: boolean, isOver: () => boolean): Promise<Drawn | undefined> {
    const { width, height, pixels } = sheet, size = { width, height };
    const texture = painting.emptyTexture(size, true);
    for (let top = 0; top < height; top += ROWS_AT_ONCE) {
      if (top > 0 && !(await finished())) return undefined;
      if (isOver()) return void gl.deleteTexture(texture);
      const rows = Math.min(ROWS_AT_ONCE, height - top);
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, top, width, rows, gl.RGBA, gl.UNSIGNED_BYTE, pixels, top * width * 4);
    }
    finishTexture(texture);
    const { place } = wholeCanvas(canvas, longerSide(size));
    return { key: keyOf(background, canvas), surface: background.surface, texture, size, isGood, area: areaOf(size, place) };
  }

  /** Brings what the element shows closer to `wanted`, until nothing is missing. */
  async function follow(): Promise<void> {
    const self = following = {};
    const isOver = () => following !== self || isGone();
    try {
      while (wanted) {
        const { background, canvas, key, side } = wanted;
        const isQuick = shown?.key !== key;
        if (!isQuick) {
          if (shown!.isGood && longerSide(shown!.size) >= side) break;
          await new Promise((resolve) => setTimeout(resolve, STILL_FOR_MS));
          if (isOver()) return;
          if (wanted?.key !== key) continue;
        }
        isDrawingQuickly = isQuick;
        const askedAt = performance.now();
        const sheet = await drawSheet!({ background, canvas, side: isQuick ? Math.min(quickSide, side) : side, isQuick, isForScreen: true });
        isDrawingQuickly = false;
        if (isOver()) return;
        if (sheet === "impossible") {
          isImpossible = true;
          await painting.prepare(background.surface);
          break;
        }
        if (!sheet) break;
        if (isQuick && performance.now() - askedAt <= QUICK_THERE_MS) quickSide = QUICK_SIDES[1];
        // Asked for quickly, there can be a good one from before the graphics started anew.
        const isGood = !isQuick || longerSide(sheet) >= side;
        const drawn = await uploaded(sheet, background, canvas, isGood, isOver);
        if (!drawn) return;
        free(shown);
        shown = drawn;
        onImproved!();
      }
    } catch (error) {
      console.warn("The surface was not drawn:", error); // Its color shows instead.
    }
    isDrawingQuickly = false;
    if (isOver()) return;
    wanted = following = undefined;
    if (isImpossible) onImproved!();
  }

  /** What there is for a preview of this size. */
  function forPreview(key: string, side: number): Drawn | undefined {
    if (shown?.key === key && (shown.isGood || longerSide(shown.size) >= side)) return shown;
    return previews.get(key);
  }
  const previewSide = (target: CanvasSize) => Math.min(LARGEST_SHEET, Math.max(QUICK_SIDES[0], longerSide(target)));
  const hasPreview = (key: string, target: CanvasSize) => previews.has(key) || forPreview(key, longerSide(target)) !== undefined;

  function update(background: SurfaceBackground, canvas: CanvasSize, place: CanvasPlace, target: CanvasSize, isApart: boolean): void {
    inUse = undefined;
    if (canvas.width <= 0 || canvas.height <= 0) return;
    const { surface, centimeter } = background;
    const key = keyOf(background, canvas);
    const side = sheetSide(canvas), wantedSide = longerSide(canvas) * place.scale;
    if (!isImpossible && onImproved) {
      if (isApart) {
        inUse = forPreview(key, wantedSide);
        return;
      }
      // While a slider moves, the last one stays until the next is there.
      if (shown?.surface === surface) inUse = shown;
      if (wanted?.key === key && wanted.side >= side) return;
      if (shown?.key === key && shown.isGood && longerSide(shown.size) >= side) {
        wanted = following = undefined;
        return;
      }
      wanted = { background, canvas, key, side };
      if (!following || !isDrawingQuickly) void follow();
      return;
    }
    if (shown?.key === key) inUse = shown;
    if (inUse && !onImproved) return;
    const program = programs.get(surface);
    if (!program) {
      if (onImproved && !painting.isMissing(surface)) painting.prepare(surface).then(onImproved, (error) => console.warn("The surface was not drawn:", error));
      return;
    }
    if (!onImproved || isApart) {
      if (inUse?.isGood && onImproved) return;
      free(apart);
      const texture = painting.drawAll(program, background, canvas, target, place, samplesFor(place.scale * centimeter));
      inUse = apart = { key, surface, texture, size: target, isGood: false, area: areaOf(target, place) };
      return;
    }
    apart = free(apart);
    if (!inUse) {
      free(shown);
      const { size, place: whole } = wholeCanvas(canvas, quickSide);
      inUse = shown = { key, surface, texture: painting.drawAll(program, background, canvas, size, whole, 1), size, isGood: false, area: areaOf(size, whole) };
    }
    if (inUse.isGood && longerSide(inUse.size) >= side) improving = undefined;
    else if (improving !== `${key} ${side}`) void improve(background, canvas, key, side);
  }

  return {
    /** Builds what drawing directly needs. */
    prepare: painting.prepare,

    /** Whether `update` for a preview has all it needs. */
    isReadyApart: (background: SurfaceBackground, canvas: CanvasSize, target: CanvasSize) =>
      (isImpossible ? painting.isSettled(background.surface) : hasPreview(keyOf(background, canvas), target)),

    async prepareApart(background: SurfaceBackground, canvas: CanvasSize, target: CanvasSize): Promise<void> {
      if (!isImpossible) {
        const key = keyOf(background, canvas);
        let drawn: Drawn | undefined;
        try {
          const sheet = await drawSheet!({ background, canvas, side: previewSide(target), isQuick: false, isForScreen: false });
          if (sheet === "impossible") isImpossible = true;
          else if (sheet) drawn = await uploaded(sheet, background, canvas, true, isGone);
        } catch (error) {
          console.warn("A surface was not loaded:", error); // Its color shows instead.
        }
        if (isGone()) return;
        if (!isImpossible) {
          free(previews.get(key));
          previews.delete(key);
          previews.set(key, drawn);
          for (const [oldest, each] of [...previews].slice(0, -MOST_FOR_PREVIEWS)) {
            free(each);
            previews.delete(oldest);
          }
          return;
        }
      }
      await painting.prepare(background.surface).catch((error) => console.warn("A surface was not loaded:", error));
    },

    /** Takes a finished drawing of all of the canvas, for `update` to use however close it comes. Throws when it has no place there. */
    give(sheet: SurfaceSheet, background: SurfaceBackground, canvas: CanvasSize): void {
      gl.getError();
      const texture = painting.emptyTexture(sheet, true);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, sheet.width, sheet.height, gl.RGBA, gl.UNSIGNED_BYTE, sheet.pixels);
      finishTexture(texture);
      const error = gl.getError(); // Else it would only be black.
      if (error !== gl.NO_ERROR && error !== gl.CONTEXT_LOST_WEBGL) throw new RangeError("No graphics memory for the surface");
      free(shown);
      shown = { key: keyOf(background, canvas), surface: background.surface, texture, size: sheet, isGood: true, area: areaOf(sheet, wholeCanvas(canvas, longerSide(sheet)).place) };
    },

    get textureBytes() {
      const bytesOf = (drawn: Drawn | undefined) => (drawn ? Math.round(drawn.size.width * drawn.size.height * 4 * (drawn.isGood || !isImpossible ? 4 / 3 : 1)) : 0);
      return [shown, apart, ...previews.values()].reduce((sum, drawn) => sum + bytesOf(drawn), 0);
    },

    /** Draws what `show` needs, in its own render target. `target` is the size of what is drawn to afterwards. */
    update(background: SurfaceBackground, canvas: CanvasSize, place: CanvasPlace, target: CanvasSize, isApart: boolean): void {
      update(background, canvas, place, target, isApart);
      if (isApart || inUse?.texture === inFrame) return;
      inFrame = inUse?.texture;
      shownCount++;
    },

    /** Goes up when a frame of the element shows another drawing than the one before it, such as a finer one. */
    get shownCount() {
      return shownCount;
    },

    /** Binds what `update` drew and returns where it is. Undefined while there is only the color. */
    show(): Drawn["area"] | undefined {
      if (!inUse) return undefined;
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, inUse.texture);
      return inUse.area;
    },

    /** Frees the drawings and keeps the programs. */
    release(): void {
      shown = free(shown);
      apart = free(apart);
      inUse = improving = wanted = following = undefined;
      isDrawingQuickly = false;
    },

    /** For when the context was lost. A new one takes its place. */
    stop: painting.stop,

    dispose(): void {
      this.release();
      for (const drawn of previews.values()) free(drawn);
      previews.clear();
      painting.dispose();
    },
  };
}

/** Darker colors would leave nothing of the surface to see. */
const DARKEST = 0.008;
const linear = (value: number): number => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);

/** What each part of linear light is multiplied by for the surface to get its color. */
export function surfaceTint({ surface, color }: SurfaceBackground): [number, number, number] {
  const usual = surfaceColors[surface];
  const tint = (i: 0 | 1 | 2) => Math.max(DARKEST, linear(color[i])) / Math.max(DARKEST, linear(usual[i]));
  return [tint(0), tint(1), tint(2)];
}
