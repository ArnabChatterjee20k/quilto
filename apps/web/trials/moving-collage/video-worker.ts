import { collagePresets, lookOf, placeLayout } from "@quilto/engine";
import type { Photo } from "@quilto/engine";
import { createRenderer, THUMBNAIL_SIZE } from "@quilto/renderer";
import { collageFrom, startingChoices } from "../../src/collage-choices.ts";
import { sampleOf } from "../../src/photo-sample.ts";
import { copyForGraphicsCard } from "../../src/picture-copy.ts";
import { mp4File } from "./mp4-file.ts";
import type { EncodedPicture } from "./mp4-file.ts";

export interface VideoRequest {
  readonly files: readonly File[];
  readonly presetId: string;
  readonly title: string;
  readonly seconds: number;
  readonly picturesPerSecond: number;
  readonly bitsPerSecond: number;
  readonly width: number;
  readonly height: number;
}

export type VideoNews =
  | { readonly progress: number; readonly what: string }
  | { readonly file: Blob; readonly times: Readonly<Record<string, number>>; readonly codec: string; readonly gpuName: string }
  | { readonly problem: string };

const tell = (news: VideoNews) => postMessage(news);

/** The best first. Level 4 takes 1080 x 1920 at 30 pictures per second. */
const CODECS = ["avc1.640028", "avc1.4d0028", "avc1.42e028", "avc1.42002a"];
/** Pictures that wait for the encoder. Each takes 8 MB or less. */
const MOST_WAITING = 4;
/** Part of the video in which photos come in, and how long one takes. */
const ARRIVING = 0.62;
const FLIGHT_SECONDS = 0.7;
const ZOOM = 0.05;

addEventListener("message", ({ data }: MessageEvent<VideoRequest>) => {
  makeVideo(data).catch((error: unknown) => tell({ problem: String(error) }));
}, { once: true });

