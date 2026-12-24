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

/** Of several times. A few in a thousand are far too low, even 0, because the thread's time was not brought up to date. */
export function middle(times: readonly number[]): number {
  const sorted = times.filter((time) => time > 0).sort((a, b) => a - b);
  if (sorted.length === 0) throw new Error("No processor time was measured");
  return sorted[Math.floor(sorted.length / 2)]!;
}

/**
 * The middle one of some runs as a part of the time allowed on a usual machine, so under 1 is fast enough. The allowed
 * time is measured in turns with the work, because a slow machine and one with shared caches slow down both.
 */
export function partOfAllowedTime(allowedMs: number, runs: number, work: (run: number) => void): number {
  const times: number[] = [];
  const allowed: number[] = [];
  for (let run = 0; run < runs; run++) {
    times.push(processorMs(() => work(run)));
    allowed.push(processorMs(() => referenceWork(allowedMs)));
  }
  console.log(`middle ${middle(times).toFixed(2)} ms, allowed ${middle(allowed).toFixed(2)} ms`);
  return middle(times) / middle(allowed);
}
