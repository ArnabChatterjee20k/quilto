import { mkdtemp, readdir, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import type { BrowserContext } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";

/** Asks the storage step by step, on a page without the app. */
async function ask(context: BrowserContext, code: string): Promise<string> {
  const page = await context.newPage();
  await page.route("**/plain", (route) => route.fulfill({ contentType: "text/html", body: "plain" }));
  await page.goto("/plain");
  const said = await page.evaluate(`(async () => {
    const said = [];
    const inTime = (what, ask, ms = 4000) => new Promise((done) => {
      const began = performance.now();
      const say = (text) => { said.push(what + ": " + text + " (" + Math.round(performance.now() - began) + " ms)"); };
      const timer = setTimeout(() => { say("NO ANSWER"); done("no answer"); }, ms);
      try {
        const request = ask();
        request.onsuccess = () => { clearTimeout(timer); const { result } = request; say(result instanceof IDBDatabase ? "open" : result instanceof Blob ? "file of " + result.size : Array.isArray(result) ? result.length + " " + JSON.stringify(result).slice(0, 160) : JSON.stringify(result) + (result && result.data instanceof Blob ? " file of " + result.data.size : "")); done(result); };
        request.onerror = () => { clearTimeout(timer); say("error " + request.error); done("error"); };
        request.onblocked = () => say("blocked");
      } catch (error) { clearTimeout(timer); say("thrown " + error); done("error"); }
    });
    const db = await inTime("open", () => indexedDB.open("quilto"), 30000);
    if (!(db instanceof IDBDatabase)) return said.join("\\n    ");
    const of = (name, mode) => db.transaction(name, mode).objectStore(name);
    ${code}
    db.close();
    return said.join("\\n    ");
  })()`);
  await page.close();
  return said as string;
}
const LOOK = `
    for (const name of ["originals", "pictures", "collages"]) await inTime("count " + name, () => of(name).count());
    for (const name of ["originals", "pictures", "collages"]) {
      const keys = await inTime("keys of " + name, () => of(name).getAllKeys());
      if (Array.isArray(keys)) for (const key of keys) await inTime("get " + name + " " + JSON.stringify(key).slice(-20), () => of(name).get(key));
    }`;


for (let round = 0; round < 8; round++)
  test(`an import that is cut off ${round}`, async ({ playwright, baseURL, browserName }) => {
    test.setTimeout(500_000);
    const folder = await mkdtemp(join(tmpdir(), "quilto-hang-"));
    const context = await playwright[browserName].launchPersistentContext(folder, { baseURL: baseURL! });
    const page = await context.newPage();
    page.on("dialog", (dialog) => void dialog.accept());
    const say = (text: string) => console.log(`IMPORT ${round} ${round % 4 ? "frame" : "worker"} ${text}`);
    const add = (count: number, from: number) => generatePhotos(page, Array.from({ length: count }, (_, i) => ({ name: `${from + i}.jpg`, width: 600, height: 700, color: ["#c03030", "#30a050", "#3060d0"][i % 3]!, topColor: `#${(0x100000 + (from + i) * 4099).toString(16)}` })));
    // The same script in a frame of the page instead of a worker.
    if (round % 4 !== 0) await page.addInitScript(() => {
      if (window !== top) return;
      const Old = Worker;
      window.Worker = class {
        constructor(url: string | URL, options?: WorkerOptions) {
          if (!String(url).includes("keeping")) return new Old(url, options) as never;
          const target = new EventTarget() as any;
          const frame = document.createElement("iframe");
          frame.hidden = true;
          frame.srcdoc = "<!doctype html><title>keeping</title>";
          const waiting: unknown[] = [];
          let isReady = false;
          const give = (data: unknown) => frame.contentWindow!.dispatchEvent(new (frame.contentWindow as any).MessageEvent("message", { data }));
          target.postMessage = (data: unknown) => { const copy = structuredClone(data); isReady ? setTimeout(() => give(copy)) : waiting.push(copy); };
          target.terminate = () => frame.remove();
          target.addEventListener("message", (event: MessageEvent) => target.onmessage?.(event));
          target.addEventListener("error", (event: Event) => target.onerror?.(event));
          frame.addEventListener("load", () => {
            const inside = frame.contentWindow as any;
            inside.postMessage = (data: unknown, options?: StructuredSerializeOptions) => {
              const copy = structuredClone(data, options);
              setTimeout(() => target.dispatchEvent(new MessageEvent("message", { data: copy })));
            };
            const script = inside.document.createElement("script");
            script.type = "module";
            script.src = String(new URL(url, location.href));
            script.onload = () => { isReady = true; waiting.splice(0).forEach(give); };
            script.onerror = () => console.log("FRAME failed");
            inside.document.head.append(script);
          }, { once: true });
          document.documentElement.append(frame);
          return target;
        }
      } as never;
    });
    page.on("console", (message) => /FRAME|rror/.test(message.text()) && say(message.text().slice(0, 200)));
    page.on("pageerror", (error) => say(`error ${error.message.slice(0, 200)}`));
    await page.goto("/");
    await page.locator("#choose-photos").setInputFiles(await add(3, 0));
    await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 });
    const text = () => page.evaluate(() => document.body.innerText.replace(/\s+/g, " ").slice(0, 330));
    const counts: string[] = [];
    let reloads = 0;
    for (; reloads < 40; reloads++) {
      await page.locator("#choose-photos").setInputFiles(await add(6, 3 + reloads * 6));
      await page.waitForTimeout(Math.random() * 600);
      await page.reload();
      const began = Date.now();
      const isBack = await expect(page.locator("#photo-count")).toHaveText(/^([3-9]|\d\d+) photos$/, { timeout: 6000 }).then(() => true, () => false);
      counts.push(`${parseInt((await page.locator("#photo-count").textContent()) || "-1")} in ${Date.now() - began} ms`);
      if (!isBack) break;
      const last = counts.slice(-6).map((count) => parseInt(count));
      if (last.length === 6 && last.every((count) => count === last[0])) {
        say(`${reloads} reloads, and nothing new is kept any more: ${last[0]} photos`);
        await page.locator("#choose-photos").setInputFiles(await add(2, 900));
        await page.waitForTimeout(20_000);
        say(`20 s after adding 2: ${await page.locator("#photo-count").textContent()}, keeping says "${await page.locator("#keeping").textContent()}"`);
        say(`beside it\n    ${await ask(context, `
          for (const name of ["originals", "pictures", "collages"]) await inTime("count " + name, () => of(name).count());
          for (const name of ["originals", "pictures", "collages"]) await inTime("write " + name, () => of(name, "readwrite").put(new Blob(["x"]), "probe"));`)}`);
        return void (await context.close());
      }
    }
    say(`${reloads} reloads in order: ${counts.join(", ")}`);
    if (reloads < 40) {
      say(`says: ${await text()}`);
      say(`beside it\n    ${await ask(context, LOOK.slice(0, LOOK.indexOf("for (const name", 20)))}`);
      say(`after 30 s more: ${await expect(page.locator("#photo-count")).toHaveText(/^([3-9]|\d\d+) photos$/, { timeout: 30_000 }).then(() => "back", () => "not back")}: ${await text()}`);
    }
    await context.close();
  });
