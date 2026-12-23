/** `node --test web/picture-encoder.test.ts`, after building the wasm in release mode. */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { inflateSync } from "node:zlib";
import { PictureEncoder, type PictureSettings } from "./picture-encoder.ts";

const wasm = new URL("../../../target/wasm32-unknown-unknown/release/quilto_imaging.wasm", import.meta.url);
const module = await WebAssembly.compile(await readFile(wasm));

function noise(bytes: number): Uint8Array {
  let state = 1;
  return Uint8Array.from({ length: bytes }, () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) >>> 24);
}

async function encode(settings: PictureSettings, rgba: Uint8Array, stripRows: number): Promise<Buffer> {
  const encoder = await PictureEncoder.create(module, settings);
  const parts: Uint8Array[] = [];
  const stripBytes = settings.width * 4 * stripRows;
  for (let at = 0; at < rgba.length; at += stripBytes) parts.push(encoder.writeStrip(rgba.subarray(at, at + stripBytes)));
  parts.push(encoder.finish());
  return Buffer.concat(parts);
}

/** Just enough of a PNG decoder for 8-bit RGBA. */
function decodePng(file: Buffer): { width: number; height: number; pixels: Uint8Array; kinds: string[] } {
  const kinds: string[] = [];
  const compressed: Buffer[] = [];
  for (let at = 8; at < file.length; ) {
    const size = file.readUInt32BE(at);
    const kind = file.toString("latin1", at + 4, at + 8);
    kinds.push(kind);
    if (kind === "IDAT") compressed.push(file.subarray(at + 8, at + 8 + size));
    at += size + 12;
  }
  const width = file.readUInt32BE(16);
  const height = file.readUInt32BE(20);
  const lines = inflateSync(Buffer.concat(compressed));
  const rowBytes = width * 4;
  assert.equal(lines.length, (rowBytes + 1) * height);
  const pixels = new Uint8Array(rowBytes * height);
  for (let y = 0; y < height; y++) {
    const filter = lines[y * (rowBytes + 1)]!;
    for (let x = 0; x < rowBytes; x++) {
      const at = y * rowBytes + x;
      const left = x >= 4 ? pixels[at - 4]! : 0;
      const up = y > 0 ? pixels[at - rowBytes]! : 0;
      const corner = x >= 4 && y > 0 ? pixels[at - rowBytes - 4]! : 0;
      const guess = left + up - corner;
      const [toLeft, toUp, toCorner] = [Math.abs(guess - left), Math.abs(guess - up), Math.abs(guess - corner)];
      const paeth = toLeft <= toUp && toLeft <= toCorner ? left : toUp <= toCorner ? up : corner;
      const predicted = [0, left, up, (left + up) >> 1, paeth][filter]!;
      pixels[at] = lines[y * (rowBytes + 1) + 1 + x]! + predicted;
    }
  }
  return { width, height, pixels, kinds };
}

test("PNG keeps every pixel for any strip size", async () => {
  for (const [width, height] of [[1, 1], [1, 30], [30, 1], [61, 47]] as const) {
    const rgba = noise(width * height * 4);
    for (const stripRows of [1, 7, 100]) {
      const png = decodePng(await encode({ width, height, dpi: 300, format: "png" }, rgba, stripRows));
      assert.deepEqual([png.width, png.height], [width, height]);
      assert.deepEqual(png.pixels, rgba);
      assert.ok(png.kinds.includes("sRGB") && png.kinds.includes("pHYs"));
      assert.equal(png.kinds.at(-1), "IEND");
    }
  }
});

test("JPEG has the right size, resolution and ending, whatever the strips", async () => {
  const settings = { width: 61, height: 47, dpi: 300, format: "jpeg", quality: 90, background: 0xffffff } as const;
  const rgba = noise(61 * 47 * 4);
  const file = await encode(settings, rgba, 5);
  assert.deepEqual(file, await encode(settings, rgba, 47));
  assert.equal(file.readUInt16BE(14), 300);
  const frame = file.indexOf(Buffer.from([0xff, 0xc0, 0, 17, 8]));
  assert.deepEqual([file.readUInt16BE(frame + 5), file.readUInt16BE(frame + 7)], [47, 61]);
  assert.equal(file.readUInt16BE(file.length - 2), 0xffd9);
});

