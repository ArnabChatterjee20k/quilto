import { test } from "@playwright/test";

const store = `
const open = () => new Promise((done, fail) => { const o = indexedDB.open("plain", 1); o.onupgradeneeded = () => o.result.createObjectStore("s"); o.onsuccess = () => done(o.result); o.onerror = () => fail(o.error); });
let db, last;
const stop = () => { try { last?.abort(); } catch {} db?.close(); db = undefined; };
const run = async (kind, onWrite) => {
  if (kind === "databases") await indexedDB.databases();
  db = await open();
  await new Promise((done, fail) => { const g = db.transaction("s").objectStore("s").get("k"); g.onsuccess = done; g.onerror = fail; });
  for (let i = 0; db; i++) {
    const value = kind === "bytes" ? new TextEncoder().encode("x".repeat(3000) + i) : new Blob(["x".repeat(3000) + i]);
    await new Promise((done, fail) => { const t = last = db.transaction("s", "readwrite", kind === "relaxed" ? { durability: "relaxed" } : {}); t.oncomplete = done; t.onabort = () => fail(t.error); t.objectStore("s").put({ value }, "k"); t.commit(); });
    onWrite(i);
  }
};`;
const worker = `const w = new Worker("/w.js"); w.onmessage = () => count++; w.postMessage(kind);`;
const pages = {
  "a worker": worker,
  "a worker the page ends": `${worker} addEventListener("pagehide", () => w.terminate());`,
  "a worker told to stop": `${worker} addEventListener("pagehide", () => w.postMessage("stop"));`,
  "the page": `${store} run(kind, () => count++);`,
  "the page, which stops": `${store} run(kind, () => count++); addEventListener("pagehide", stop);`,
};
const inWorker = `${store} onmessage = ({ data }) => data === "stop" ? stop() : run(data, () => postMessage(1));`;

for (const [where, script] of Object.entries(pages)) for (const kind of ["files", "bytes", ...(where === "a worker" ? ["relaxed", "databases"] : [])]) for (const round of [1, 2, 3])
  test(`plain ${where}, ${kind} ${round}`, async ({ page }) => {
    test.setTimeout(150_000);
    await page.context().route("**/w.js", (route) => route.fulfill({ contentType: "text/javascript", headers: { "cache-control": "no-store" }, body: inWorker }));
    await page.context().route("**/plain", (route) => route.fulfill({ contentType: "text/html", body: `<script>let count = 0; const kind = "${kind}"; ${script}</script>` }));
    await page.goto("/plain");
    let reloads = 0, stuck = false;
    for (; reloads < 100 && !stuck; reloads++) {
      stuck = await page.waitForFunction("count > 2", undefined, { timeout: 4000 }).then(() => false, () => true);
      if (!stuck) await page.waitForTimeout(Math.random() * 20), await page.reload();
    }
    console.log(`PLAIN ${where}, ${kind}: ${stuck ? `stuck after ${reloads - 1} reloads` : `fine, ${reloads} reloads`}`);
  });
