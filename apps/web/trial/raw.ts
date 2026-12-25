/** Without Quilto: a file that came out of a database is stored once more, then the first one is deleted. Can it be read later? */
import { createServer } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { webkit } from "@playwright/test";

const server = createServer((_, answer) => void answer.setHeader("content-type", "text/html").end("<!doctype html><title>x</title>")).listen(0);
const address = `http://localhost:${(server.address() as { port: number }).port}/`;
const KINDS = ["the same database", "the same database, reload before deleting", "the same database, reload, copying page in another tab"] as const;
const DELAYS = [1000, 5000];
const tally: Record<string, string> = {};
for (const kind of KINDS) for (const delay of DELAYS) {
  let [whole, broken, brokenAfterRestart] = [0, 0, 0];
  const folder = await mkdtemp(join(tmpdir(), "raw-"));
  let context = await webkit.launchPersistentContext(folder);
  let page = context.pages()[0] ?? (await context.newPage());
  await page.goto(address);
  const names = { from: "one", to: kind.startsWith("the same") ? "one" : "two" };
  const open = `const open = (name) => new Promise((resolve, reject) => { const r = indexedDB.open(name, 1); r.onupgradeneeded = () => r.result.createObjectStore("s"); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
    const get = (db, key) => new Promise((resolve) => { const r = db.transaction("s").objectStore("s").get(key); r.onsuccess = () => resolve(r.result); });
    const change = (db, run) => new Promise((resolve, reject) => { const t = db.transaction("s", "readwrite"); t.oncomplete = () => resolve(); t.onabort = () => reject(t.error); run(t.objectStore("s")); });
    const reads = async (file) => { try { const b = new Uint8Array(await file.arrayBuffer()); return b.length === 300000 && b[299999] === 7; } catch { return false; } };`;
  const ROUNDS = 10;
  await page.evaluate(`(async () => { ${open} const db = await open("${names.from}"); for (let i = 0; i < ${ROUNDS}; i++) await change(db, (s) => s.put(new File([new Uint8Array(300000).fill(7)], "", { type: "image/jpeg" }), "first-" + i)); db.close(); })()`);
  await page.reload();
  await page.evaluate(`(async () => { ${open}
    const from = await open("${names.from}"); const to = await open("${names.to}");
    await Promise.all(Array.from({ length: ${ROUNDS} }, async (_, i) => {
      let file = await get(from, "first-" + i);
      if (${kind.endsWith("bytes")}) file = new File([await file.arrayBuffer()], "", { type: file.type });
      await change(to, (s) => s.put(file, "copy-" + i));
      await (await get(to, "copy-" + i)).slice(-1).arrayBuffer();
      ${kind.includes("reload") ? "" : `await new Promise((resolve) => setTimeout(resolve, ${delay})); await change(from, (s) => s.delete("first-" + i));`}
    })); from.close(); to.close(); })()`);
  if (kind.includes("reload")) {
    let deleting = page;
    if (kind.includes("another tab")) {
      deleting = await context.newPage(); // The page that copied stays open.
      await deleting.goto(address);
    } else await page.reload();
    await deleting.evaluate(`(async () => { ${open} const from = await open("one"); await new Promise((resolve) => setTimeout(resolve, ${delay})); for (let i = 0; i < ${ROUNDS}; i++) await change(from, (s) => s.delete("first-" + i)); from.close(); })()`);
    await page.waitForTimeout(3000);
  }
  const look = `(async () => { ${open} const to = await open("${names.to}"); const all = []; for (let i = 0; i < ${ROUNDS}; i++) all.push(await reads(await get(to, "copy-" + i))); to.close(); return all.filter((ok) => !ok).length; })()`;
  await page.reload();
  await page.waitForTimeout(2000);
  broken = (await page.evaluate(look)) as number;
  whole = ROUNDS - broken;
  await context.close();
  context = await webkit.launchPersistentContext(folder);
  page = context.pages()[0] ?? (await context.newPage());
  await page.goto(address);
  brokenAfterRestart = (await page.evaluate(look)) as number;
  await context.close();
  await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }).catch(() => {});
  tally[`${kind}, deleted after ${delay} ms`] = `${broken} of ${whole + broken} broken after a reload, ${brokenAfterRestart} after a restart`;
  console.log("RAW", `${kind}, deleted after ${delay} ms:`, tally[`${kind}, deleted after ${delay} ms`]);
}
process.exit(0);
