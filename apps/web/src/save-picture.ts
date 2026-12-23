import { removePicture, removePictures } from "./picture-file.ts";
import type { Picture, PictureChoices } from "./picture.ts";
import type { PictureNews, PictureProblem, PictureRequest } from "./picture-worker.ts";

export interface PictureSaving {
  /** Settles when the browser has the finished file, or with what went wrong. Never settles after `cancel`. */
  readonly result: Promise<"saved" | PictureProblem>;
  cancel(): void;
}

/** Long enough for any download to have copied its file. */
const KEEP_MS = 60 * 60 * 1000;

/** Frees the disk space of pictures saved on an earlier visit. */
export function removeSavedPictures(): Promise<void> {
  return removePictures((writtenAt) => Date.now() - writtenAt > KEEP_MS);
}

/** Draws the picture in a worker and gives it to the browser as a download. */
export function savePicture(picture: Picture, choices: PictureChoices, dpi: number, onProgress: (part: number) => void): PictureSaving {
  let unfinished: string | undefined;
  const worker = new Worker(new URL("./picture-worker.ts", import.meta.url), { type: "module" });
  const result = new Promise<"saved" | PictureProblem>((resolve) => {
    const finish = (outcome: "saved" | PictureProblem) => {
      worker.terminate();
      resolve(outcome);
    };
    worker.onmessage = ({ data }: MessageEvent<PictureNews>) => {
      if ("writing" in data) unfinished = data.writing;
      else if ("progress" in data) onProgress(data.progress);
      else if ("file" in data) {
        download(data.file, `collage.${choices.format === "png" ? "png" : "jpg"}`);
        finish("saved");
      } else finish(data.problem);
    };
    worker.onerror = () => { // It crashed or did not start.
      finish({ kind: "unknown" });
      removeUnfinished();
    };
  });
  // The browser takes a moment to let go of the file. If it takes longer, a later visit removes it.
  const removeUnfinished = () => setTimeout(() => {
    if (unfinished) void removePicture(unfinished);
  }, 500);
  const request: PictureRequest = { picture, ...choices, dpi };
  worker.postMessage(request);
  return {
    result,
    cancel() {
      worker.terminate();
      removeUnfinished();
    },
  };
}

function download(file: Blob, name: string): void {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}
