import type { FaceBox } from "@quilto/engine";
import { isModelStyle } from "./anime-models.ts";
import { animeStyleNames, namesOfStyles } from "./anime-styles.ts";
import type { AnimeStyleId } from "./anime-styles.ts";
import type { AnimeAnswer, AnimeRequest, ModelProgress } from "./anime-photos.ts";
import type { CollageChoices } from "./collage-choices.ts";

/** Each has graphics of its own. */
const MOST_WORKERS = 2;

export interface PaintedPhoto {
  readonly file: File;
  readonly faces: readonly FaceBox[];
}

interface CollagePhotos {
  /** All photos of the collage, also the one behind it. Or only the picked one. */
  readonly photoIds: readonly string[];
  fileOf(photoId: string): File;
  /** Puts these in the places of the photos with these ids, once they are kept whole. Resolves when they are there. */
  put(painted: ReadonlyMap<string, PaintedPhoto>): Promise<void>;
  /** Whether all photos are drawn, and a picture that is no photo of the collage lies behind them. */
  readonly hasOwnBackground: boolean;
}

/** `loader` lies over the collage while photos are drawn. In it are what is happening, how far it is, and the button that stops it. */
interface AnimeParts {
  readonly note: HTMLElement;
  readonly loader: HTMLElement;
}

const count = (number: number, one: string, more: string) => `${number.toLocaleString("en")} ${number === 1 ? one : more}`;

export function createAnime({ note, loader }: AnimeParts, photos: CollagePhotos, announce: (text: string) => void) {
  const [words, progress, stopButton] = [loader.querySelector("b")!, loader.querySelector("progress")!, loader.querySelector("button")!];
  let stop: (() => void) | undefined;
  stopButton.addEventListener("click", () => stop?.());

  /** Draws the photos as they are now, so a style can be laid over another one. Several styles come over each other before anything is put into the collage. */
  async function paintAll(styles: readonly AnimeStyleId[], due: readonly string[]): Promise<void> {
    if (due.length === 0) return say("Add photos first.");
    const painted = new Map<string, PaintedPhoto>(), round = Date.now().toString(36);
    let isStopped = false;
    let workers: Worker[] = [];
    const stopped = new Promise<void>((resolve) => (stop = () => {
      isStopped = true;
      resolve();
    }));
    const show = (text: string, share?: number) => {
      words.textContent = text;
      if (share === undefined) progress.removeAttribute("value");
      else progress.value = share;
    };
    const focused = document.activeElement;
    note.textContent = "";
    loader.hidden = false;
    stopButton.focus({ preventScroll: true });
    announce(`${namesOfStyles(styles)}: drawing ${count(due.length, "photo", "photos")}`);

    /** False when its model can't be loaded. */
    const paintOver = async (style: AnimeStyleId): Promise<boolean> => {
      const styleName = animeStyleNames[style];
      let [next, done, hasModel, isAnyDrawn] = [0, 0, true, false];
      const showProgress = () => show(`${styleName}: drawing photo ${Math.min(done + 1, due.length).toLocaleString("en")} of ${due.length.toLocaleString("en")}…`, done / due.length);
      if (isModelStyle(style)) show(`${styleName}: starting…`);
      else showProgress();
      const work = async () => {
        let worker: Worker | undefined;
        while (!isStopped && hasModel && next < due.length) {
          const index = next++, id = due[index]!, file = painted.get(id)?.file ?? photos.fileOf(id);
          if (!worker) workers.push(worker = startWorker(isModelStyle(style)));
          const answer = await ask(worker, { file, style }, (downloaded) => {
            if (downloaded < 1) show(`${styleName}: downloading, ${Math.floor(downloaded * 100)}%. Only the first time.`, downloaded);
            else show(`${styleName}: starting…`);
          });
          // A worker that fails at once could not be loaded itself.
          if (answer === "no-model" || (answer === "failed" && isModelStyle(style) && !isAnyDrawn)) {
            hasModel = false;
            break;
          }
          if (answer === "failed") {
            worker.terminate();
            worker = undefined; // Another one for the next photo.
          } else if (answer) {
            isAnyDrawn = true;
            // A name of its own, because the photo's can tell who is on it.
            painted.set(id, { file: new File([answer.picture], `anime-${round}-${index + 1}.jpg`, { type: "image/jpeg", lastModified: file.lastModified }), faces: answer.faces });
          }
          done++;
          showProgress();
        }
      };
      // A model is large, so there is only one of it.
      const workerCount = isModelStyle(style) ? 1 : Math.max(1, Math.min(MOST_WORKERS, due.length, (navigator.hardwareConcurrency || 2) - 1));
      await Promise.race([stopped, Promise.all(Array.from({ length: workerCount }, work))]);
      for (const worker of workers) worker.terminate();
      workers = [];
      return hasModel;
    };
    let missing: AnimeStyleId | undefined;
    for (const style of styles) if (!isStopped && missing === undefined && !(await paintOver(style))) missing = style;
    if (!isStopped && missing === undefined && painted.size > 0) {
      show(`${namesOfStyles(styles)}: keeping the new photos…`);
      stopButton.disabled = true; // They are about to be there.
      await photos.put(painted);
      stopButton.disabled = false;
    }
    stop = undefined;
    const hadFocus = loader.contains(document.activeElement);
    loader.hidden = true;
    if (hadFocus && focused instanceof HTMLElement) focused.focus({ preventScroll: true });
    if (isStopped) return say("Stopped. Your photos are as they were.");
    if (missing !== undefined) return say(`${animeStyleNames[missing]} couldn’t be loaded, so your photos are as they were. Check your connection, or try another style.`);
    const failed = due.length - painted.size;
    say([
      painted.size > 0 && `${namesOfStyles(styles)} ${styles.length === 1 ? "is" : "are"} on ${count(painted.size, "photo", "photos")}. Choose another style to lay it over this one, or press Undo.`,
      failed > 0 && `${count(failed, "photo", "photos")} couldn’t be drawn and ${failed === 1 ? "stays as it is" : "stay as they are"}.`,
      photos.hasOwnBackground && "The background picture is still the same.",
    ].filter(Boolean).join(" "));
  }

  function say(text: string): void {
    note.textContent = text;
    announce(text);
  }

  return {
    async apply(styles: readonly AnimeStyleId[], photoIds = photos.photoIds): Promise<void> {
      if (!stop) await paintAll(styles, photoIds);
    },
  };
}

