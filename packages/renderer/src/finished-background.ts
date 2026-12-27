import type { CanvasPlace } from "./background-drawing.ts";

/** A part of the element in device pixels, from its lower left corner. */
export interface ElementPart {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** About 64 MB. A larger element is drawn anew in each frame. */
const MOST_PIXELS = 4096 * 4096;
/** Beyond that, the kept pixels would look too soft or be too few. */
const MOST_STRETCH = 2;
/** Of what is in sight, that is drawn anew at its edges. With more, all of it is. */
const MOST_NEW_SHARE = 0.25;
/** While zooming out, so much more than is in sight is drawn, so that it lasts for more frames. */
const AHEAD = 1.5;

export type FinishedBackground = ReturnType<typeof createFinishedBackground>;

/**
 * Keeps the pixels of the background and the pattern on it, for the frames in which only photos change. Both can take
 * the graphics many times longer than everything else in a frame, and the copy is exact. Without room for them,
 * nothing is kept.
 */
export function createFinishedBackground(gl: WebGL2RenderingContext, mostPixels = MOST_PIXELS) {
  /** As large as the element, so that it stays while the view moves. */
  let store: { readonly width: number; readonly height: number; readonly framebuffer: WebGLFramebuffer; readonly pixels: WebGLRenderbuffer } | undefined;
  let kept: { /** Undefined while only the look is the same, but not the place. */ readonly key: string | undefined; readonly look: string; readonly place: CanvasPlace; readonly part: ElementPart } | undefined;
  let lastKey: string | undefined;
  let lastLook: string | undefined;
  let hasRoom = true;

  function release(): void {
    if (store) {
      gl.deleteFramebuffer(store.framebuffer);
      gl.deleteRenderbuffer(store.pixels);
    }
    store = kept = undefined;
  }

  function makeStore(): void {
    release();
    const [width, height] = [gl.drawingBufferWidth, gl.drawingBufferHeight];
    if (width * height > mostPixels) return;
    const [framebuffer, pixels] = [gl.createFramebuffer(), gl.createRenderbuffer()];
    store = { width, height, framebuffer, pixels };
    while (gl.getError() !== gl.NO_ERROR && !gl.isContextLost()); // Of something before.
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.bindRenderbuffer(gl.RENDERBUFFER, pixels);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, width, height);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, pixels);
    hasRoom = gl.getError() === gl.NO_ERROR && gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (!hasRoom) release(); // For good: asking for so much again could cost the page its graphics.
  }

  function copy(from: WebGLFramebuffer | null, to: WebGLFramebuffer | null, part: ElementPart, into = part): void {
    const isStretched = part.width !== into.width || part.height !== into.height;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, from);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to);
    gl.blitFramebuffer(part.x, part.y, part.x + part.width, part.y + part.height, into.x, into.y, into.x + into.width, into.y + into.height, gl.COLOR_BUFFER_BIT, isStretched ? gl.LINEAR : gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /** Keeps what the element shows there. False without room. */
  function keep(key: string | undefined, look: string, place: CanvasPlace, part: ElementPart): boolean {
    kept = undefined;
    if (!hasRoom || part.width <= 0 || part.height <= 0) return false;
    if (store?.width !== gl.drawingBufferWidth || store.height !== gl.drawingBufferHeight) makeStore();
    if (!store) return false;
    gl.disable(gl.SCISSOR_TEST);
    copy(null, store.framebuffer, part);
    gl.enable(gl.SCISSOR_TEST);
    kept = { key, look, place, part };
    return true;
  }

  return {
    get bytes() {
      return store ? store.width * store.height * 4 : 0;
    },

    /** Shows it on the element. False when it has to be drawn, because the key, which says all it depends on, is another one. */
    show(key: string): boolean {
      if (kept?.key !== key) return false;
      copy(store!.framebuffer, null, kept.part);
      return true;
    },

    /**
     * While the view moves: shows the kept pixels moved or stretched, and has only what is new drawn with `paint`, at the place
     * and in the part that it is given. `look` is the key without the place. Moved pixels stay whole ones, so what is
     * shown can be half a pixel beside `place`. False when all has to be drawn.
     */
    showMoved(look: string, place: CanvasPlace, partAt: (place: CanvasPlace) => ElementPart, paint: (place: CanvasPlace, part: ElementPart) => void): boolean {
      if (kept?.look !== look || kept.place.scale <= 0 || store?.width !== gl.drawingBufferWidth || store.height !== gl.drawingBufferHeight) return false;
      const part = partAt(place), by = place.scale / kept.place.scale;
      if (part.width <= 0 || part.height <= 0 || by > MOST_STRETCH || by < 1 / MOST_STRETCH) return false;
      const isMoved = by === 1;
      let shown = isMoved ? { ...place, offsetX: kept.place.offsetX + Math.round(place.offsetX - kept.place.offsetX), offsetY: kept.place.offsetY + Math.round(place.offsetY - kept.place.offsetY) } : place;
      let into = movedPart(kept.part, kept.place, shown, store.height);
      let missing = partsWithout(part, into);
      if (missing.reduce((sum, { width, height }) => sum + width * height, 0) > MOST_NEW_SHARE * part.width * part.height) {
        if (by >= 1 || isMoved) return false;
        const [middleX, middleY] = [store.width / 2, store.height / 2];
        const ahead = { scale: place.scale / AHEAD, offsetX: middleX + (place.offsetX - middleX) / AHEAD, offsetY: middleY + (place.offsetY - middleY) / AHEAD };
        paint(ahead, partAt(ahead));
        const isKept = keep(undefined, look, ahead, partAt(ahead));
        gl.disable(gl.SCISSOR_TEST);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.enable(gl.SCISSOR_TEST);
        if (!isKept) return false;
        shown = place;
        into = movedPart(kept.part, ahead, place, store.height);
        missing = partsWithout(part, into);
      }
      gl.scissor(part.x, part.y, part.width, part.height);
      copy(store.framebuffer, null, kept.part, into);
      for (const one of missing) paint(shown, one);
      if (isMoved && missing.length > 0) keep(undefined, look, shown, part);
      lastKey = undefined;
      return true;
    },

    /**
     * Call it once it is drawn on the element. It is kept when it is drawn for the second time, or `canMove` and only its place is another one than
     * before: while a slider changes it, each one is shown only once.
     */
    drawn(key: string, look: string, place: CanvasPlace, part: ElementPart, canMove: boolean): void {
      const isAgain = key === lastKey || (canMove && look === lastLook);
      [lastKey, lastLook] = [key, look];
      kept = undefined;
      if (isAgain) keep(key, look, place, part);
    },

    release,
  };
}

