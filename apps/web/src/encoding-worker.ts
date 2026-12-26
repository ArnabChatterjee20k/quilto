import { PictureEncoder } from "../../../crates/imaging/web/picture-encoder.ts";
import type { PictureSettings } from "../../../crates/imaging/web/picture-encoder.ts";

/** First the settings, then the picture's rows from top to bottom, then "finish". */
export type EncodingRequest = { readonly module: WebAssembly.Module; readonly settings: PictureSettings } | Uint8ClampedArray<ArrayBuffer> | "finish";
/** "ready" for the settings, and then what goes into the file next, for each request. */
export type EncodingAnswer = "ready" | Uint8Array<ArrayBuffer>;

let encoder: PictureEncoder;

addEventListener("message", ({ data }: MessageEvent<EncodingRequest>) => {
  if (typeof data === "object" && "module" in data) {
    void PictureEncoder.create(data.module, data.settings).then((created) => {
      encoder = created;
      postMessage("ready" satisfies EncodingAnswer);
    }).catch((error: unknown) => setTimeout(() => { // As an error of the worker, which whoever started it hears.
      throw error;
    }));
    return;
  }
  const bytes = data === "finish" ? encoder.finish() : encoder.writeStrip(data);
  postMessage(bytes satisfies EncodingAnswer, { transfer: [bytes.buffer] });
});
