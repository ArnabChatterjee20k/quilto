/** A part of the element in device pixels, from its lower left corner. */
export interface ElementPart {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** About 64 MB. A larger element is drawn anew in each frame. */
const MOST_PIXELS = 4096 * 4096;

export type FinishedBackground = ReturnType<typeof createFinishedBackground>;

/**
 * Keeps the pixels of the background and the pattern on it, for the frames in which only photos change. Both can take
 * the graphics many times longer than everything else in a frame, and the copy is exact. Without room for them,
 * nothing is kept.
 */
export function createFinishedBackground(gl: WebGL2RenderingContext, mostPixels = MOST_PIXELS) {
  /** As large as the element, so that it stays while the view moves. */
  let store: { readonly width: number; readonly height: number; readonly framebuffer: WebGLFramebuffer; readonly pixels: WebGLRenderbuffer } | undefined;
  let kept: { readonly key: string; readonly part: ElementPart } | undefined;
  let lastKey: string | undefined;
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

  function copy(from: WebGLFramebuffer | null, to: WebGLFramebuffer | null, { x, y, width, height }: ElementPart): void {
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, from);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to);
    gl.blitFramebuffer(x, y, x + width, y + height, x, y, x + width, y + height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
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

    /** Call it once it is drawn on the element. It is kept when it is drawn for the second time: while the view moves or a slider changes it, each one is shown only once. */
    drawn(key: string, part: ElementPart): void {
      const isAgain = key === lastKey;
      lastKey = key;
      kept = undefined;
      if (!isAgain || !hasRoom || part.width <= 0 || part.height <= 0) return;
      if (store?.width !== gl.drawingBufferWidth || store.height !== gl.drawingBufferHeight) makeStore();
      if (!store) return;
      gl.disable(gl.SCISSOR_TEST);
      copy(null, store.framebuffer, part);
      gl.enable(gl.SCISSOR_TEST);
      kept = { key, part };
    },

    release,
  };
}
