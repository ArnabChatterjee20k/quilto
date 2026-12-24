import { dateTaken } from "./photo-shape.ts";

/** Cameras write the date at the start, before a small preview. */
const BYTES_READ = 64 * 1024;

export interface DateRequest {
  readonly photoId: string;
  readonly file: File;
}

export interface PhotoDate {
  readonly at: number;
  /** The photo doesn't say when it was taken, so this is when its file was last changed. */
  readonly isOfFile: boolean;
}

export interface DateAnswer extends PhotoDate {
  readonly photoId: string;
}

addEventListener("message", async ({ data: { photoId, file } }: MessageEvent<DateRequest>) => {
  const start = await file.slice(0, BYTES_READ).arrayBuffer().catch(() => undefined);
  const taken = start && dateTaken(new DataView(start));
  postMessage({ photoId, at: taken ?? file.lastModified, isOfFile: taken === undefined } satisfies DateAnswer);
});
