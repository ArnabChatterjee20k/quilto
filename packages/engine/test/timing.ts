const nobodyWakes = new Int32Array(new SharedArrayBuffer(4));

function processorMsSoFar(): number {
  Atomics.wait(nobodyWakes, 0, 0, 0.01); // Linux brings a thread's time up to date when it sleeps, and else only every few ms.
  const { user, system } = process.threadCpuUsage();
  return (user + system) / 1000;
}

/** How long a processor worked on this. Unlike time by the clock, it leaves out waiting for other programs. */
export function processorMs(run: () => void): number {
  const before = processorMsSoFar();
  run();
  return processorMsSoFar() - before;
}

/** Takes about this many milliseconds on a usual machine, and longer on a slow one. */
function referenceWork(ms: number): number {
  let sum = 0;
  for (let i = 1; i <= ms * 150_000; i++) sum += Math.log(i) * Math.sqrt(i);
  return sum;
}

/**
 * The fastest of some runs as a part of the time allowed on a usual machine, so under 1 is fast enough. The allowed
 * time is measured in turns with the work, because a slow machine and one with shared caches slow down both.
 */
export function partOfAllowedTime(allowedMs: number, runs: number, work: (run: number) => void): number {
  let fastest = Infinity;
  let allowed = Infinity;
  for (let run = 0; run < runs; run++) {
    fastest = Math.min(fastest, processorMs(() => work(run)));
    allowed = Math.min(allowed, processorMs(() => referenceWork(allowedMs)));
  }
  console.log(`fastest ${fastest.toFixed(2)} ms, allowed ${allowed.toFixed(2)} ms`);
  return fastest / allowed;
}
