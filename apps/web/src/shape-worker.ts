import { photoShape } from "./photo-shape.ts";
import type { PhotoShape } from "./photo-shape.ts";

/** The size usually comes after a small preview and a color profile. */
const BYTES_READ = 128 * 1024;
const FILES_AT_ONCE = 16;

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
  for (let i = 0; i < data.length; i += FILES_AT_ONCE)
    await Promise.all(data.slice(i, i + FILES_AT_ONCE).map(async ({ photoId, file }) => {
      const start = await file.slice(0, BYTES_READ).arrayBuffer().catch(() => undefined);
      const shape = start && photoShape(new DataView(start));
      if (shape) results.push({ photoId, ...shape });
    }));
  postMessage(results);
});
