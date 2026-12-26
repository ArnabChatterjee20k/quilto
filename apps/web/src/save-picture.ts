import { noteSilent, withReadableFiles } from "./kept-originals.ts";
import { needsDrawings } from "@quilto/renderer";
import { loadShade } from "./later-shades.ts";
import { needsLaterStickers } from "./later-stickers.ts";
import { drawnLight } from "./light-and-shadow.ts";
import { drawTilesFor } from "./page-tiles.ts";
import { loadPattern } from "./later-patterns.ts";
import { adjustingWorker, encoder, fontPart, laterStickers, patternDrawings, pictureWorker } from "./parts.ts";
import { holdPictureFiles, newPictureName, removePicture, takePicture } from "./picture-file.ts";
import type { TakenPicture } from "./picture-file.ts";
import { chosenIn, pictureSize } from "./picture.ts";
import type { Picture, PictureChoices, PictureFormat } from "./picture.ts";
import { MissingFont, MissingSticker, problemOf } from "./picture-problem.ts";
import type { PictureProblem } from "./picture-problem.ts";
import type { PictureNews, PictureRequest } from "./picture-worker.ts";
import { saveFile } from "./save-file.ts";
import { hasLittleMemory, noteShortage } from "./saving-memory.ts";
import type { savingMemory } from "./saving-memory.ts";
import { captionsAsText } from "./captions.ts";
import { frameAsText } from "./collage-frame.ts";
import { wordsOnStickers } from "./sticker-drawing.ts";
import { sheetForPicture } from "./surface-sheets.ts";
import { loadedFontFiles } from "./text-fonts.ts";

export interface PictureSaving {
  /** The finished file, or what went wrong. Never settles after `cancel`. */
  readonly result: Promise<FinishedPicture | PictureProblem>;
  cancel(): void;
}

export interface FinishedPicture extends TakenPicture {
  readonly kind: "finished";
  readonly file: File;
}

/** Then the private files of this page are safe from other tabs. */
export const areFilesHeld = holdPictureFiles();

/** Once a save here ends for an unknown reason, the next ones take the least. */
let memory: keyof typeof savingMemory = hasLittleMemory() ? "little" : "usual";

/** For a device that closed the page during a save. */
export function saveWithLeastMemory(): void {
  memory = "least";
  noteShortage();
}

/**
 * Draws the picture in a worker, for a file with this name. Call `release` when nobody needs its file any more. When that ends for an unknown
 * reason, it is tried once more with the least memory, after `onTryAgain`.
 */
export function savePicture(picture: Picture, choices: PictureChoices, dpi: number, name: string, onProgress: (part: number) => void, onTryAgain = () => {}): PictureSaving {
  let saving = drawInWorker(picture, choices, dpi, name, onProgress);
  const result = saving.result.then(async (first) => {
    if (first.kind !== "unknown" || !first.hasStarted || memory === "least") return first;
    saveWithLeastMemory();
    onTryAgain();
    saving = drawInWorker(picture, choices, dpi, name, onProgress);
    const second = await saving.result;
    return second.kind === "unknown" ? { ...second, reason: `${first.reason}\n${second.reason}` } : second;
  });
  return { result, cancel: () => saving.cancel() };
}

