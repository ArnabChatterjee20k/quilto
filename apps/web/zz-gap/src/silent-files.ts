import { isReadingRefused, untilFilesCanBeRead } from "./file-reading.ts";

/** A file in a cloud may have to be fetched first. */
export const LONGEST_MS = 30_000;
/** Once a few didn't answer in that time, the others get only this long: most likely they are in the same place. */
export const FEW = 3;
const SHORT_MS = 3000;
/** So many at a time, but one that takes longer than `SLOW_MS` doesn't hold up the next. */
const AT_ONCE = 6;
const SLOW_MS = 1000;
/**
 * The browser never gets back what an unanswered read occupies. All its tabs together have about 250 of these, and once they are
 * gone, storage doesn't answer either. So of the files behind so many silent ones, only single ones are asked. The page, which
 * adds photos, and its worker, which keeps them, count together, but each has its own single ones: neither can use up all places.
 */
const MANY_UNANSWERED = 80;
/** The worker needs few, because the page asks a file first. */
const MOST_SINGLES = "WorkerGlobalScope" in globalThis ? 10 : 30;
/** Good files can be anywhere between silent ones. So it goes on by itself, but leaves this many for files that come later. */
const SINGLES_FOR_LATER = 5;
const SINGLES_AT_ONCE = 5;
const TELL_AFTER_MS = 100;

/** All that are awaited here, whoever asked. A file is never asked again before it answers. */
const unanswered = new Map<Blob, Promise<boolean>>();

/** Those of them that were asked although many are silent. */
const singles = new Set<Blob>();
/** In the worker, those of the page, and the other way round. */
let unansweredElsewhere = 0;
let tellElsewhere: ((count: number) => void) | undefined;
let toldCount = 0;
let tellTimer: ReturnType<typeof setTimeout> | undefined;
/** Told when there may be room again for the files that they hold up. */
const holdingUp = new Set<() => void>();

/** Whether any file, other than these, is still to answer. WebKit reads one file after the other, so there it holds up all that are read after it. */
export const isAnyUnanswered = (except: readonly Blob[] = []) => [...unanswered.keys()].some((file) => !except.includes(file));

const areMany = () => unanswered.size + unansweredElsewhere >= MANY_UNANSWERED;

function ask(file: Blob): Promise<boolean> {
  const answer = unanswered.get(file) ?? canRead(file).finally(() => {
    unanswered.delete(file);
    singles.delete(file);
    noteCount();
    noteRoom();
  });
  unanswered.set(file, answer);
  noteCount();
  return answer;
}

/** Most files answer before anybody has to be told. */
function noteCount(): void {
  tellTimer ??= setTimeout(() => {
    tellTimer = undefined;
    if (unanswered.size === toldCount) return;
    toldCount = unanswered.size;
    tellElsewhere?.(toldCount);
  }, TELL_AFTER_MS);
}

function noteRoom(): void {
  const waiting = [...holdingUp];
  holdingUp.clear();
  for (const goOn of waiting) goOn();
}

/** Has the page and its worker count together. `tell` gives the other side this count, and what this returns takes that of the other side. */
export function countTogether(tell: (count: number) => void): (count: number) => void {
  tellElsewhere = tell;
  return (count) => {
    const hasRoom = count < unansweredElsewhere;
    unansweredElsewhere = count;
    if (hasRoom) noteRoom();
  };
}

/** Finds out whether files can be read. One on a drive that isn't there any more may never answer. */
export interface FileChecks {
  /** Whether the file can be read, which its first byte tells. Undefined while that isn't known. */
  check(file: Blob): boolean | "silent" | undefined;
  /** Whether it was asked and is given up for now. Its answer still counts when it comes. */
  isSilent(file: Blob): boolean;
  /** Whether it can't even be asked, because so many others don't answer. That ends when one of them does. */
  isHeldUp(file: Blob): boolean;
  /** Whether only single files are asked now. The newest should be first then: they can be from another place than the silent ones. */
  readonly areManySilent: boolean;
}

