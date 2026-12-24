import { photoShape } from "./photo-shape.ts";
import type { PhotoShape } from "./photo-shape.ts";

/** The size usually comes after a small preview and a color profile. */
const BYTES_READ = 128 * 1024;

export interface ShapeRequest {
  readonly photoId: string;
  readonly file: File;
}

export interface ShapeResult extends PhotoShape {
  readonly photoId: string;
}

/** Answers once, with the photos whose shape it could tell. */
addEventListener("message", async ({ data }: MessageEvent<readonly ShapeRequest[]>) => {
  const results: ShapeResult[] = [];
  await Promise.all(data.map(async ({ photoId, file }) => {
    const start = await file.slice(0, BYTES_READ).arrayBuffer().catch(() => undefined);
    const shape = start && photoShape(new DataView(start));
    if (shape) results.push({ photoId, ...shape });
  }));
  postMessage(results);
});
