// Measures only the import of 24 large photos without drawing, many times, and says what the longest task did.
import { readFileSync, writeFileSync } from "node:fs";
const file = process.argv[2]; let s = readFileSync(file, "utf8");
const put = (from, to) => { if (!s.includes(from)) throw new Error("no " + from); s = s.replace(from, () => to); };
put(`await build({ root, logLevel: "warn" });`, `await build({ root, logLevel: "warn", build: { minify: false } });`);
put(`"blink.user_timing", "gpu"] });
  const slider`, `"blink.user_timing", "gpu", ...(profiled ? ["disabled-by-default-v8.cpu_profiler"] : [])] });
  const slider`);
put(`  const events = await stopTracing();
  await page.close();
  return mainThreadUse(events);`, `  const events = await stopTracing();
  await page.close();
  explain(events);
  return mainThreadUse(events);`);
put(`  // Recording a trace takes time`, `  const most = [];
  for (let round = 0; round < 20; round++) { profiled = round >= 16; const use = await traceImport(server.resolvedUrls!.local[0] + "?stats", cameraPhotos.paths, choosePhotos, false); most.push(use.mostProcessorMs); }
  console.log("MOST " + most.slice(0, 16).sort((a, b) => a - b).join(" ") + " | profiled " + most.slice(16).join(" "));
  await browser.close(); process.exit(0);
  // Recording a trace takes time`);
s = s.replace("const root = join(", () => `let profiled = false;
function explain(events: any[]): void {
  const end = events.find((e) => e.name === "import-finished");
  const all = events.filter((e) => e.pid === end.pid && e.tid === end.tid && e.ts <= end.ts + 1e6).sort((a, b) => a.ts - b.ts || (b.dur ?? 0) - (a.dur ?? 0));
  const start = all.find((e) => e.name === "EventDispatch" && /^(input|change)$/.test(e.args?.data?.type ?? ""))!.ts;
  const tasks = all.filter((e) => e.name === "RunTask" && e.ts + (e.dur ?? 0) > start && e.tdur > 15000).sort((a, b) => b.tdur - a.tdur).slice(0, 2);
  for (const task of tasks) {
    console.log("TASK at " + Math.round((task.ts - start) / 1000) + " ms of " + Math.round((end.ts - start) / 1000) + ", processor " + (task.tdur / 1000).toFixed(1) + ", wall " + (task.dur / 1000).toFixed(1));
    const open: any[] = [];
    for (const e of all) {
      if (e.ts < task.ts || e.ts >= task.ts + task.dur || e === task || !(e.tdur >= 1500)) continue;
      while (open.length && open.at(-1).ts + open.at(-1).dur <= e.ts) open.pop();
      open.push(e);
      const d = e.args?.data ?? e.args?.beginData ?? {};
      console.log("  ".repeat(open.length) + e.name + " " + (e.tdur / 1000).toFixed(1) + " " + [d.functionName, d.url?.split("/").pop(), d.lineNumber, d.type, e.args?.elementCount && "elements " + e.args.elementCount, d.dirtyObjects && "dirty " + d.dirtyObjects + "/" + d.totalObjects].filter(Boolean).join(" "));
    }
    if (!profiled) continue;
    const nodes = new Map<number, any>(); const self = new Map<string, number>();
    const chunks = events.filter((e) => e.name === "ProfileChunk" && e.pid === end.pid).sort((a, b) => a.ts - b.ts);
    const profiles = events.filter((e) => e.name === "Profile" && e.pid === end.pid && e.tid === end.tid);
    for (const p of profiles) {
      let t = p.args.data.startTime; nodes.clear();
      for (const c of chunks.filter((c) => c.id === p.id)) {
        for (const n of c.args.data.cpuProfile?.nodes ?? []) nodes.set(n.id, n);
        (c.args.data.cpuProfile?.samples ?? []).forEach((id: number, i: number) => {
          const dt = c.args.data.timeDeltas[i]; t += dt;
          if (t < task.ts || t > task.ts + task.dur) return;
          const names = []; for (let n = nodes.get(id); n && names.length < 7; n = nodes.get(n.parent)) names.push(n.callFrame.functionName || "?");
          const key = names.join(" < "); self.set(key, (self.get(key) ?? 0) + dt);
        });
      }
    }
    for (const [key, us] of [...self].sort((a, b) => b[1] - a[1]).slice(0, 14)) console.log("    PROFILE " + (us / 1000).toFixed(1) + " " + key);
  }
}
const root = join(`);
writeFileSync(file, s);
