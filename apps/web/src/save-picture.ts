import { holdPictureFiles, newPictureName, removePicture, takePicture } from "./picture-file.ts";
import type { TakenPicture } from "./picture-file.ts";
import type { Picture, PictureChoices, PictureFormat } from "./picture.ts";
import { loadedFontFiles } from "./text-fonts.ts";
import type { PictureNews, PictureProblem, PictureRequest } from "./picture-worker.ts";

export interface PictureSaving {
  /** The finished file, or what went wrong. Never settles after `cancel`. */
  readonly result: Promise<FinishedPicture | PictureProblem>;
  cancel(): void;
}

export interface FinishedPicture extends TakenPicture {
  readonly kind: "finished";
  readonly file: File;
}

const areFilesHeld = holdPictureFiles();

/** Draws the picture in a worker. Call `release` when nobody needs its file any more. */
export function savePicture(picture: Picture, choices: PictureChoices, dpi: number, onProgress: (part: number) => void): PictureSaving {
  /** Canceled or crashed. News that was already on its way no longer counts. */
  let isStopped = false;
  const fileName = newPictureName();
  const worker = new Worker(new URL("./picture-worker.ts", import.meta.url), { type: "module" });
  const result = new Promise<FinishedPicture | PictureProblem>((resolve) => {
    const finish = (outcome: FinishedPicture | PictureProblem) => {
      worker.terminate();
      resolve(outcome);
    };
    worker.onmessage = ({ data }: MessageEvent<PictureNews>) => {
      if (isStopped) return;
      if ("progress" in data) onProgress(data.progress);
      else if ("file" in data) {
        worker.terminate();
        void take(data.file).then((picture) => !isStopped && finish(picture), () => finish({ kind: "unknown" }));
      } else finish(data.problem);
    };
    worker.onerror = () => { // It crashed or did not start.
      isStopped = true;
      finish({ kind: "unknown" });
      void removePicture(fileName);
    };
  });
  const take = async (inMemory: Blob | undefined): Promise<FinishedPicture> => {
    const { file, release } = inMemory ? { file: inMemory, release() {} } : await takePicture(fileName, `image/${choices.format}`);
    return { kind: "finished", file: pictureFile(choices.format, [file]), release };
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

/** Under the name that the person sees. */
export function pictureFile(format: PictureFormat, parts: BlobPart[]): File {
  return new File(parts, `collage.${format === "png" ? "png" : "jpg"}`, { type: `image/${format}` });
}

export function download(file: File): void {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}
