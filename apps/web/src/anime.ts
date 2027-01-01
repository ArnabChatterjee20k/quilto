import type { FaceBox } from "@quilto/engine";
import type { AnimeAnswer, AnimeRequest, ModelProgress } from "./anime-worker.ts";
import type { CollageChoices } from "./collage-choices.ts";

/** Each has graphics of its own. */
const MOST_WORKERS = 2;
/** Names of their own, so that a name doesn't tell who is on a photo, and nothing is painted twice. */
const PAINTED_NAME = /^anime-[a-z0-9]+-\d+\.jpg$/;

export interface PaintedPhoto {
  readonly file: File;
  readonly faces: readonly FaceBox[];
}

interface CollagePhotos {
  /** All photos of the collage, also the one behind it. */
  readonly photoIds: readonly string[];
  fileOf(photoId: string): File;
  /** Puts these in the places of the photos with these ids. */
  put(painted: ReadonlyMap<string, PaintedPhoto>): void;
  /** As chosen when it begins. */
  readonly style: AnimeRequest["style"];
  readonly hidesFaces: boolean;
  /** Whether a picture that is no photo of the collage lies behind it. */
  readonly hasOwnBackground: boolean;
}

const count = (number: number, one: string, more: string) => `${number.toLocaleString("en")} ${number === 1 ? one : more}`;

export function createAnime(button: HTMLButtonElement, note: HTMLElement, photos: CollagePhotos, announce: (text: string) => void) {
  const label = button.textContent!;
  let stop: (() => void) | undefined;

  async function paintAll(): Promise<void> {
    const due = photos.photoIds.filter((id) => !PAINTED_NAME.test(photos.fileOf(id).name));
    if (due.length === 0) return say(photos.photoIds.length > 0 ? "All photos are anime already. Undo it first to try another style." : "Add photos first.");
    const { style, hidesFaces } = photos, painted = new Map<string, PaintedPhoto>(), round = Date.now().toString(36);
    let [next, done, faceCount, isStopped, hasModel] = [0, 0, 0, false, true];
    const workers: Worker[] = [];
    const stopped = new Promise<void>((resolve) => (stop = () => {
      isStopped = true;
      resolve();
    }));
    button.textContent = "Stop";
    const showProgress = () => (note.textContent = `Painting ${Math.min(done + 1, due.length).toLocaleString("en")} of ${count(due.length, "photo", "photos")}…`);
    showProgress();
    announce(`Painting ${count(due.length, "photo", "photos")}`);

    const work = async () => {
      let worker: Worker | undefined;
      while (!isStopped && hasModel && next < due.length) {
        const index = next++, id = due[index]!, file = photos.fileOf(id);
        if (!worker) workers.push(worker = new Worker(new URL("./anime-worker.ts", import.meta.url), { type: "module" }));
        const answer = await ask(worker, { file, style, hidesFaces }, (downloaded) => {
          if (!isStopped) note.textContent = downloaded < 1 ? `Downloading the AI, ${Math.floor(downloaded * 100)}%…` : "Starting the AI…";
        });
        if (answer === "no-model") {
          hasModel = false;
          break;
        }
        if (answer === "failed") {
          worker.terminate();
          worker = undefined; // Another one for the next photo.
        } else if (answer) {
          painted.set(id, { file: new File([answer.picture], `anime-${round}-${index + 1}.jpg`, { type: "image/jpeg", lastModified: file.lastModified }), faces: answer.faces });
          faceCount += answer.faces.length;
        }
        done++;
        if (!isStopped) showProgress();
      }
    };
    // The model is large, so there is only one of it.
    const workerCount = style === "ai" ? 1 : Math.max(1, Math.min(MOST_WORKERS, due.length, (navigator.hardwareConcurrency || 2) - 1));
    await Promise.race([stopped, Promise.all(Array.from({ length: workerCount }, work))]);
    for (const worker of workers) worker.terminate();
    stop = undefined;
    button.textContent = label;
    if (isStopped) return say("Stopped. Your photos are as they were.");
    if (!hasModel) return say("The AI couldn’t be loaded, so your photos are as they were. Check your connection, or try another style.");
    if (painted.size > 0) photos.put(painted);
    const failed = due.length - painted.size;
    say([
      painted.size > 0 && `${count(painted.size, "photo is", "photos are")} anime now${hidesFaces ? `, with ${count(faceCount, "hidden face", "hidden faces")}` : ""}.`,
      failed > 0 && `${count(failed, "photo", "photos")} couldn’t be painted and ${failed === 1 ? "stays as it is" : "stay as they are"}.`,
      painted.size > 0 && (hidesFaces ? "Look at each one before you share it: a face from the side or half covered can be missed, and hair, clothes or places can still tell who it is." : "People can still be recognized."),
      photos.hasOwnBackground && "The background picture is still the same.",
    ].filter(Boolean).join(" "));
  }

  function say(text: string): void {
    note.textContent = text;
    announce(text);
  }

  return { press: () => (stop ? stop() : void paintAll()) };
}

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
