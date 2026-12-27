import adjustingWorkerUrl from "./adjusting-worker.ts?worker&url";
import encodingWorkerUrl from "./encoding-worker.ts?worker&url";
import collageFileWorkerUrl from "./collage-file-worker.ts?worker&url";
import joiningWorkerUrl from "./joining-worker.ts?worker&url";
import photomosaicWorkerUrl from "./photomosaic-worker.ts?worker&url";
import shadeWorkerUrl from "./shade-worker.ts?worker&url";
import surfaceWorkerUrl from "./surface-worker.ts?worker&url";
import pictureWorkerUrl from "./picture-worker.ts?worker&url";
import wordWorkerUrl from "./word-worker.ts?worker&url";
import bengaliUrl from "./fonts/letters/bengali.woff2?url&no-inline";
import devanagariUrl from "./fonts/letters/devanagari.woff2?url&no-inline";
import encoderUrl from "../../../crates/imaging/web/quilto_imaging.wasm?url";
import type { Script } from "@quilto/engine";
import videoWorkerUrl from "./video-worker.ts?worker&url";
import { loadLaterFrames } from "./collage-frame.ts";
import { laterStickersUrl } from "./later-stickers.ts";
import { patternDrawingsUrl } from "./later-patterns.ts";
import { MissingPart } from "./picture-problem.ts";
import { fontAddress, loadedFontFiles } from "./text-fonts.ts";

/**
 * A file of Quilto that is needed long after the page was loaded, such as for saving. By then the connection can be gone, or a new
 * version can have taken the file away. So it is read once photos are there, and stays in memory: the browser's own copy counts as old after minutes.
 */
export interface Part {
  /** Where the file is once it can be used without a connection. */
  readonly url: string | undefined;
  /** For something the person waits for. Fails with `MissingPart`, also when the connection stalls. */
  load(): Promise<string>;
}

/** As long as something arrives, a slow connection has all the time it needs. */
const STALLED_AFTER_MS = 15_000;
/** Without a sign that the connection is back. */
const NEXT_TRY_AFTER_MS = 30_000;

const JAVASCRIPT = "text/javascript";
export const pictureWorker = createPart(pictureWorkerUrl, JAVASCRIPT);
export const encoder = createPart(encoderUrl, "application/wasm");
export const collageFileWorker = createPart(collageFileWorkerUrl, JAVASCRIPT);
export const photomosaicWorker = createPart(photomosaicWorkerUrl, JAVASCRIPT);
/** Makes one file of several. Without it they are saved all the same, so it isn't read ahead. */
export const joiningWorker = createPart(joiningWorkerUrl, JAVASCRIPT);
/** Not read ahead, because few people make a video. */
export const videoWorker = createPart(videoWorkerUrl, JAVASCRIPT);
/** Draws soft shadows. Not loaded ahead, because most collages have none. */
export const shadeWorker = createPart(shadeWorkerUrl, JAVASCRIPT);
/** Draws wood, stone and fabric. Not loaded ahead either. */
export const surfaceWorker = createPart(surfaceWorkerUrl, JAVASCRIPT);
/** These two only make saving faster. */
export const adjustingWorker = createPart(adjustingWorkerUrl, JAVASCRIPT);
export const encodingWorker = createPart(encodingWorkerUrl, JAVASCRIPT);
export const laterStickers = createPart(laterStickersUrl, "application/json");
/** Only for letters that a font draws, so none of these is loaded ahead. */
export const wordWorker = createPart(wordWorkerUrl, JAVASCRIPT);
const letterFonts: Readonly<Record<Script, Part>> = { bengali: createPart(bengaliUrl, "font/woff2"), devanagari: createPart(devanagariUrl, "font/woff2") };
export const letterFont = (script: Script): Part => letterFonts[script];
/** Read when a pattern is shown or offered, and not ahead: most collages have none. */
export const patternDrawings = createPart(patternDrawingsUrl, "application/json");
const fonts = new Map<string, Part>();
/** One of `loadedFontFiles`. What the page draws with, a worker can't use. */
export function fontPart(name: string): Part {
  const part = fonts.get(name) ?? createPart(fontAddress(name), "font/woff2");
  fonts.set(name, part);
  return part;
}

function createPart(address: string, type: string): Part {
  let held: string | undefined;
  let underway: Promise<string> | undefined;
  let hasFailed = false;
  const read = () => underway ??= (async () => {
    try {
      return held = URL.createObjectURL(new Blob(await readFile(address, hasFailed), { type }));
    } catch (cause) {
      hasFailed = true;
      throw new MissingPart(`${address} can't be loaded`, { cause });
    } finally {
      underway = undefined;
    }
  })();
  return {
    get url() {
      return held ?? (areAtHand ? new URL(address, import.meta.url).href : undefined); // A worker made from a part that is held here knows no other site for it.
    },
    async load() {
      if (this.url) return this.url;
      // One that began before the person asked can be stuck since then.
      return (await underway?.catch(() => undefined)) ?? read();
    },
  };
}

/**
 * The desktop app brings its files along and runs no others. While Quilto is developed, a file asks for more files.
 * It is the same for all parts, because one that is held can't find another by its address.
 */
const areAtHand = import.meta.env.DEV || globalThis.window?.saveFile !== undefined;

/** A page can come instead of it. */
const isFile = (answer: Response) => answer.ok && !answer.headers.get("content-type")?.startsWith("text/html");

async function readFile(address: string, hasFailed: boolean): Promise<Uint8Array<ArrayBuffer>[]> {
  const stalling = new AbortController();
  const restart = () => setTimeout(() => stalling.abort(new Error("The connection stalled")), STALLED_AFTER_MS);
  let timer = restart();
  try {
    const ask = (cache: RequestCache) => fetch(address, { cache, priority: "low", signal: stalling.signal });
    // Its name is another one in each version, so an old copy is right. But the browser also keeps an answer that there is no such file.
    let answer = await ask(hasFailed ? "reload" : "force-cache");
    if (!hasFailed && !isFile(answer)) answer = await ask("reload");
    if (!isFile(answer)) throw new Error(`The answer is ${answer.status}`);
    const parts: Uint8Array<ArrayBuffer>[] = [];
    const reader = answer.body!.getReader();
    for (let next = await reader.read(); !next.done; next = await reader.read()) {
      parts.push(next.value);
      clearTimeout(timer);
      timer = restart();
    }
    return parts;
  } finally {
    clearTimeout(timer);
  }
}

let isLoadingAhead = false;
let failedAt = -Infinity;

/** One after the other, so that whatever the page needs now comes first. Call it whenever the page is at rest: it does nothing once all are there. */
export async function loadPartsAhead(): Promise<void> {
  if (isLoadingAhead || performance.now() - failedAt < NEXT_TRY_AFTER_MS) return;
  isLoadingAhead = true;
  try {
    for (const part of [pictureWorker, encoder, collageFileWorker, photomosaicWorker, adjustingWorker, encodingWorker, laterStickers, ...loadedFontFiles().map(fontPart)]) await part.load();
    await loadLaterFrames();
  } catch {
    failedAt = performance.now(); // Whoever needs it is told then.
  }
  isLoadingAhead = false;
}

/** The connection is back. */
export function noteConnection(): void {
  failedAt = -Infinity;
}