test("JPEG lays transparent pixels over the background colour", async () => {
  const settings = { width: 20, height: 20, dpi: 300, format: "jpeg", quality: 90 } as const;
  const filled = (pixel: number[]) => Uint8Array.from({ length: 20 * 20 * 4 }, (_, at) => pixel[at % 4]!);
  const transparent = await encode({ ...settings, background: 0x1280fa }, filled([0, 0, 0, 0]), 20);
  const opaque = await encode({ ...settings, background: 0 }, filled([0x12, 0x80, 0xfa, 255]), 20);
  assert.deepEqual(transparent, opaque);
});

test("the pixel limit of PNG does not stop a JPEG", async () => {
  for (const [width, height] of [[40_000, 30_000], [65_535, 65_535]] as const) {
    const encoder = await PictureEncoder.create(module, { width, height, dpi: 300, format: "jpeg", quality: 90, background: 0 });
    assert.ok(encoder.writeStrip(new Uint8Array(width * 4 * 8)).length > 0);
  }
});

test("bad settings are refused with a clear message", async () => {
  const png = { width: 5, height: 5, dpi: 300, format: "png" } as const;
  const jpeg = { ...png, format: "jpeg", quality: 90, background: 0 } as const;
  const refused: [PictureSettings, RegExp][] = [
    [{ ...png, width: 0 }, /at least 1 pixel/],
    [{ ...png, width: 1.5 }, /width is 1.5; it must be a whole number/],
    [{ ...png, height: -1 }, /height is -1/],
    [{ ...png, height: NaN }, /height is NaN/],
    [{ ...png, width: 2 ** 32 + 5 }, /width is 4294967301/],
    [{ ...png, width: 40_000, height: 40_000 }, /too many pixels/],
    [{ ...png, width: 2 ** 31 - 1, height: 1 }, /too many pixels/],
    [{ ...png, dpi: 0 }, /0 DPI/],
    [{ ...jpeg, height: 65_536 }, /at most 65535 pixels/],
    [{ ...jpeg, quality: 101 }, /quality is 101/],
    [{ ...jpeg, quality: 257 }, /quality is 257/],
    [{ ...jpeg, background: 0x1000000 }, /background is/],
  ];
  for (const [settings, message] of refused) {
    await assert.rejects(PictureEncoder.create(module, settings), message, JSON.stringify(settings));
  }
});

test("bad strips are refused and the picture can go on", async () => {
  const encoder = await PictureEncoder.create(module, { width: 5, height: 4, dpi: 72, format: "png" });
  const rgba = noise(5 * 4 * 4);
  const parts = [encoder.writeStrip(rgba.subarray(0, 40))];
  assert.throws(() => encoder.writeStrip(new Uint8Array(0)), /whole rows of 20 bytes/);
  assert.throws(() => encoder.writeStrip(new Uint8Array(21)), /whole rows of 20 bytes/);
  assert.throws(() => encoder.writeStrip(new Uint8Array(60)), /3 rows, but only 2 are left/);
  parts.push(encoder.writeStrip(rgba.subarray(40)), encoder.finish());
  assert.deepEqual(decodePng(Buffer.concat(parts)).pixels, rgba);
  assert.throws(() => encoder.writeStrip(rgba.subarray(0, 20)), /not being written/);
  assert.throws(() => encoder.finish(), /not being written/);
});

test("a picture with missing rows does not finish", async () => {
  const encoder = await PictureEncoder.create(module, { width: 5, height: 4, dpi: 72, format: "png" });
  encoder.writeStrip(new Uint8Array(60));
  assert.throws(() => encoder.finish(), /1 rows are missing/);
});
