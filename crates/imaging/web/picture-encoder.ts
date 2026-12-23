/** Writes a PNG or JPEG from strips of pixels. Runs in a worker, a page or Node. */

export type PictureSettings = {
  width: number;
  height: number;
  /** Pixels per inch, which decides the printed size. */
  dpi: number;
} & (
  | { format: "png" }
  /** `quality` is 1 to 100. Pixels are laid over `background`, 0xRRGGBB. */
  | { format: "jpeg"; quality: number; background: number }
);

type ImagingExports = {
  memory: WebAssembly.Memory;
  start_png(width: number, height: number, dpi: number): number;
  start_jpeg(width: number, height: number, dpi: number, quality: number, background: number): number;
  strip_buffer(bytes: number): number;
  write_strip(): number;
  finish(): number;
  output_ptr(): number;
  output_len(): number;
};

export class PictureEncoder {
  readonly #wasm: ImagingExports;

  /**
   * `module` is the compiled `quilto_imaging.wasm`. Every encoder gets its own copy
   * of the memory, which is freed with the encoder.
   */
  static async create(module: WebAssembly.Module, settings: PictureSettings): Promise<PictureEncoder> {
    const instance = await WebAssembly.instantiate(module, {});
    return new PictureEncoder(instance.exports as ImagingExports, settings);
  }

  private constructor(wasm: ImagingExports, settings: PictureSettings) {
    this.#wasm = wasm;
    const { width, height, dpi } = settings;
    // Wasm would silently wrap or round numbers that are not 32-bit whole numbers.
    checkWholeNumber("width", width, 0xffffffff);
    checkWholeNumber("height", height, 0xffffffff);
    checkWholeNumber("dpi", dpi, 0xffffffff);
    if (settings.format === "png") {
      this.#output(wasm.start_png(width, height, dpi));
    } else {
      checkWholeNumber("quality", settings.quality, 0xffffffff);
      checkWholeNumber("background", settings.background, 0xffffff);
      this.#output(wasm.start_jpeg(width, height, dpi, settings.quality, settings.background));
    }
  }

  /**
   * Adds whole rows of straight RGBA, as `getImageData` gives them (WebGL's
   * `readPixels` may give premultiplied ones). Returns the file bytes that are
   * ready, possibly none; write them out in order.
   */
  writeStrip(rgba: Uint8Array | Uint8ClampedArray): Uint8Array<ArrayBuffer> {
    const at = this.#wasm.strip_buffer(rgba.length) >>> 0;
    if (at === 0) throw new Error(`no memory for a strip of ${rgba.length} bytes`);
    new Uint8Array(this.#wasm.memory.buffer).set(rgba, at);
    return this.#output(this.#wasm.write_strip());
  }

  /** Returns the last bytes of the file. The encoder cannot be used afterwards. */
  finish(): Uint8Array<ArrayBuffer> {
    return this.#output(this.#wasm.finish());
  }

  /** Size of this encoder's memory, which only ever grows. */
  get memoryBytes(): number {
    return this.#wasm.memory.buffer.byteLength;
  }

  #output(failed: number): Uint8Array<ArrayBuffer> {
    const at = this.#wasm.output_ptr() >>> 0;
    const bytes = new Uint8Array(this.#wasm.memory.buffer, at, this.#wasm.output_len()).slice() as Uint8Array<ArrayBuffer>;
    if (failed) throw new Error(new TextDecoder().decode(bytes));
    return bytes;
  }
}

function checkWholeNumber(name: string, value: number, max: number): void {
  if (!Number.isInteger(value) || value < 0 || value > max) {
    throw new RangeError(`${name} is ${value}; it must be a whole number from 0 to ${max}`);
  }
}
