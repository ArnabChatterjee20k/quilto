import { dateTaken } from "./photo-shape.ts";

/** Cameras write the date at the start, before a small preview. */
const BYTES_READ = 64 * 1024;

export interface DateRequest {
  readonly photoId: string;
  readonly file: File;
}

export interface PhotoDate {
  readonly photoId: string;
  /** When it was taken, else the date of its file. */
  readonly date: number;
}

addEventListener("message", async ({ data }: MessageEvent<readonly DateRequest[]>) => {
  postMessage(await Promise.all(data.map(async ({ photoId, file }): Promise<PhotoDate> => {
    const start = await file.slice(0, BYTES_READ).arrayBuffer().catch(() => undefined);
    return { photoId, date: (start && dateTaken(new DataView(start))) ?? file.lastModified };
  })));
});
