/** Rows read at a time. All of a large picture would take 64 MB twice. */
const BAND_ROWS = 256;

export type BitmapUpload = (bitmap: ImageBitmap, mayBeSeeThrough: boolean, x: number, y: number, part?: { readonly top: number; readonly rows: number }) => void;

/**
 * Copies a bitmap, or some rows of it, into the bound texture, at `x` and `y`. The bitmap must come from a canvas in ordinary memory, by
 * `transferToImageBitmap`: WebKit on Linux gives the graphics card whatever was in the memory of any other bitmap before.
 * WebKit also uploads see-through bitmaps too bright, so there their pixels are read first. Whether it does is tried out
 * once, when the first one comes.
 */
export function createBitmapUpload(gl: WebGL2RenderingContext): BitmapUpload {
  let isTooBright: boolean | undefined;

  function tryOut(): boolean {
    const canvas = new OffscreenCanvas(1, 1);
    const context = canvas.getContext("2d", { willReadFrequently: true })!;
    context.fillStyle = "rgb(255 255 255 / 0.5)";
    context.fillRect(0, 0, 1, 1);
    const bitmap = canvas.transferToImageBitmap();
    const textureBefore = gl.getParameter(gl.TEXTURE_BINDING_2D) as WebGLTexture | null;
    const framebufferBefore = gl.getParameter(gl.FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
    const texture = gl.createTexture();
    const framebuffer = gl.createFramebuffer();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
    bitmap.close();
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    const pixel = new Uint8Array(4);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebufferBefore);
    gl.bindTexture(gl.TEXTURE_2D, textureBefore);
    gl.deleteFramebuffer(framebuffer);
    gl.deleteTexture(texture);
    return pixel[0]! > 190; // Half of white is 128.
  }

  return (bitmap, mayBeSeeThrough, x, y, { top: firstRow, rows } = { top: 0, rows: bitmap.height }) => {
    const { width } = bitmap;
    if (!mayBeSeeThrough || !(isTooBright ??= tryOut())) {
      gl.pixelStorei(gl.UNPACK_SKIP_ROWS, firstRow);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, width, rows, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
      gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
      return;
    }
    const context = new OffscreenCanvas(width, Math.min(BAND_ROWS, rows)).getContext("2d", { willReadFrequently: true })!;
    context.globalCompositeOperation = "copy";
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    for (let top = 0; top < rows; top += BAND_ROWS) {
      context.drawImage(bitmap, 0, -firstRow - top);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y + top, gl.RGBA, gl.UNSIGNED_BYTE, context.getImageData(0, 0, width, Math.min(BAND_ROWS, rows - top)));
    }
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  };
}
