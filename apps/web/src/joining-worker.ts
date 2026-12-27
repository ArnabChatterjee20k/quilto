import { openOnDisk } from "./picture-file.ts";

/** A file made of several others, to be written as one under this name. */
export interface JoiningRequest {
  readonly file: Blob;
  readonly fileName: string;
}
export type JoiningNews = { readonly progress: number } | { readonly isOnDisk: boolean };

const PART_BYTES = 4 * 1024 * 1024;

addEventListener("message", async ({ data: { file, fileName } }: MessageEvent<JoiningRequest>) => {
  const tell = (news: JoiningNews) => postMessage(news);
  const disk = await openOnDisk(fileName);
  if (!disk) return tell({ isOnDisk: false });
  try {
    for (let start = 0; start < file.size; start += PART_BYTES) {
      disk.write(new Uint8Array(await file.slice(start, start + PART_BYTES).arrayBuffer()));
      tell({ progress: Math.min(1, (start + PART_BYTES) / file.size) });
    }
    await disk.finish(file.type);
    tell({ isOnDisk: true });
  } catch (error) {
    console.warn("The file stays in parts:", error);
    await disk.discard().catch(() => {});
    tell({ isOnDisk: false });
  }
});
