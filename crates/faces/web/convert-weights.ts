// Writes the weights in YuNet's ONNX file into weights.f16, in the order in which `Network` reads them.
// Usage: node crates/faces/web/convert-weights.ts yunet_n_dynamic.onnx. The README says where that file comes from.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** The fields of one protobuf message: whole numbers, and bytes for everything else. */
function* fieldsOf(bytes: Uint8Array): Generator<[field: number, value: number | Uint8Array]> {
  let at = 0;
  const varint = () => {
    let [value, scale] = [0, 1];
    for (;;) {
      const byte = bytes[at++]!;
      value += (byte & 127) * scale;
      if (byte < 128) return value;
      scale *= 128;
    }
  };
  while (at < bytes.length) {
    const key = varint();
    const [field, type] = [key >> 3, key & 7];
    if (type === 0) yield [field, varint()];
    else {
      const length = type === 2 ? varint() : type === 1 ? 8 : 4;
      yield [field, bytes.subarray(at, (at += length))];
    }
  }
}
const inside = (bytes: Uint8Array, wanted: number) => [...fieldsOf(bytes)].filter(([field]) => field === wanted).map(([, value]) => value as Uint8Array);
const textOf = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

/** The bits of a 16-bit floating point number. Rounding up carries over into the exponent, as it should. */
function halfOf(number: number): number {
  const size = Math.abs(number);
  if (!(size < 65504)) throw new Error(`${number} is too large`);
  const exponent = Math.max(-14, Math.floor(Math.log2(size)));
  const bits = size < 2 ** -14 ? Math.round(size * 2 ** 24) : (exponent + 15) * 1024 + Math.round((size / 2 ** exponent - 1) * 1024);
  return (number < 0 ? 0x8000 : 0) + bits;
}

const graph = inside(new Uint8Array(readFileSync(process.argv[2]!)), 7)[0]!;
const tensors = new Map(inside(graph, 5).map((tensor) => [textOf(inside(tensor, 8)[0]!), inside(tensor, 9)[0]]));
/** Weights and biases of every convolution, in the order in which they run. */
const convolutions = inside(graph, 1).filter((node) => textOf(inside(node, 4)[0]!) === "Conv")
  .map((node) => inside(node, 1).slice(1).map((name) => new Float32Array(tensors.get(textOf(name))!.slice().buffer)));

const LEVELS = 3;
/** The first convolution and 17 pairs. */
const shared = convolutions.slice(0, 1 + 2 * 17);
/** Three pairs each for "a face", its box, "something" and five points in it. The points aren't used. */
const heads = convolutions.slice(shared.length);
if (heads.length !== 4 * LEVELS * 2) throw new Error("This is not the expected network");
const [CLASS, BOX, OBJECT] = [0, 1, 2];

const numbers = shared.flat().flatMap((part) => [...part]);
for (let level = 0; level < LEVELS; level++) {
  // One pair with 6 outputs instead of three pairs gives the same results.
  const pairs = [CLASS, OBJECT, BOX].map((kind) => [0, 1].map((step) => heads[(kind * LEVELS + level) * 2 + step]!));
  for (const step of [0, 1]) for (const part of [0, 1]) for (const pair of pairs) numbers.push(...pair[step]![part]!);
}
const bytes = new DataView(new ArrayBuffer(numbers.length * 2));
numbers.forEach((number, i) => bytes.setUint16(i * 2, halfOf(number), true));
writeFileSync(join(import.meta.dirname, "../src/weights.f16"), bytes);
console.log(`${numbers.length} numbers in weights.f16`);
