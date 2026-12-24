import { newUnfinishedName, removePictures, removeUnfinishedPicture, removeUnfinishedPictures, takeFinishedPicture } from "./picture-file.ts";
import type { Picture, PictureChoices } from "./picture.ts";
import { problemOf } from "./picture-problem.ts";
import type { PictureProblem } from "./picture-problem.ts";
import type { PictureNews, PictureRequest } from "./picture-worker.ts";
import { saveFile } from "./save-file.ts";

/** `folder` has the picture now. "canceled" is when the person didn't pick a place for it. */
export type SavingOutcome = { readonly folder: string } | "canceled" | PictureProblem;

export interface PictureSaving {
  /** Never settles after `cancel`. */
  readonly result: Promise<SavingOutcome>;
  cancel(): void;
}

/** Long enough for any download to have copied its file. */
const KEEP_MS = 60 * 60 * 1000;

/** Frees the disk space of pictures from an earlier visit. */
export async function removeSavedPictures(): Promise<void> {
  await removeUnfinishedPictures();
  await removePictures((writtenAt) => Date.now() - writtenAt > KEEP_MS);
}

/** Draws the picture in a worker and saves it. */
export function savePicture(picture: Picture, choices: PictureChoices, dpi: number, onProgress: (part: number) => void): PictureSaving {
  /** Canceled or crashed. News that was already on its way no longer counts. */
  let isStopped = false;
  const unfinishedName = newUnfinishedName();
  const worker = new Worker(new URL("./picture-worker.ts", import.meta.url), { type: "module" });
  const result = new Promise<SavingOutcome>((resolve) => {
    const finish = (outcome: SavingOutcome) => {
      worker.terminate();
      resolve(outcome);
    };
    worker.onmessage = ({ data }: MessageEvent<PictureNews>) => {
      if (isStopped) return;
      if ("progress" in data) onProgress(data.progress);
      else if ("file" in data) {
        worker.terminate();
        void save(data.file).then((outcome) => !isStopped && finish(outcome), (error) => finish(problemOf(error)));
      } else finish(data.problem);
    };
    worker.onerror = () => { // It crashed or did not start.
      isStopped = true;
      finish({ kind: "unknown" });
      void removeUnfinishedPicture(unfinishedName);
    };
  });
  const save = async (inMemory: Blob | undefined): Promise<SavingOutcome> => {
    const file = inMemory ?? (await takeFinishedPicture(unfinishedName, `image/${choices.format}`));
    if (isStopped) return "canceled";
    const folder = await saveFile(file, `collage.${choices.format === "png" ? "png" : "jpg"}`);
    return folder === undefined ? "canceled" : { folder };
  };
  const request: PictureRequest = { picture, ...choices, dpi, unfinishedName };
  worker.postMessage(request);
  return {
    result,
    cancel() {
      isStopped = true;
      worker.terminate();
      void removeUnfinishedPicture(unfinishedName);
    },
  };
}