const startWorker = (needsModel: boolean) => (needsModel
  ? new Worker(new URL("./anime-ai-worker.ts", import.meta.url), { type: "module" })
  : new Worker(new URL("./anime-worker.ts", import.meta.url), { type: "module" }));

function ask(worker: Worker, request: AnimeRequest, onProgress: (downloaded: number) => void): Promise<AnimeAnswer | "failed"> {
  return new Promise((resolve) => {
    worker.onmessage = ({ data }: MessageEvent<AnimeAnswer | ModelProgress>) => (typeof data === "object" && "downloaded" in data ? onProgress(data.downloaded) : resolve(data));
    worker.onerror = () => resolve("failed");
    worker.postMessage(request);
  });
}

/** Everything that is chosen for a photo goes to the one that takes its place: crop, caption, where it is. So do its exact proportions, so that nothing moves. */
export function withPhotosRenamed(choices: CollageChoices, newIds: ReadonlyMap<string, string>, shapeOf: (photoId: string) => number | undefined): CollageChoices {
  const renamed = renamedIn(choices, newIds) as CollageChoices;
  const shapes = [...newIds].flatMap(([id, newId]) => {
    const shape = choices.replacedShapes[id] ?? shapeOf(id);
    return shape === undefined ? [] : [[newId, shape] as const];
  });
  return { ...renamed, replacedShapes: { ...renamed.replacedShapes, ...Object.fromEntries(shapes) } };
}

/** What people typed can look like the id of a photo. */
const TYPED = new Set(["text", "words"]);

/** The same object where nothing changes. */
function renamedIn(value: unknown, newIds: ReadonlyMap<string, string>): unknown {
  if (typeof value === "string") return newIds.get(value) ?? value;
  if (Array.isArray(value)) {
    const items = value.map((item) => renamedIn(item, newIds));
    return items.some((item, i) => item !== value[i]) ? items : value;
  }
  if (typeof value !== "object" || value === null || Object.getPrototypeOf(value) !== Object.prototype) return value;
  let isChanged = false;
  const entries = Object.entries(value).map(([key, item]) => {
    const [newKey, newItem] = [newIds.get(key) ?? key, TYPED.has(key) && typeof item === "string" ? item : renamedIn(item, newIds)];
    isChanged ||= newKey !== key || newItem !== item;
    return [newKey, newItem];
  });
  return isChanged ? Object.fromEntries(entries) : value;
}