/** Where a part of the element is once the canvas has moved, in whole pixels. Places are measured from the top, parts from below. */
export function movedPart({ x, y, width, height }: ElementPart, from: CanvasPlace, to: CanvasPlace, elementHeight: number): ElementPart {
  const by = to.scale / from.scale;
  const across = (at: number) => Math.round((at - from.offsetX) * by + to.offsetX);
  const up = (at: number) => Math.round(elementHeight - ((elementHeight - at - from.offsetY) * by + to.offsetY));
  const [left, bottom] = [across(x), up(y)];
  return { x: left, y: bottom, width: across(x + width) - left, height: up(y + height) - bottom };
}

/** What of the first part lies outside of the second one, in at most four pieces. */
export function partsWithout({ x, y, width, height }: ElementPart, hole: ElementPart): ElementPart[] {
  const [left, right] = [Math.max(x, hole.x), Math.min(x + width, hole.x + hole.width)];
  const [bottom, top] = [Math.max(y, hole.y), Math.min(y + height, hole.y + hole.height)];
  if (left >= right || bottom >= top) return [{ x, y, width, height }];
  return [
    { x, y, width, height: bottom - y }, { x, y: top, width, height: y + height - top },
    { x, y: bottom, width: left - x, height: top - bottom }, { x: right, y: bottom, width: x + width - right, height: top - bottom },
  ].filter((part) => part.width > 0 && part.height > 0);
}
