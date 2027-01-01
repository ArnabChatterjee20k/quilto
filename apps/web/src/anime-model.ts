import type { FaceBox } from "@quilto/engine";
import * as ort from "onnxruntime-web/webgpu";
import runtimeUrl from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url";
import { models, type ModelFile, type ModelStyle } from "./anime-models.ts";
import { keepSkinTone } from "./skin-tone.ts";

const CACHE = "quilto-anime-model";
/** The longer side of what a model paints, in pixels. Twice as much takes four times as long. */
const PHOTO_SIZE = 1024;
/** They halve the picture a few times, so its sides have to be multiples of this. */
const STEP = 32;
/** What the models for heads were made for. */
const HEAD_SIZE = 288;
/** How much of a head's square its face box takes. */
const FACE_IN_HEAD = 0.56;

export interface AnimeModel {
  /** `faces` are in pixels of `photo`. */
  paint(photo: OffscreenCanvas, faces: readonly FaceBox[]): Promise<OffscreenCanvas>;
}

/** Downloads it the first time, and keeps it in the browser. `onProgress` gets how much of it is there, from 0 to 1. */
export async function loadAnimeModel(style: ModelStyle, onProgress: (share: number) => void): Promise<AnimeModel> {
  ort.env.wasm.wasmPaths = { wasm: runtimeUrl };
  ort.env.wasm.numThreads = 1; // More need headers that the website can't send.
  const { photo, head }: { readonly photo: ModelFile; readonly head?: ModelFile } = models[style];
  const files = head ? [photo, head] : [photo], loaded = files.map(() => 0), all = files.reduce((sum, { bytes }) => sum + bytes, 0);
  const read = await Promise.all(files.map((file, i) => readModel(file, (bytes) => {
    loaded[i] = bytes;
    onProgress(loaded.reduce((sum, each) => sum + each, 0) / all);
  })));
  const sessions: ort.InferenceSession[] = [];
  for (const model of read) sessions.push(await ort.InferenceSession.create(model, { executionProviders: ["webgpu", "wasm"], logSeverityLevel: 3 }));
  const [forPhoto, forHeads] = sessions;
  return {
    async paint(source, faces) {
      const scale = Math.min(1, PHOTO_SIZE / Math.max(source.width, source.height));
      const inSteps = (length: number) => Math.max(STEP, Math.round((length * scale) / STEP) * STEP);
      const small = drawnAt(source, inSteps(source.width), inSteps(source.height));
      const painted = await redraw(forPhoto!, small);
      if (forHeads) {
        const [across, down] = [small.width / source.width, small.height / source.height];
        const placed = faces.map(({ x, y, width, height }) => ({ x: x * across, y: y * down, width: width * across, height: height * down }));
        for (const face of placed) await redrawHead(forHeads, small, painted, face);
        keepSkinTone(small, painted, placed);
      }
      // Back to the photo's own proportions.
      return drawnAt(painted, Math.max(1, Math.round(source.width * scale)), Math.max(1, Math.round(source.height * scale)));
    },
  };
}

function drawnAt(picture: OffscreenCanvas, width: number, height: number): OffscreenCanvas {
  const canvas = new OffscreenCanvas(width, height), context = canvas.getContext("2d", { willReadFrequently: true })!;
  context.imageSmoothingQuality = "high";
  context.drawImage(picture, 0, 0, width, height);
  return canvas;
}

async function readModel(file: ModelFile, onProgress: (bytes: number) => void): Promise<Uint8Array> {
  const address = new URL(`${import.meta.env.BASE_URL}models/${file.name}`, location.origin).href;
  // The storage doesn't work in some private windows. Then it is downloaded each time.
  const cache = await caches.open(CACHE).catch(() => undefined);
  const kept = await cache?.match(address).catch(() => undefined);
  if (kept) {
    const model = new Uint8Array(await kept.arrayBuffer());
    if (await isRight(model, file)) {
      onProgress(file.bytes);
      return model;
    }
  }
  const model = await download(address, file, onProgress);
  if (!(await isRight(model, file))) throw new Error(`${file.name} isn't the model`);
  await cache?.put(address, new Response(model as Uint8Array<ArrayBuffer>)).catch(() => {}); // No room for it.
  return model;
}