function drawInWorker(picture: Picture, choices: PictureChoices, dpi: number, name: string, onProgress: (part: number) => void): PictureSaving {
  /** Aborted when it is canceled or crashed. News that was already on its way no longer counts. */
  const stopping = new AbortController();
  const fileName = newPictureName();
  let worker: Worker | undefined;
  let stopTiles = () => {};
  let progress: number | undefined;
  const { width, height } = pictureSize(picture.collage, choices.scale);
  const what = `${width} × ${height} ${choices.format}, ${picture.photos.length} photos, ${memory} memory`;
  const unknown = (reason: string): PictureProblem => ({
    kind: "unknown", hasStarted: progress !== undefined, reason: `${what}, ${progress === undefined ? "before it started" : `at ${Math.floor(progress * 100)}%`}: ${reason}`,
  });
  const problemHere = (problem: PictureProblem) => (problem.kind === "unknown" ? { ...problem, ...unknown(problem.reason) } : problem);
  const stopWorker = () => {
    worker?.terminate();
    stopTiles();
  };
  const result = new Promise<FinishedPicture | PictureProblem>((resolve) => {
    const finish = (outcome: FinishedPicture | PictureProblem) => {
      if (stopping.signal.aborted) return;
      stopWorker();
      resolve(outcome);
    };
    const start = async () => {
      const fonts = loadedFontFiles([...picture.texts, ...captionsAsText(picture), ...frameAsText(picture.frame), ...wordsOnStickers(picture.stickers)]);
      const readingFonts = Promise.all(fonts.map(async (name) => [name, await fontPart(name).load()] as const)).catch((cause: unknown) => {
        throw new MissingFont("A font can't be read", { cause });
      });
      const readingStickers = needsLaterStickers(picture.stickers) ? laterStickers.load().catch((cause: unknown) => {
        throw new MissingSticker("The stickers can't be read", { cause });
      }) : undefined;
      const { light } = picture;
      const drawingShade = light ? loadShade(light.kind).then((sheet) => drawnLight(light, sheet)) : undefined;
      const { patternOnTop } = picture.collage;
      // The page needs them too, where it draws for the worker.
      const readingPattern = patternOnTop && needsDrawings(patternOnTop) ? patternDrawings.load().then((address) => loadPattern(patternOnTop, address).then(() => address)) : undefined;
      const [url, encoderUrl, fontFiles, adjustingWorkerUrl, stickersUrl, patternsUrl, shade, surfaceSheet, readable] = await Promise.all([pictureWorker.load(), encoder.load(), readingFonts, soon(adjustingWorker.load()), readingStickers, readingPattern, drawingShade, memory !== "least" ? sheetForPicture(picture.collage, { width, height }) : undefined, withReadableFiles(picture), areFilesHeld]);
      if (stopping.signal.aborted) return;
      // Nobody looks for a new version yet when it fails, because another try can still work.
      worker = new Worker(url, { type: "module", name: "picture-worker" });
      worker.onmessage = ({ data }: MessageEvent<PictureNews>) => {
        if (stopping.signal.aborted) return;
        if ("progress" in data) onProgress((progress = data.progress));
        else if ("tilesPort" in data) stopTiles = drawTilesFor(data.tilesPort);
        else if ("silentAt" in data) noteSilent(chosenIn(picture)[data.silentAt]!);
        else if ("file" in data) {
          stopWorker();
          void take(data.file).then(finish, (error: unknown) => finish(problemHere(problemOf(error))));
        } else finish(problemHere(data.problem));
      };
      worker.onerror = ({ message }) => { // It crashed or did not start.
        finish(unknown(message || "The worker stopped"));
        stopping.abort();
        void removePicture(fileName);
      };
      worker.postMessage({ picture: { ...readable, surfaceSheet }, ...choices, dpi, memory, fileName, fontFiles: new Map(fontFiles), encoderUrl, adjustingWorkerUrl, stickersUrl, patternsUrl, shade } satisfies PictureRequest, surfaceSheet ? [surfaceSheet.pixels.buffer] : []);
    };
    void start().catch((error: unknown) => finish(problemHere(problemOf(error))));
  });
  const take = async (inMemory: Blob | undefined): Promise<FinishedPicture> => {
    const { file, release } = inMemory ? { file: inMemory, release() {} } : await takePicture(fileName, `image/${choices.format}`);
    return { kind: "finished", file: pictureFile(name, choices.format, [file]), release };
  };
  return {
    result,
    cancel() {
      stopping.abort();
      stopWorker();
      void removePicture(fileName);
    },
  };
}

/** For what only makes a save faster, so it isn't worth a long wait. */
const soon = (address: Promise<string>) => Promise.race([address.catch(() => undefined), new Promise<undefined>((resolve) => setTimeout(resolve, 1000))]);

/** `name` is without the ending. */
export function pictureFile(name: string, format: PictureFormat, parts: BlobPart[]): File {
  return new File(parts, `${name}.${format === "png" ? "png" : "jpg"}`, { type: `image/${format}` });
}

/** Where the picture is now, or why it isn't. "canceled" is when the person didn't pick a place for it. */
export async function saveToFolder(file: File, signal: AbortSignal): Promise<{ readonly kind: "saved"; readonly folder: string } | "canceled" | PictureProblem> {
  try {
    const folder = await saveFile(file, file.name, signal);
    return folder === undefined ? "canceled" : { kind: "saved", folder };
  } catch (error) {
    return problemOf(error);
  }
}
