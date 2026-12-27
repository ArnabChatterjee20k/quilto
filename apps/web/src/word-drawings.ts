import { parseWordDrawing, scriptOf, splitLetters } from "@quilto/engine";
import type { Script, WordDrawing } from "@quilto/engine";
import { noteFailures } from "./new-version.ts";
import { letterFont, wordWorker } from "./parts.ts";
import type { WordRequest } from "./word-worker.ts";

/** Somebody who writes goes back and forth between a few. */
const REMEMBERED = 12;
const drawn = new Map<string, WordDrawing>();

let worker: Worker | undefined;
let waiting: ((drawing: WordDrawing | undefined) => void)[] = [];
let queue: Promise<unknown> = Promise.resolve();
let asked = 0;

export const drawingNow = (words: string): WordDrawing | undefined => drawn.get(words);

/**
 * How these letters look, from the fonts that come with Quilto. They are read when somebody writes in their script, not before.
 * Nothing when other words were asked for meanwhile. Fails when the fonts can't be read or the words can't be drawn.
 */
export function drawingOf(words: string): Promise<WordDrawing | undefined> {
  const turn = ++asked;
  const drawing = queue.then(async () => {
    if (turn !== asked) return undefined;
    const known = drawn.get(words);
    if (known) return known;
    const needed = [...new Set(splitLetters(words).flatMap((letter) => scriptOf(letter) ?? []))];
    const [url, ...addresses] = await Promise.all([wordWorker.load(), ...needed.map((script) => letterFont(script).load())]);
    if (turn !== asked) return undefined;
    const found = parseWordDrawing(await drawnBy(url!, { words, fonts: Object.fromEntries(needed.map((script, i) => [script, addresses[i]!])) as Partial<Record<Script, string>> }));
    if (!found) throw new Error("These letters can't be drawn");
    drawn.set(words, found);
    if (drawn.size > REMEMBERED) drawn.delete(drawn.keys().next().value!);
    return turn === asked ? found : undefined;
  });
  queue = drawing.catch(() => undefined);
  return drawing;
}

/** What was asked for before isn't wanted any more. */
export function forgetAsked(): void {
  asked++;
}

function drawnBy(url: string, request: WordRequest): Promise<WordDrawing | undefined> {
  if (!worker) {
    const started = worker = noteFailures(new Worker(url, { type: "module", name: "word-worker" }));
    started.onmessage = ({ data }: MessageEvent<WordDrawing | undefined>) => waiting.shift()?.(data);
    started.onerror = (event) => {
      event.preventDefault();
      started.terminate();
      worker = undefined;
      for (const resolve of waiting.splice(0)) resolve(undefined);
    };
  }
  return new Promise((resolve) => {
    waiting.push(resolve);
    worker!.postMessage(request);
  });
}
