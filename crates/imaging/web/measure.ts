/**
 * Encodes an A2 picture at 300 DPI in a Chromium worker, lets Chromium decode the
 * file, and compares the pixels. `node web/measure.ts`, after building the wasm in
 * release mode.
 */
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { stripTypeScriptTypes } from "node:module";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const wasm = fileURLToPath(new URL("../../../target/wasm32-unknown-unknown/release/quilto_imaging.wasm", import.meta.url));

/** Runs in the worker, so it may not use anything from outside itself. */
async function measureInWorker(): Promise<void> {
  const { PictureEncoder } = (await import("/picture-encoder.js" as string)) as typeof import("./picture-encoder.ts");
  const module = await WebAssembly.compileStreaming(fetch("/imaging.wasm"));
  const [width, height, stripRows] = [4961, 7016, 64];
  const strip = (top: number): Uint8Array => {
    const rows = Math.min(stripRows, height - top);
    const rgba = new Uint8Array(width * rows * 4);
    let state = top + 1;
    for (let at = 0; at < rgba.length; at += 4) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      const [x, y] = [(at / 4) % width, top + Math.floor(at / 4 / width)];
      const grain = state >>> 29;
      rgba[at] = 127 + 100 * Math.sin(x / 180) * Math.cos(y / 250) + grain;
      rgba[at + 1] = 127 + 100 * Math.sin(x / 260 + 1) * Math.cos(y / 370) + grain;
      rgba[at + 2] = 127 + 100 * Math.sin(x / 90 + 2) * Math.cos(y / 130) + grain;
      rgba[at + 3] = 255;
    }
    return rgba;
  };
  const results: string[] = [];
  for (const format of ["png", "jpeg"] as const) {
    const size = { width, height, dpi: 300 };
    const encoder = await PictureEncoder.create(module, format === "png" ? { ...size, format } : { ...size, format, quality: 92, background: 0xffffff });
    const parts: BlobPart[] = [];
    let encoding = 0;
    let slowest = 0;
    for (let top = 0; top < height; top += stripRows) {
      const rgba = strip(top);
      const start = performance.now();
      parts.push(encoder.writeStrip(rgba));
      const took = performance.now() - start;
      encoding += took;
      slowest = Math.max(slowest, took);
    }
    parts.push(encoder.finish());
    const file = new Blob(parts, { type: `image/${format}` });
    const image = await createImageBitmap(file);
    if (image.width !== width || image.height !== height) throw new Error(`decoded as ${image.width} x ${image.height}`);
    let mostOff = 0;
    for (let top = 0; top < height; top += stripRows) {
      const wanted = strip(top);
      const rows = wanted.length / width / 4;
      const context = new OffscreenCanvas(width, rows).getContext("2d", { willReadFrequently: true })!;
      context.drawImage(image, 0, -top);
      const seen = context.getImageData(0, 0, width, rows).data;
      for (let at = 0; at < seen.length; at++) mostOff = Math.max(mostOff, Math.abs(seen[at]! - wanted[at]!));
    }
    image.close();
    results.push(
      `${format}: ${Math.round(encoding)} ms, slowest strip ${Math.round(slowest)} ms, ${file.size} bytes, ` +
        `wasm memory ${encoder.memoryBytes} bytes, pixels differ by at most ${mostOff} of 255`,
    );
  }
  postMessage(results);
}

const pages: Record<string, [string, string | Buffer]> = {
  "/": ["text/html", "<!doctype html>"],
  "/worker.js": ["text/javascript", `(${measureInWorker})().catch((error) => postMessage([String(error)]));`],
  "/picture-encoder.js": ["text/javascript", stripTypeScriptTypes(await readFile(new URL("picture-encoder.ts", import.meta.url), "utf8"))],
  "/imaging.wasm": ["application/wasm", await readFile(wasm)],
};
const server = createServer((request, response) => {
  const [type, body] = pages[request.url ?? ""] ?? ["text/plain", ""];
  response.writeHead(200, { "content-type": type }).end(body);
});
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
const address = server.address();
if (address === null || typeof address === "string") throw new Error("no port");
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${address.port}/`);
  const results = await page.evaluate(
    () =>
      new Promise<string[]>((resolve, reject) => {
        const worker = new Worker("/worker.js", { type: "module" });
        worker.onmessage = ({ data }) => resolve(data);
        worker.onerror = (event) => reject(new Error(event.message));
      }),
  );
  console.log(results.join("\n"));
} finally {
  await browser.close();
  server.close();
}
