import { readPhotoShape } from "./photo-shape.ts";
import type { PhotoShape } from "./photo-shape.ts";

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
    const shape = await readPhotoShape(file);
    if (shape) results.push({ photoId, ...shape });
  }));
  postMessage(results);
});
