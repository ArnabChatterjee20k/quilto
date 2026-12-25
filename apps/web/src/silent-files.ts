import { isReadingRefused, untilFilesCanBeRead } from "./file-reading.ts";

/** A file in a cloud may have to be fetched first. */
const LONGEST_MS = 30_000;
/** Once a few didn't answer in that time, the others get only this long: most likely they are in the same place. */
const FEW = 3;
const SHORT_MS = 3000;
/** So many at a time, but one that takes longer than `SLOW_MS` doesn't hold up the next. */
const AT_ONCE = 6;
const SLOW_MS = 1000;
/** Each can occupy a part of the browser that storage needs too, for good. */
const MOST_UNANSWERED = 100;

/** Finds out whether files can be read. One on a drive that isn't there any more may never answer. */
export interface FileChecks {
  /** Whether the file can be read, which its first byte tells. Undefined while that isn't known. */
  check(file: Blob): boolean | "silent" | undefined;
  /** Whether it is given up for now. Its answer still counts when it comes. */
  isSilent(file: Blob): boolean;
}

/** `onNews` runs when it is worth calling `check` again. With `hurries`, no file gets the full time. */
export function createFileChecks(onNews: () => void, hurries = false): FileChecks {
  const answers = new WeakMap<Blob, boolean | "silent">();
  /** Since when, the first one first. Without those that are given up. */
  const asked = new Map<Blob, number>();
  let unansweredCount = 0;
  let silentCount = hurries ? FEW : 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const longest = () => (silentCount >= FEW ? SHORT_MS : LONGEST_MS);

  function ask(file: Blob): void {
    asked.set(file, Date.now());
    unansweredCount++;
    void canRead(file).then((isReadable) => {
      if (isReadable && !hurries) silentCount = 0;
      asked.delete(file);
      unansweredCount--;
      answers.set(file, isReadable);
      onNews();
    });
    wait();
  }

  /** Until one is slow or silent. */
  function wait(): void {
    clearTimeout(timer);
    const now = Date.now();
    const next = Math.min(...[...asked.values()].map((since) => (now - since < SLOW_MS ? SLOW_MS : longest()) - (now - since)));
    if (next < Infinity) timer = setTimeout(look, Math.max(0, next));
  }

  function look(): void {
    for (const [file, since] of asked) {
      if (Date.now() - since < longest()) continue;
      asked.delete(file);
      answers.set(file, "silent");
      silentCount++;
    }
    wait();
    onNews();
  }

  const isSilent = (file: Blob) => answers.get(file) === "silent" || (!answers.has(file) && asked.size === 0 && unansweredCount >= MOST_UNANSWERED);

  return {
    isSilent,
    check(file) {
      if (isSilent(file)) return "silent";
      if (answers.has(file) || asked.has(file)) return answers.get(file);
      const now = Date.now();
      if (unansweredCount < MOST_UNANSWERED && [...asked.values()].filter((since) => now - since < SLOW_MS).length < AT_ONCE) ask(file);
      return undefined;
    },
  };
}

const hasFirstByte = (file: Blob) => file.slice(0, 1).arrayBuffer().then(() => true, () => false);

/** While the page is about to go, no file can be read. That says nothing about this one, so then it is tried again. */
export async function canRead(file: Blob): Promise<boolean> {
  while (!(await hasFirstByte(file))) {
    if (!(await isReadingRefused())) return false;
    await untilFilesCanBeRead();
  }
  return true;
}

/** Those of the files that can be read now. With `hurries`, none gets the full time. */
export async function readableOnes(files: readonly File[], hurries = false): Promise<ReadonlySet<File>> {
  let onNews = () => {};
  const checks = createFileChecks(() => onNews(), hurries);
  for (;;) {
    const answers = files.map((file) => checks.check(file));
    if (!answers.includes(undefined)) return new Set(files.filter((_, i) => answers[i] === true));
    await new Promise<void>((resolve) => (onNews = resolve));
  }
}

const PIECE_BYTES = 1_000_000;

/**
 * What comes of `reading` the file, or "silent" when the file answers no more. A large photo can take long on a slow phone. So after a
 * while the file is read here too, piece by piece, and only one that gives no next piece is silent, or one of which
 * nothing comes long after all was read. With `hurries`, a piece gets less time.
 */
export async function unlessSilent<Value>(file: Blob, reading: Promise<Value>, hurries: boolean): Promise<Value | "silent"> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let isDone = false;
  const done = reading.then(() => (isDone = true), () => (isDone = true));
  const within = (answer: Promise<unknown>, time: number) => {
    clearTimeout(timer);
    return Promise.race([answer.then(() => true, () => true), new Promise<boolean>((resolve) => (timer = setTimeout(resolve, time, false)))]);
  };
  const untilSilent = async () => {
    if (await within(done, SHORT_MS)) return reading;
    for (let start = 0; start < file.size && !isDone; start += PIECE_BYTES)
      if (!(await within(Promise.race([done, file.slice(start, start + PIECE_BYTES).arrayBuffer()]), hurries ? SHORT_MS : LONGEST_MS))) return "silent";
    return (await within(done, LONGEST_MS)) ? reading : "silent";
  };
  return untilSilent().finally(() => clearTimeout(timer));
}

/** The same as `canRead`, but false when it takes long. */
export function canReadSoon(file: Blob): Promise<boolean> {
  return Promise.race([canRead(file), new Promise<boolean>((resolve) => setTimeout(() => resolve(false), SHORT_MS))]);
}
