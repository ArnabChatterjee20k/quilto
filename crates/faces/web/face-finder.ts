/** Finds faces in small pictures. Runs in a worker, a page or Node. */

/** In pixels, from the forehead to the chin. It can reach outside the picture. */
export interface FoundFace {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

type FacesExports = {
  memory: WebAssembly.Memory;
  pixel_buffer(bytes: number): number;
  find_faces(width: number, height: number): number;
  boxes(): number;
};

export class FaceFinder {
  readonly #wasm: FacesExports;

  /** `module` is the compiled `quilto_faces.wasm`. */
  static async create(module: WebAssembly.Module): Promise<FaceFinder> {
    const instance = await WebAssembly.instantiate(module, {});
    return new FaceFinder(instance.exports as FacesExports);
  }

  private constructor(wasm: FacesExports) {
    this.#wasm = wasm;
  }

  /** `rgba` is as `getImageData` gives it. The most certain face comes first. */
  find(rgba: Uint8Array | Uint8ClampedArray, width: number, height: number): FoundFace[] {
    if (rgba.length !== width * height * 4) throw new RangeError(`${rgba.length} bytes are not ${width} x ${height} pixels`);
    const at = this.#wasm.pixel_buffer(rgba.length) >>> 0;
    new Uint8Array(this.#wasm.memory.buffer).set(rgba, at);
    const count = this.#wasm.find_faces(width, height);
    const boxes = new Float32Array(this.#wasm.memory.buffer, this.#wasm.boxes() >>> 0, count * 4);
    return Array.from({ length: count }, (_, i) => ({ x: boxes[i * 4]!, y: boxes[i * 4 + 1]!, width: boxes[i * 4 + 2]!, height: boxes[i * 4 + 3]! }));
  }
}
