import { holdPictureFiles, newPictureName, removePicture, takePicture } from "./picture-file.ts";
import type { Picture, PictureChoices } from "./picture.ts";
import { loadedFontFiles } from "./text-fonts.ts";
import type { PictureNews, PictureProblem, PictureRequest } from "./picture-worker.ts";

export interface PictureSaving {
  /** Settles when the browser has the finished file, or with what went wrong. Never settles after `cancel`. */
  readonly result: Promise<"saved" | PictureProblem>;
  cancel(): void;
}

const areFilesHeld = holdPictureFiles();

/** Draws the picture in a worker and gives it to the browser as a download. */
export function savePicture(picture: Picture, choices: PictureChoices, dpi: number, onProgress: (part: number) => void): PictureSaving {
  /** Canceled or crashed. News that was already on its way no longer counts. */
  let isStopped = false;
  const fileName = newPictureName();
  const worker = new Worker(new URL("./picture-worker.ts", import.meta.url), { type: "module" });
  const result = new Promise<"saved" | PictureProblem>((resolve) => {
    const finish = (outcome: "saved" | PictureProblem) => {
      worker.terminate();
      resolve(outcome);
    };
    worker.onmessage = ({ data }: MessageEvent<PictureNews>) => {
      if (isStopped) return;
      if ("progress" in data) onProgress(data.progress);
      else if ("file" in data) {
        worker.terminate();
        void save(data.file).then(() => !isStopped && finish("saved"), () => finish({ kind: "unknown" }));
      } else finish(data.problem);
    };
    worker.onerror = () => { // It crashed or did not start.
      isStopped = true;
      finish({ kind: "unknown" });
      void removePicture(fileName);
    };
  });
  const save = async (inMemory: Blob | undefined) => {
    const file = inMemory ?? (await takePicture(fileName, `image/${choices.format}`));
    if (!isStopped) download(file, `collage.${choices.format === "png" ? "png" : "jpg"}`);
  };
  const request: PictureRequest = { picture, ...choices, dpi, fileName, fontFiles: loadedFontFiles(picture.texts) };
  void areFilesHeld.then(() => !isStopped && worker.postMessage(request));
  return {
    result,
    cancel() {
      isStopped = true;
      worker.terminate();
      void removePicture(fileName);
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
