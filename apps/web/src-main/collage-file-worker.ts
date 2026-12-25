import { openOnDisk } from "./picture-file.ts";
import { problemOf } from "./picture-problem.ts";
import type { PictureProblem } from "./picture-problem.ts";

/** Copies a collage file to the browser's private files, under this name. */
export interface CopyRequest {
  readonly file: Blob;
  readonly name: string;
}

/** `isOnDisk` comes last. It is false when this browser has no private files. */
export type CopyNews = { readonly progress: number } | { readonly isOnDisk: boolean } | { readonly problem: PictureProblem };

const PART_BYTES = 4 * 1024 * 1024;
const tell = (news: CopyNews) => postMessage(news);

addEventListener("message", async ({ data: { file, name } }: MessageEvent<CopyRequest>) => {
  const disk = await openOnDisk(name);
  if (!disk) return tell({ isOnDisk: false });
  try {
    for (let start = 0; start < file.size; start += PART_BYTES) {
      disk.write(new Uint8Array(await file.slice(start, start + PART_BYTES).arrayBuffer()));
      tell({ progress: Math.min(1, (start + PART_BYTES) / file.size) });
    }
    await disk.finish(file.type);
    tell({ isOnDisk: true });
  } catch (error) {
    await disk.discard();
    tell({ problem: problemOf(error) });
  }
});
