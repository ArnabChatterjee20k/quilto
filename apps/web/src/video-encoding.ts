import type { PictureSize } from "./picture.ts";
import { videoBytes, videoColors } from "./video-colors.ts";
import { mp4File } from "./video-file.ts";
import type { EncodedPicture } from "./video-file.ts";

export interface VideoKind extends PictureSize {
  readonly picturesPerSecond: number;
  readonly bitsPerSecond: number;
}

/** H.264 at level 4, the best profile first. Every phone and social app takes it. */
const CODECS = ["avc1.640028", "avc1.4d0028", "avc1.42e028"];
/** Pictures that wait for the encoder. Each takes about 3 MB. */
const MOST_WAITING = 4;
const SECONDS_BETWEEN_KEYS = 2;

/** Nothing when this browser can't make such a video. For the page and workers. */
export async function videoConfig({ width, height, picturesPerSecond, bitsPerSecond }: VideoKind): Promise<VideoEncoderConfig | undefined> {
  if (!("VideoEncoder" in globalThis)) return undefined;
  for (const codec of CODECS) {
    const config: VideoEncoderConfig = { codec, width, height, framerate: picturesPerSecond, bitrate: bitsPerSecond, avc: { format: "avc" } };
    const answer = await VideoEncoder.isConfigSupported(config).catch(() => undefined);
    if (answer?.supported) return config;
  }
  return undefined;
}

export interface VideoEncoding {
  /** The next picture, as opaque RGBA pixels. Waits while too many are still being worked on. `isFresh` leaves no trace of what was there before. */
  add(rgba: Uint8ClampedArray, isFresh?: boolean): Promise<void>;
  finish(): Promise<Blob>;
  /** Also after an error. */
  stop(): void;
}

export function createVideoEncoding(config: VideoEncoderConfig, { width, height, picturesPerSecond }: VideoKind): VideoEncoding {
  const pictures: EncodedPicture[] = [];
  const bytes = new Uint8Array(videoBytes({ width, height }));
  let description: AllowSharedBufferSource | undefined;
  let problem: DOMException | undefined;
  let count = 0;
  const lengthOfOne = 1e6 / picturesPerSecond;
  const encoder = new VideoEncoder({
    output(chunk, about) {
      description ??= about?.decoderConfig?.description;
      const bytes = new Uint8Array(chunk.byteLength);
      chunk.copyTo(bytes);
      pictures.push({ bytes, isKey: chunk.type === "key", index: Math.round(chunk.timestamp / lengthOfOne) });
    },
    error: (error) => (problem = error),
  });
  encoder.configure(config);
  const check = () => {
    if (problem) throw problem;
  };
  return {
    async add(rgba, isFresh = false) {
      check();
      let a = performance.now(); const t = (name: string) => { const T = (globalThis as any).T, now = performance.now(); T[name] = (T[name] ?? 0) + now - a; a = now; };
      videoColors(rgba, { width, height }, bytes); t("d1 video colors");
      const frame = new VideoFrame(bytes, {
        format: "I420", codedWidth: width, codedHeight: height, timestamp: Math.round(count * lengthOfOne), duration: Math.round(lengthOfOne),
        colorSpace: { primaries: "bt709", transfer: "bt709", matrix: "bt709", fullRange: false },
      });
      encoder.encode(frame, { keyFrame: isFresh || count % (picturesPerSecond * SECONDS_BETWEEN_KEYS) === 0 });
      count++;
      frame.close(); t("d2 giving to the encoder");
      while (encoder.encodeQueueSize >= MOST_WAITING && !problem) await new Promise<void>((resolve) => {
        encoder.addEventListener("dequeue", () => resolve(), { once: true });
        setTimeout(resolve, 200); // An encoder that failed takes nothing more.
      }); t("e waiting for the encoder");
      check();
    },
    async finish() {
      await encoder.flush();
      check();
      encoder.close();
      if (!description || pictures.length !== count) throw new Error(`The encoder gave ${pictures.length} of ${count} pictures${description ? "" : " and no description"}`);
      return mp4File(pictures, { width, height, picturesPerSecond, description: copyOf(description) });
    },
    stop() {
      if (encoder.state !== "closed") encoder.close();
    },
  };
}

function copyOf(source: AllowSharedBufferSource): Uint8Array<ArrayBuffer> {
  const bytes = ArrayBuffer.isView(source) ? new Uint8Array(source.buffer, source.byteOffset, source.byteLength) : new Uint8Array(source);
  return new Uint8Array(bytes);
}