async function download(address: string, { name, bytes }: ModelFile, onProgress: (bytes: number) => void): Promise<Uint8Array> {
  const answer = await fetch(address);
  if (!answer.ok || !answer.body) throw new Error(`${name} answered ${answer.status}`);
  const model = new Uint8Array(bytes), reader = answer.body.getReader();
  for (let length = 0; ; ) {
    const { done, value } = await reader.read();
    if (done) return model.subarray(0, length);
    if (length + value.length > bytes) throw new Error(`${name} is too large`);
    model.set(value, length);
    onProgress((length += value.length));
  }
}

async function isRight(model: Uint8Array, { bytes, sha256 }: ModelFile): Promise<boolean> {
  if (model.length !== bytes) return false;
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", model as Uint8Array<ArrayBuffer>));
  return Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join("") === sha256;
}

/** AnimeGAN takes one picture of a list, with red first and from -1 to 1. DCT-Net takes the picture itself, with blue first and from 0 to 255. */
async function redraw(session: ort.InferenceSession, canvas: OffscreenCanvas): Promise<OffscreenCanvas> {
  const { width, height } = canvas, picture = canvas.getContext("2d")!.getImageData(0, 0, width, height), { data } = picture;
  const input = session.inputMetadata[0]!, isInList = input.isTensor && input.shape.length === 4;
  const [order, half, middle] = isInList ? [[0, 1, 2], 127.5, 127.5] as const : [[2, 1, 0], 1, 0] as const;
  const colors = new Float32Array(width * height * 3);
  for (let i = 0, at = 0; i < data.length; i += 4) for (const part of order) colors[at++] = (data[i + part]! - middle) / half;
  const tensor = new ort.Tensor("float32", colors, isInList ? [1, height, width, 3] : [height, width, 3]);
  const painted = (await session.run({ [session.inputNames[0]!]: tensor }))[session.outputNames[0]!]!;
  const result = (await painted.getData()) as Float32Array;
  painted.dispose();
  if (result.length !== colors.length) throw new Error("The model gave a picture of another size");
  for (let i = 0, at = 0; i < data.length; i += 4) for (const part of order) data[i + part] = result[at++]! * half + middle; // Rounded and limited by the array.
  const drawn = new OffscreenCanvas(width, height);
  drawn.getContext("2d", { willReadFrequently: true })!.putImageData(picture, 0, 0);
  return drawn;
}

/** Cuts the head out of `photo`, and lays the drawn one over `painted` with soft edges. */
async function redrawHead(session: ort.InferenceSession, photo: OffscreenCanvas, painted: OffscreenCanvas, face: FaceBox): Promise<void> {
  const side = Math.max(face.width * 1.2, face.height) / FACE_IN_HEAD;
  const [left, top] = [face.x + face.width / 2 - side / 2, face.y + face.height * 0.45 - side / 2];
  const head = new OffscreenCanvas(HEAD_SIZE, HEAD_SIZE), context = head.getContext("2d", { willReadFrequently: true })!;
  context.fillStyle = "#fff";
  context.fillRect(0, 0, HEAD_SIZE, HEAD_SIZE);
  context.imageSmoothingQuality = "high";
  context.setTransform(HEAD_SIZE / side, 0, 0, HEAD_SIZE / side, (-left * HEAD_SIZE) / side, (-top * HEAD_SIZE) / side);
  context.drawImage(photo, 0, 0);
  const drawn = await redraw(session, head), edges = drawn.getContext("2d")!, half = HEAD_SIZE / 2;
  const fade = edges.createRadialGradient(half, half, HEAD_SIZE * 0.33, half, half, HEAD_SIZE * 0.49);
  fade.addColorStop(0, "#000");
  fade.addColorStop(1, "transparent");
  edges.globalCompositeOperation = "destination-in";
  edges.fillStyle = fade;
  edges.fillRect(0, 0, HEAD_SIZE, HEAD_SIZE);
  const target = painted.getContext("2d")!;
  target.imageSmoothingQuality = "high";
  target.drawImage(drawn, left, top, side, side);
}
