import { PictureEncoder } from "../../../crates/imaging/web/picture-encoder.ts";
import type { PictureSettings } from "../../../crates/imaging/web/picture-encoder.ts";
import type { EncodingAnswer, EncodingRequest } from "./encoding-worker.ts";
import { adjustingWorkersFor } from "./photo-adjusting.ts";

/** After so long, a worker that hasn't started isn't worth more waiting. A browser can hold one back without a word. */
const MOST_STARTING_MS = 1000;

export interface PictureEncoding {
  /** Takes the next rows along. Resolves when there is room for more, so that drawing doesn't get too far ahead. */
  write(rgba: Uint8ClampedArray<ArrayBuffer>): Promise<void>;
  finish(): Promise<void>;
  dispose(): void;
}

/**
 * Encodes a picture beside the drawing, in a worker with this script. Small pictures are encoded in between instead, and so are all when the worker doesn't
 * start or no bytes may wait for it. The file is the same. `onBytes` gets it in order.
 */
export async function startEncoding(module: WebAssembly.Module, settings: PictureSettings, onBytes: (bytes: Uint8Array<ArrayBuffer>) => void, workerUrl: string | undefined, mostWaitingBytes: number): Promise<PictureEncoding> {
  if (workerUrl !== undefined && mostWaitingBytes > 0 && adjustingWorkersFor(settings, false) > 0) {
    const encoding = await encodeBeside(workerUrl, module, settings, onBytes, mostWaitingBytes);
    if (encoding) return encoding;
  }
  const encoder = await PictureEncoder.create(module, settings);
  return {
    write: async (rgba) => onBytes(encoder.writeStrip(rgba)),
    finish: async () => onBytes(encoder.finish()),
    dispose() {},
  };
}

/** Undefined when the worker doesn't start, or not soon. */
async function encodeBeside(workerUrl: string, module: WebAssembly.Module, settings: PictureSettings, onBytes: (bytes: Uint8Array<ArrayBuffer>) => void, mostWaitingBytes: number): Promise<PictureEncoding | undefined> {
  const worker = new Worker(workerUrl, { type: "module" });
  /** The sizes of what it hasn't answered yet. */
  const waiting: number[] = [];
  let waitingBytes = 0;
  let failure: unknown;
  let wake = () => {};
  const fail = (error: unknown) => {
    failure ??= error;
    worker.terminate();
    wake();
  };
  worker.onerror = (event) => {
    event.preventDefault(); // Or it would end the whole save before it is said why.
    fail(new Error(event.message || "The encoding stopped"));
  };
  const ask = (request: EncodingRequest, bytes: number, transfer: Transferable[] = []) => {
    if (failure !== undefined) throw failure;
    waiting.push(bytes);
    waitingBytes += bytes;
    worker.postMessage(request, transfer);
  };
  const answered = async (isEnough: () => boolean) => {
    while (failure === undefined && !isEnough()) await new Promise<void>((resolve) => (wake = resolve));
    if (failure !== undefined) throw failure;
  };
  worker.onmessage = ({ data }: MessageEvent<EncodingAnswer>) => {
    if (failure !== undefined) return;
    waitingBytes -= waiting.shift()!;
    try {
      if (data !== "ready") onBytes(data);
      wake();
    } catch (error) { // Such as a full disk.
      fail(error);
    }
  };
  const timer = setTimeout(() => fail(new Error("The encoding didn't start")), MOST_STARTING_MS);
  try {
    ask({ module, settings }, 0);
    await answered(() => waiting.length === 0);
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
  return {
    async write(rgba) {
      const { length } = rgba;
      ask(rgba, length, [rgba.buffer]);
      await answered(() => waitingBytes <= mostWaitingBytes);
    },
    async finish() {
      ask("finish", 0);
      await answered(() => waiting.length === 0);
    },
    dispose: () => worker.terminate(),
  };
}