async function makeVideo({ files, presetId, title, seconds, picturesPerSecond, bitsPerSecond, width, height }: VideoRequest): Promise<void> {
  const times: Record<string, number> = {};
  const started = performance.now();
  let from = started;
  const note = (what: string) => {
    const now = performance.now();
    times[what] = (times[what] ?? 0) + now - from;
    from = now;
  };

  const usable = await usableEncoder({ width, height, bitrate: bitsPerSecond, framerate: picturesPerSecond, avc: { format: "avc" } });
  if (!usable) return tell({ problem: "This browser can’t make H.264 videos of this size." });

  const element = new OffscreenCanvas(width, height);
  const renderer = createRenderer(element, { onRestored() {} });
  renderer.resize(width, height, 1);
  const photos: Photo[] = [];
  for (const [i, file] of files.entries()) {
    const decoded = await createImageBitmap(file);
    const scale = Math.min(1, THUMBNAIL_SIZE / Math.max(decoded.width, decoded.height));
    const small = copyForGraphicsCard(decoded, { x: 0, y: 0, width: decoded.width, height: decoded.height }, Math.max(1, Math.round(decoded.width * scale)), Math.max(1, Math.round(decoded.height * scale)));
    const size = { width: decoded.width, height: decoded.height }; // A closed bitmap has none.
    renderer.setThumbnail(`${i}`, small, size, sampleOf(small));
    photos.push({ id: `${i}`, ...size });
    decoded.close();
    small.close();
    tell({ progress: 0, what: `Photo ${i + 1} of ${files.length}` });
  }
  note("thumbnails");

  const before = { ...startingChoices, size: "Story 9:16" as const, photoIds: photos.map(({ id }) => id) };
  const collage = collageFrom({ ...before, ...lookOf(collagePresets.find(({ id }) => id === presetId)!, { ids: before.photoIds, colors: [] }) }, photos.length);
  const { photoIds, placements, angles } = placeLayout(photos, collage);
  const fit = width / collage.canvas.width;
  renderer.setView({ scale: fit * (1 + ZOOM), offsetX: 0, offsetY: 0 });
  renderer.setCollage(collage, photoIds, placements, angles);
  for (let missing = renderer.updateSharperCopies(); missing.length > 0; missing = renderer.updateSharperCopies())
    for (const copy of missing) {
      const decoded = await createImageBitmap(files[Number(copy.photoId)]!);
      const bitmap = copyForGraphicsCard(decoded, copy, copy.copyWidth, copy.copyHeight);
      decoded.close();
      while (renderer.setSharperCopy(copy, bitmap));
      bitmap.close();
    }
  note("sharper copies");

  const pictures: EncodedPicture[] = [];
  let config: VideoDecoderConfig | undefined;
  let problem: DOMException | undefined;
  const encoder = new VideoEncoder({
    output(chunk, about) {
      config ??= about?.decoderConfig;
      const bytes = new Uint8Array(chunk.byteLength);
      chunk.copyTo(bytes);
      pictures.push({ bytes, isKey: chunk.type === "key" });
    },
    error: (error) => (problem = error),
  });
  encoder.configure(usable);

  const picture = new OffscreenCanvas(width, height);
  const context = picture.getContext("2d", { alpha: false })!;
  const above = titleOn(width, height, title);
  const count = Math.round(seconds * picturesPerSecond);
  const now = { placements: placements.slice(), angles: new Float32Array(photoIds.length) };
  const order = readingOrder(placements);
  for (let i = 0; i < count; i++) {
    const second = i / picturesPerSecond;
    order.forEach((photo, turn) => {
      const start = (turn / Math.max(1, order.length - 1)) * seconds * ARRIVING;
      const left = 1 - settled((second - start) / FLIGHT_SECONDS);
      // From below, a little to one side, and turned.
      now.placements[photo * 4] = placements[photo * 4]! + left * (turn % 2 ? 0.25 : -0.25) * collage.canvas.width;
      now.placements[photo * 4 + 1] = placements[photo * 4 + 1]! + left * collage.canvas.height * 1.1;
      now.angles[photo] = (angles?.[photo] ?? 0) + left * (turn % 2 ? 28 : -28);
    });
    const scale = fit * (1 + ZOOM * smooth(i / (count - 1)));
    renderer.setView({ scale, offsetX: (width - collage.canvas.width * scale) / 2, offsetY: (height - collage.canvas.height * scale) / 2 });
    renderer.setCollage(collage, photoIds, now.placements, now.angles);
    renderer.draw();
    context.drawImage(element, 0, 0);
    if (above) context.drawImage(above, 0, 0);
    note("drawing");
    const frame = new VideoFrame(picture, { timestamp: (i * 1e6) / picturesPerSecond, duration: 1e6 / picturesPerSecond });
    encoder.encode(frame, { keyFrame: i % (picturesPerSecond * 2) === 0 });
    frame.close();
    note("handing over");
    while (encoder.encodeQueueSize >= MOST_WAITING && !problem) await new Promise((resolve) => encoder.addEventListener("dequeue", resolve, { once: true }));
    if (problem) throw problem;
    note("waiting for the encoder");
    if (i % 3 === 0) tell({ progress: i / count, what: "Video" });
  }
  await encoder.flush();
  note("waiting for the encoder");
  encoder.close();
  if (problem || !config?.description) throw problem ?? new Error("The encoder gave no description");
  const { description, colorSpace } = config;
  const file = mp4File(pictures, {
    width, height, picturesPerSecond, description: bytesIn(description), isFullRange: colorSpace?.fullRange ?? false,
    color: [colorSpace?.primaries === "smpte170m" ? 6 : 1, colorSpace?.transfer === "iec61966-2-1" ? 13 : 1, colorSpace?.matrix === "smpte170m" ? 6 : 1],
  });
  note("file");
  times.all = performance.now() - started;
  tell({ file, times, codec: usable.codec, gpuName: renderer.stats.gpuName });
  renderer.dispose();
}

async function usableEncoder(wanted: Omit<VideoEncoderConfig, "codec">): Promise<VideoEncoderConfig | undefined> {
  if (!("VideoEncoder" in self)) return undefined;
  for (const codec of CODECS) if ((await VideoEncoder.isConfigSupported({ ...wanted, codec }).catch(() => undefined))?.supported) return { ...wanted, codec };
  return undefined;
}

const bytesIn = (source: AllowSharedBufferSource) => new Uint8Array(ArrayBuffer.isView(source) ? source.buffer.slice(source.byteOffset, source.byteOffset + source.byteLength) as ArrayBuffer : (source as ArrayBuffer).slice(0));

/** From 0 to 1, a little beyond and back. */
function settled(part: number): number {
  const left = 1 - Math.min(1, Math.max(0, part));
  return 1 - left ** 3 * (1 - 1.1 * (1 - left));
}

const smooth = (part: number) => part * part * (3 - 2 * part);

function readingOrder(placements: Float32Array): number[] {
  const row = (i: number) => placements[i * 4 + 1]! + placements[i * 4 + 3]! / 2;
  return Array.from({ length: placements.length / 4 }, (_, i) => i).sort((a, b) => row(a) - row(b) || placements[a * 4]! - placements[b * 4]!);
}

/** Drawn once. In the app this is where texts, stickers and the leaf shadow go. */
function titleOn(width: number, height: number, title: string): OffscreenCanvas | undefined {
  if (!title) return undefined;
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d")!;
  context.font = `700 ${width * 0.11}px Georgia, serif`;
  context.textAlign = "center";
  context.fillStyle = "white";
  context.shadowColor = "rgb(0 0 0 / 0.6)";
  context.shadowBlur = width * 0.02;
  context.fillText(title, width / 2, height * 0.86);
  return canvas;
}
