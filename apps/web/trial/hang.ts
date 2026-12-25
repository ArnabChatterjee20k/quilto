/** Makes WebKit's database hang with reloads while it writes, then looks whether another database answers. */
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { webkit } from "@playwright/test";

const WORKER = `let db;
const open = (name) => new Promise((resolve, reject) => { const r = indexedDB.open(name, 1); r.onupgradeneeded = () => { for (const s of ["c", "p"]) r.result.createObjectStore(s); }; r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
const put = (i) => new Promise((resolve, reject) => { const t = db.transaction(["c", "p"], "readwrite"); t.objectStore("c").put(new Blob(["x".repeat(3000) + i]), "k" + i % 20); t.objectStore("p").put(new Blob([new Uint8Array(300000).fill(i)]), "p" + i % 20); t.oncomplete = () => resolve(); t.onabort = () => reject(t.error); });
const read = (i) => new Promise((resolve) => { const g = db.transaction("c").objectStore("c").get("k" + i % 20); g.onsuccess = () => resolve(g.result ? g.result.text() : "none"); });
onmessage = async ({ data: [task, name] }) => {
  try {
    db = await open(name); postMessage("open");
    if (task === "write on") for (let i = 0; ; i++) { await put(i); await read(i); }
    if (task === "write once") { await put(7); postMessage((await read(7)).endsWith("x7") ? "wrote" : "wrong"); }
    if (task === "read") postMessage("read " + (await read(7)).slice(-2));
  } catch (error) { postMessage("error " + error); }
};`;
const server = createServer((request, response) => {
  const isWorker = request.url === "/w.js";
  response.setHeader("content-type", isWorker ? "text/javascript" : "text/html");
  response.end(isWorker ? WORKER : "<!doctype html><title>trial</title>");
}).listen(4390);

const run = (task: string, name: string, waitMs: number) => `new Promise((resolve) => { const from = performance.now(); const said = []; const w = new Worker("/w.js"); (window.all ??= []).push(w); const end = (what) => resolve(said.join(", ") + " " + what + " after " + Math.round(performance.now() - from) + " ms"); w.onmessage = ({ data }) => { said.push(data); if (data !== "open" || ${JSON.stringify(task)} === "write on") end("done"); }; w.postMessage([${JSON.stringify(task)}, ${JSON.stringify(name)}]); setTimeout(end, ${waitMs}, "NO ANSWER"); })`;

for (let session = 1; session <= Number(process.argv[2]); session++) {
  const folder = await mkdtemp(join(tmpdir(), "hang-"));
  let context = await webkit.launchPersistentContext(folder);
  let page = context.pages()[0] ?? (await context.newPage());
  await page.goto("http://127.0.0.1:4390/");
  let hung = 0;
  for (let round = 1; round <= 60 && !hung; round++) {
    const answer = await page.evaluate<string>(run("write on", "first", 8000));
    if (answer.includes("NO ANSWER")) hung = round;
    else {
      await page.waitForTimeout(Math.random() * 60);
      await page.reload();
    }
  }
  console.log(`session ${session}: ${hung ? `hung in round ${hung}` : "didn't hang in 60 rounds"}`);
  if (hung) {
    console.log("  another database, same page:", await page.evaluate(run("write once", "second", 15000)));
    console.log("  the first again:", await page.evaluate(run("read", "first", 5000)));
    await page.reload();
    console.log("  after a reload, another one:", await page.evaluate(run("write once", "third", 15000)));
    console.log("  after a reload, the first:", await page.evaluate(run("read", "first", 5000)));
    console.log("  private file storage:", await page.evaluate(`Promise.race([(async () => { const w = new Worker(URL.createObjectURL(new Blob(["onmessage=async()=>{try{const d=await navigator.storage.getDirectory();const f=await d.getFileHandle('a',{create:true});const h=await f.createSyncAccessHandle();h.write(new Uint8Array([1,2,3]));h.flush();postMessage('wrote '+h.getSize());h.close()}catch(e){postMessage(String(e))}}"]))); return new Promise((r) => { w.onmessage = ({ data }) => r(data); w.postMessage(0); }); })(), new Promise((r) => setTimeout(r, 10000, "NO ANSWER"))])`));
    await context.close();
    await new Promise((resolve) => setTimeout(resolve, 3000));
    context = await webkit.launchPersistentContext(folder);
    page = context.pages()[0] ?? (await context.newPage());
    await page.goto("http://127.0.0.1:4390/");
    for (const name of ["first", "second", "third"]) console.log(`  browser started anew, ${name}:`, await page.evaluate(run("read", name, 10000)));
  }
  await context.close();
  await rm(folder, { recursive: true, force: true });
}
server.close();
