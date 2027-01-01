/** In `localStorage`, when the graphics failed last and what they did then. */
const FAILED = "graphics-failed";
/** A driver can be mended meanwhile. */
const CAREFUL_FOR_MS = 24 * 60 * 60 * 1000;

interface Failure {
  readonly at: number;
  readonly doing: string;
}

/** What the graphics did when they failed last. Undefined when that is long ago, or never was. */
export function lastGraphicsFailure(): string | undefined {
  try {
    const { at, doing } = JSON.parse(localStorage.getItem(FAILED) ?? "{}") as Partial<Failure>;
    return at !== undefined && Date.now() - at < CAREFUL_FOR_MS ? doing : undefined;
  } catch {
    return undefined; // Some private windows have no storage.
  }
}

export function noteGraphicsFailure(doing: string): void {
  try {
    localStorage.setItem(FAILED, JSON.stringify({ at: Date.now(), doing } satisfies Failure));
  } catch {} // As above.
}
