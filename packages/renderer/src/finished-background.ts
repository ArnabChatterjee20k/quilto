/** A part of the element in device pixels, from its lower left corner. */
export interface ElementPart {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export type FinishedBackground = ReturnType<typeof createFinishedBackground>;

/**
 * Keeps the pixels of the background and the pattern on it, for the frames in which only photos change. Both can take
 * the graphics many times longer than everything else in a frame, and the copy is exact.
 */
export function createFinishedBackground(gl: WebGL2RenderingContext) {
  let kept: { readonly key: string; readonly part: ElementPart; readonly framebuffer: WebGLFramebuffer; readonly pixels: WebGLRenderbuffer } | undefined;
  let lastKey: string | undefined;

  function release(): void {
    if (!kept) return;
    gl.deleteFramebuffer(kept.framebuffer);
    gl.deleteRenderbuffer(kept.pixels);
    kept = undefined;
  }

  function copy(from: WebGLFramebuffer | null, to: WebGLFramebuffer | null, source: ElementPart, { x, y }: Pick<ElementPart, "x" | "y">): void {
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, from);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to);
    gl.blitFramebuffer(source.x, source.y, source.x + source.width, source.y + source.height, x, y, x + source.width, y + source.height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  return {
    get bytes() {
      return kept ? kept.part.width * kept.part.height * 4 : 0;
    },

    /** Shows it on the element. False when it has to be drawn, because the key, which says all it depends on, is another one. */
    show(key: string): boolean {
      if (kept?.key !== key) return false;
      const { part, framebuffer } = kept;
      copy(framebuffer, null, { ...part, x: 0, y: 0 }, part);
      return true;
    },

    /** Call it once it is drawn on the element. It is kept when it is drawn for the second time: while the view moves or a slider changes it, each one is shown only once. */
    drawn(key: string, part: ElementPart): void {
      const isAgain = key === lastKey;
      lastKey = key;
      if (!isAgain || part.width <= 0 || part.height <= 0) return release();
      if (kept?.part.width !== part.width || kept.part.height !== part.height) {
        release();
        const [framebuffer, pixels] = [gl.createFramebuffer(), gl.createRenderbuffer()];
        gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
        gl.bindRenderbuffer(gl.RENDERBUFFER, pixels);
        gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, part.width, part.height);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, pixels);
        kept = { key, part, framebuffer, pixels };
      } else kept = { ...kept, key, part };
      gl.disable(gl.SCISSOR_TEST);
      copy(null, kept.framebuffer, part, { x: 0, y: 0 });
      gl.enable(gl.SCISSOR_TEST);
    },

    release,
  };
}
