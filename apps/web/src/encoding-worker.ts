import { PictureEncoder } from "../../../crates/imaging/web/picture-encoder.ts";
import type { PictureSettings } from "../../../crates/imaging/web/picture-encoder.ts";

let encoder: Promise<PictureEncoder>;
addEventListener("message", async ({ data }: MessageEvent<{ module: WebAssembly.Module; settings: PictureSettings } | Uint8ClampedArray<ArrayBuffer> | "finish">) => {
  if (typeof data === "object" && "module" in data) return void (encoder = PictureEncoder.create(data.module, data.settings));
  const bytes = data === "finish" ? (await encoder).finish() : (await encoder).writeStrip(data);
  postMessage(bytes, { transfer: [bytes.buffer] });
});
