/** Takes about this many milliseconds on a quiet machine, and longer whenever the machine is slow or busy. */
function referenceWork(ms: number): number {
  let sum = 0;
  for (let i = 1; i <= ms * 150_000; i++) sum += Math.log(i) * Math.sqrt(i);
  return sum;
}

/**
 * The fastest of many runs as a part of the time allowed on a quiet machine, so under 1 is fast enough.
 * The allowed time is measured in turns with the work: a busy machine slows down both.
 */
export function partOfAllowedTime(allowedMs: number, runs: number, work: (run: number) => void): number {
  const timed = (run: () => void) => {
    const startedAt = performance.now();
    run();
    return performance.now() - startedAt;
  };
  let fastest = Infinity;
  let allowed = Infinity;
  for (let run = 0; run < runs; run++) {
    fastest = Math.min(fastest, timed(() => work(run)));
    allowed = Math.min(allowed, timed(() => referenceWork(allowedMs)));
  }
  console.log(`fastest ${fastest.toFixed(2)} ms, allowed ${allowed.toFixed(2)} ms`);
  return fastest / allowed;
}
