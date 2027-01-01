import * as ort from "onnxruntime-web/webgpu";
import runtimeUrl from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url";

/** AnimeGANv3 by Asher Chan, for non-commercial use only. Another model needs another name, because a kept one is never asked for again. */
const MODEL = { name: "anime-ad950eab.onnx", bytes: 6_971_598, sha256: "ad950eabe2a556424b1cacf0f4b7847777ea44033482e673771da878054c1e37" };
const CACHE = "quilto-anime-model";
/** The longer side of what it paints, in pixels. Twice as much takes four times as long. */
const MODEL_SIZE = 1024;
/** It halves the picture a few times, so its sides have to be multiples of this. */
const STEP = 32;

export interface AnimeModel {
  paint(photo: OffscreenCanvas): Promise<OffscreenCanvas>;
}

/** Downloads it the first time, and keeps it in the browser. `onProgress` gets how much of it is there, from 0 to 1. */
export async function loadAnimeModel(onProgress: (share: number) => void): Promise<AnimeModel> {
  ort.env.wasm.wasmPaths = { wasm: runtimeUrl };
  ort.env.wasm.numThreads = 1; // More need headers that the website can't send.
  const model = await readModel(onProgress);
  const session = await ort.InferenceSession.create(model, { executionProviders: ["webgpu", "wasm"], logSeverityLevel: 3 });
  return { paint: (photo) => paint(session, photo) };
}

async function readModel(onProgress: (share: number) => void): Promise<Uint8Array> {
  const address = new URL(`${import.meta.env.BASE_URL}models/${MODEL.name}`, location.origin).href;
  // The storage doesn't work in some private windows. Then it is downloaded each time.
  const cache = await caches.open(CACHE).catch(() => undefined);
  const kept = await cache?.match(address).catch(() => undefined);
  if (kept) {
    const model = new Uint8Array(await kept.arrayBuffer());
    if (await isRight(model)) return model;
  }
  const model = await download(address, onProgress);
  if (!(await isRight(model))) throw new Error("This isn't the model");
  await cache?.put(address, new Response(model as Uint8Array<ArrayBuffer>)).catch(() => {}); // No room for it.
  for (const { url } of (await cache?.keys().catch(() => [])) ?? []) if (url !== address) await cache!.delete(url);
  return model;
}

async function download(address: string, onProgress: (share: number) => void): Promise<Uint8Array> {
  const answer = await fetch(address);
  if (!answer.ok || !answer.body) throw new Error(`The model's address answered ${answer.status}`);
  const model = new Uint8Array(MODEL.bytes), reader = answer.body.getReader();
  for (let length = 0; ; ) {
    const { done, value } = await reader.read();
    if (done) return model.subarray(0, length);
    if (length + value.length > model.length) throw new Error("This is larger than the model");
    model.set(value, length);
    onProgress((length += value.length) / model.length);
  }
}

async function isRight(model: Uint8Array): Promise<boolean> {
  if (model.length !== MODEL.bytes) return false;
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", model as Uint8Array<ArrayBuffer>));
  return Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join("") === MODEL.sha256;
}

async function paint(session: ort.InferenceSession, photo: OffscreenCanvas): Promise<OffscreenCanvas> {
  const scale = Math.min(1, MODEL_SIZE / Math.max(photo.width, photo.height));
  const inSteps = (length: number) => Math.max(STEP, Math.round((length * scale) / STEP) * STEP);
  const [width, height] = [inSteps(photo.width), inSteps(photo.height)];
  const small = new OffscreenCanvas(width, height), context = small.getContext("2d", { willReadFrequently: true })!;
  context.imageSmoothingQuality = "high";
  context.drawImage(photo, 0, 0, width, height);
  const picture = context.getImageData(0, 0, width, height), { data } = picture, colors = new Float32Array(width * height * 3);
  for (let i = 0, at = 0; i < data.length; i += 4) for (let part = 0; part < 3; part++) colors[at++] = data[i + part]! / 127.5 - 1;
  const input = new ort.Tensor("float32", colors, [1, height, width, 3]);
  const painted = (await session.run({ [session.inputNames[0]!]: input }))[session.outputNames[0]!]!;
  const result = (await painted.getData()) as Float32Array;
  painted.dispose();
  if (result.length !== colors.length) throw new Error("The model gave a picture of another size");
  for (let i = 0, at = 0; i < data.length; i += 4) for (let part = 0; part < 3; part++) data[i + part] = (result[at++]! + 1) * 127.5; // Rounded and limited by the array.
  context.putImageData(picture, 0, 0);
  // Back to the photo's own proportions.
  const whole = new OffscreenCanvas(Math.max(1, Math.round(photo.width * scale)), Math.max(1, Math.round(photo.height * scale)));
  const wholeContext = whole.getContext("2d")!;
  wholeContext.imageSmoothingQuality = "high";
  wholeContext.drawImage(small, 0, 0, whole.width, whole.height);
  return whole;
}
