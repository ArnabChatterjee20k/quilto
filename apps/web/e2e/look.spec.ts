import { rm, writeFile } from "node:fs/promises";
import { test } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";
const say = (...words: unknown[]) => console.log("DBG", ...words.map((word) => typeof word === "string" ? word : JSON.stringify(word)));
for (const way of ["held", "dropped", "dropped, garbage", "memory held", "worker ended", "frame gone", "file itself dropped, garbage"]) test(`look: ${way}`, async ({ page }, info) => {
  await page.route("**/*", (route) => route.fulfill({ contentType: "text/html", body: "<input type=file multiple>" }));
  await page.goto("/");
  await page.unroute("**/*"); await page.goto("/"); const files = await generatePhotos(page, Array.from({ length: 8 }, (_, i) => ({ name: `${i}.jpg`, width: 600, height: 400, color: "#a02030" })));
  await page.route("**/*", (route) => route.fulfill({ contentType: "text/html", body: "<input type=file multiple>" })); await page.goto("/");
  const paths = files.map(({ name }) => info.outputPath(name)); for (const [i, p] of paths.entries()) await writeFile(p, files[i]!.buffer);
  await page.locator("input").setInputFiles(paths);
  await page.evaluate(async (way) => {
    const w = window as any; const ask = (r: IDBRequest) => new Promise<any>((done, fail) => { r.onsuccess = () => done(r.result); r.onerror = () => fail(r.error); });
    const open = indexedDB.open("look-" + Math.random()); open.onupgradeneeded = () => open.result.createObjectStore("all"); w.db = await ask(open); w.ask = ask;
    const chosen = Array.from(document.querySelector("input")!.files!); w.chosen = chosen;
    const putAll = async (db: IDBDatabase, some: File[], how: string) => { const made: File[] = []; for (const [i, file] of some.entries()) { const one = how === "file itself" ? file : new File(how === "memory" ? [await file.arrayBuffer()] : [file], "", { type: file.type }); made.push(one); const t = db.transaction("all", "readwrite"); t.objectStore("all").put(one, i); await new Promise((done, fail) => { t.oncomplete = done; t.onabort = fail; }); } return made; };
    const inOther = `onmessage = async ({ data: [name, files] }) => { const ask = (r) => new Promise((done, fail) => { r.onsuccess = () => done(r.result); r.onerror = () => fail(r.error); }); const db = await ask(indexedDB.open(name)); const put = ${putAll.toString()}; await put(db, files, "file"); db.close(); (globalThis.parent && parent !== globalThis ? parent : globalThis).postMessage("put", ...(globalThis.parent && parent !== globalThis ? ["*"] : [])); }`;
    if (way === "worker ended") { const worker = new Worker(URL.createObjectURL(new Blob([inOther]))); await new Promise((done) => { worker.onmessage = done; worker.postMessage([w.db.name, chosen]); }); worker.terminate(); }
    else if (way === "frame gone") { const frame = document.createElement("iframe"); frame.srcdoc = `<script>${inOther}</script>`; document.body.append(frame); await new Promise((done) => (frame.onload = done)); await new Promise((done) => { addEventListener("message", done, { once: true }); frame.contentWindow!.postMessage([w.db.name, chosen], "*"); }); frame.remove(); }
    else { const made = await putAll(w.db, chosen, way.startsWith("memory") ? "memory" : way.startsWith("file itself") ? "file itself" : "file"); if (way.includes("held")) w.made = made; }
  }, way);
  const look = () => page.evaluate(async () => { const w = window as any; const all = await w.ask(w.db.transaction("all").objectStore("all").getAll()); return Promise.all(all.map((file: File) => file.slice(0, 1).arrayBuffer().then(() => 1, () => 0))); });
  say(way, "before", await look());
  for (const p of paths) await rm(p);
  say(way, "gone", await look());
  for (let i = 0; i < 4; i++) {
    if (way.includes("garbage")) await page.evaluate(async () => { for (let i = 0; i < 12; i++) { new Uint8Array(32_000_000).fill(1); await new Promise((r) => setTimeout(r, 20)); } });
    await page.waitForTimeout(1500); say(way, i, await look());
  }
});
