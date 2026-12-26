import type { PatternDrawings, PatternOnTop } from "@quilto/engine";
import { givePatternDrawings, needsDrawings } from "@quilto/renderer";
import fileUrl from "./pattern-drawings.json?url&no-inline";

export const patternDrawingsUrl = fileUrl;

let isThere = false;
let reading: Promise<void> | undefined;
let onLoaded = () => {};
let findFile = async () => fileUrl;

/** `run` is called once the drawings are there. `find` gives the address of their file. */
export function listenForPatterns(run: () => void, find: () => Promise<string>): void {
  onLoaded = run;
  findFile = find;
}

/**
 * Reads the drawings if this pattern has any, on the page or in a worker. Until then nothing of it is drawn. It fails when the file can't
 * be read, and the next call asks for it again. A worker is told the `address`, because it can have started from one that others can't be found from.
 */
export async function loadPattern(onTop: Pick<PatternOnTop, "pattern"> | null | undefined, address?: string): Promise<void> {
  if (isThere || !onTop || !needsDrawings(onTop)) return;
  await (reading ??= read(address).finally(() => (reading = undefined)));
}

async function read(address?: string): Promise<void> {
  const response = await fetch(address ?? await findFile());
  if (!response.ok) throw new Error("The patterns' file could not be read");
  givePatternDrawings(await response.json() as PatternDrawings);
  isThere = true;
  onLoaded();
}
