import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "@playwright/test";

// A worker keeps one "photo" of 300 KB after the other, reads each back, and is cut off by a reload.
const worker = `
const asked = (request) => new Promise((done, fail) => { request.onsuccess = () => done(request.result); request.onerror = () => fail(request.error); });
const open = () => { const o = indexedDB.open("plain", 1); o.onupgradeneeded = () => o.result.createObjectStore("s"); return asked(o); };
onmessage = async ({ data: way }) => {
  try {
    const db = await open();
    const put = (value, key) => new Promise((done, fail) => { const t = db.transaction("s", "readwrite"); t.oncomplete = done; t.onabort = () => fail(t.error); t.objectStore("s").put(value, key); t.commit(); });
    const get = (key) => asked(db.transaction("s").objectStore("s").get(key));
    await get("0");
    const folder = way === "private files" ? await navigator.storage.getDirectory() : undefined;
    for (let i = 0; ; i++) {
      const key = String(i % 20), file = new Blob([new Uint8Array(300000).fill(i)]);
      if (folder) {
        const handle = await (await folder.getFileHandle(key, { create: true })).createSyncAccessHandle();
        handle.truncate(0); handle.write(await file.arrayBuffer()); handle.flush(); handle.close();
        await put(new Uint8Array([i]), key); await get(key);
        await (await (await folder.getFileHandle(key)).getFile()).slice(-1).arrayBuffer();
      } else {
        await put(way === "bytes" ? new Uint8Array(await file.arrayBuffer()) : file, key);
        const found = await get(key);
        if (way !== "bytes") await found.slice(-1).arrayBuffer();
      }
      postMessage(1);
    }
  } catch (error) { postMessage(String(error)); }
};`;

for (const way of ["files in the database", "private files", "bytes"]) for (let round = 0; round < 8; round++)
  test(`plain photos, ${way} ${round}`, async ({ playwright, baseURL, browserName }) => {
    test.setTimeout(200_000);
    const context = await playwright[browserName].launchPersistentContext(await mkdtemp(join(tmpdir(), "quilto-plain-")), { baseURL: baseURL! });
    const page = await context.newPage();
    await context.route("**/w.js", (route) => route.fulfill({ contentType: "text/javascript", headers: { "cache-control": "no-store" }, body: worker }));
    await context.route("**/plain", (route) => route.fulfill({ contentType: "text/html", body: `<script>let count = 0; const said = []; const w = new Worker("/w.js"); w.onmessage = ({ data }) => data === 1 ? count++ : said.push(data); w.postMessage("${way}"); addEventListener("pagehide", () => w.terminate());</script>` }));
    await page.goto("/plain");
    let reloads = 0, isStuck = false, problems = 0;
    for (; reloads < 100; reloads++) {
      isStuck = await page.waitForFunction("count > 1 || said.length > 0", undefined, { timeout: 5000 }).then(() => false, () => true);
      if (isStuck) break;
      const said = await page.evaluate("said.join()");
      if (said && problems++ < 3) console.log(`PHOTOS ${way}: ${said}`);
      await page.waitForTimeout(Math.random() * 40);
      await page.reload();
    }
    console.log(`PHOTOS ${way}: ${isStuck ? "STUCK after" : "fine,"} ${reloads} reloads, ${problems} errors`);
    await context.close();
  });
