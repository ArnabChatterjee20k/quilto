import { drawTilesFor } from "./page-tiles.ts";
import { holdPictureFiles, newPictureName, removePicture, takePicture } from "./picture-file.ts";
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

const areFilesHeld = holdPictureFiles();

/** Draws the picture in a worker and saves it. */
export function savePicture(picture: Picture, choices: PictureChoices, dpi: number, onProgress: (part: number) => void): PictureSaving {
  /** Aborted when it is canceled or crashed. News that was already on its way no longer counts. */
  const stopping = new AbortController();
  const fileName = newPictureName();
  const worker = new Worker(new URL("./picture-worker.ts", import.meta.url), { type: "module" });
  let stopTiles = () => {};
  const stopWorker = () => {
    worker.terminate();
    stopTiles();
  };
  const result = new Promise<SavingOutcome>((resolve) => {
    const finish = (outcome: SavingOutcome) => {
      if (stopping.signal.aborted) return;
      stopWorker();
      resolve(outcome);
    };
    worker.onmessage = ({ data }: MessageEvent<PictureNews>) => {
      if (stopping.signal.aborted) return;
      if ("progress" in data) onProgress(data.progress);
      else if ("tilesPort" in data) stopTiles = drawTilesFor(data.tilesPort);
      else if ("file" in data) {
        stopWorker();
        void save(data.file).then(finish, (error) => finish(problemOf(error)));
      } else finish(data.problem);
    };
    worker.onerror = () => { // It crashed or did not start.
      finish({ kind: "unknown" });
      stopping.abort();
      void removePicture(fileName);
    };
  });
  const save = async (inMemory: Blob | undefined): Promise<SavingOutcome> => {
    const file = inMemory ?? (await takePicture(fileName, `image/${choices.format}`));
    if (stopping.signal.aborted) return "canceled";
    const folder = await saveFile(file, `collage.${choices.format === "png" ? "png" : "jpg"}`, stopping.signal);
    return folder === undefined ? "canceled" : { folder };
  };
  const request: PictureRequest = { picture, ...choices, dpi, fileName };
  void areFilesHeld.then(() => !stopping.signal.aborted && worker.postMessage(request));
  return {
    result,
    cancel() {
      stopping.abort();
      stopWorker();
      void removePicture(fileName);
    },
  };
}