/** `onNews` runs when it is worth calling `check` again. With `hurries`, no file gets the full time. Files that `areStored` in the browser are never held up. */
export function createFileChecks(onNews: () => void, { hurries = false, areStored = false } = {}): FileChecks {
  const answers = new WeakMap<Blob, boolean | "silent">();
  /** Since when, the first one first. Without those that are given up. */
  const asked = new Map<Blob, number>();
  const seen = new WeakSet<Blob>();
  let silentCount = hurries ? FEW : 0;
  /** One of those left for later is worth asking after an answer, or when there is a new file. */
  let isWorthAsking = true;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const longest = () => (silentCount >= FEW || isOnlySingles() ? SHORT_MS : LONGEST_MS);
  const isOnlySingles = () => !areStored && areMany() && [...asked.keys()].every((file) => singles.has(file));

  function start(file: Blob): void {
    if (isOnlySingles() && !unanswered.has(file)) {
      singles.add(file);
      isWorthAsking = false;
    }
    asked.set(file, Date.now());
    void ask(file).then((isReadable) => {
      if (isReadable && !hurries) silentCount = 0;
      isWorthAsking = true;
      asked.delete(file);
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

  function canAsk(file: Blob): boolean {
    if (unanswered.has(file)) return true;
    if (!areStored && areMany()) {
      if (asked.size === 0 && isWorthAsking) return singles.size < MOST_SINGLES;
      return !hurries && asked.size < SINGLES_AT_ONCE && singles.size < MOST_SINGLES - SINGLES_FOR_LATER && isOnlySingles();
    }
    const now = Date.now();
    return [...asked.values()].filter((since) => now - since < SLOW_MS).length < AT_ONCE;
  }

  return {
    isSilent: (file) => answers.get(file) === "silent",
    isHeldUp: (file) => seen.has(file) && !answers.has(file) && asked.size === 0 && !canAsk(file),
    get areManySilent() {
      return isOnlySingles();
    },
    check(file) {
      if (answers.has(file) || asked.has(file)) return answers.get(file);
      if (!seen.has(file)) {
        seen.add(file);
        isWorthAsking = true;
      }
      if (canAsk(file)) start(file);
      else if (areMany()) holdingUp.add(onNews);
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

/**
 * Asks these files now. With `hurries`, none gets the full time: when the person waited already, or there is something else to
 * read instead. `unreadable` are those that say so themselves. `areStillComing` when some don't answer, and `heldUp` are those that couldn't even be asked, so nobody knows
 * anything about them. It ends in any case.
 */
export async function readableOnes<File extends Blob>(files: readonly File[], options: { hurries?: boolean; areStored?: boolean } = {}): Promise<{ readonly readable: ReadonlySet<File>; readonly heldUp: ReadonlySet<File>; readonly unreadable: ReadonlySet<File>; readonly areStillComing: boolean }> {
  let onNews = () => {};
  const checks = createFileChecks(() => onNews(), options);
  for (;;) {
    const answers = files.map((file) => checks.check(file));
    if (files.every((file, i) => answers[i] !== undefined || checks.isHeldUp(file)))
      return { readable: new Set(files.filter((_, i) => answers[i] === true)), heldUp: new Set(files.filter((_, i) => answers[i] === undefined)), unreadable: new Set(files.filter((_, i) => answers[i] === false)), areStillComing: answers.some((answer) => typeof answer !== "boolean") };
    await new Promise<void>((resolve) => (onNews = resolve));
  }
}

/** False when it doesn't answer soon. */
export const canReadSoon = async (file: Blob): Promise<boolean> => (await readableOnes([file], { hurries: true })).readable.has(file);

const PIECE_BYTES = 1_000_000;
const STEPS = 10;

/**
 * What comes of `reading` the file, or "silent" when the file answers no more. A large photo can take long on a slow phone. So after a
 * while the file is read here too, piece by piece, and only one that gives no next piece is silent, or one of which
 * nothing comes long after all was read. With `hurries`, a piece gets less time. It ends in any case.
 */
export async function unlessSilent<Value>(file: Blob, reading: Promise<Value>, hurries: boolean): Promise<Value | "silent"> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let isDone = false;
  const done = reading.then(() => (isDone = true), () => (isDone = true));
  // In steps, because no answer arrives while this worker is busy, for however many seconds that is. It counts as one step then.
  const within = (answer: Promise<unknown>, time: number) => new Promise<boolean>((resolve) => {
    clearTimeout(timer);
    const answered = () => resolve(true);
    answer.then(answered, answered);
    const wait = (stepsLeft: number) => (timer = setTimeout(() => (stepsLeft > 1 ? wait(stepsLeft - 1) : resolve(false)), time / STEPS));
    wait(STEPS);
  });
  const untilSilent = async () => {
    if (await within(done, SHORT_MS)) return reading;
    for (let start = 0; start < file.size && !isDone; start += PIECE_BYTES)
      if (!(await within(Promise.race([done, file.slice(start, start + PIECE_BYTES).arrayBuffer()]), hurries ? SHORT_MS : LONGEST_MS))) return "silent";
    return (await within(done, LONGEST_MS)) ? reading : "silent";
  };
  return untilSilent().finally(() => clearTimeout(timer));
}
