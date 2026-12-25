import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";

for (let round = 0; round < 24; round++)
  test(`a change and a reload at once ${round}`, async ({ playwright, baseURL, browserName }) => {
    const way = ["as it is", "ended by the page", "bytes", "bytes, and reading only reads"][round % 4]!;
    const folder = await mkdtemp(join(tmpdir(), "quilto-hang-"));
    const open = () => playwright[browserName].launchPersistentContext(folder, { baseURL: baseURL! });
    let context = await open();
    const page = await context.newPage();
    test.setTimeout(240_000);
    page.on("console", (message) => message.type() !== "log" && console.log(`CONSOLE ${round}: ${message.text()}`));
    page.on("requestfailed", (request) => console.log(`FAILED ${round}: ${request.url()} ${request.failure()?.errorText}`));
    await page.addInitScript((way) => {
      window.addEventListener("load", () => addEventListener("pagehide", () => way === "ended by the page" && made?.terminate()));
      let made: Worker | undefined;
      const heard: string[] = [];
      const say = (text: string) => heard.push(`${Math.round(performance.now())} ${text}`);
      const Old = Worker;
      let address: string | URL = "";
      const listen = (worker: Worker, name: string) => {
        worker.addEventListener("message", (event) => {
          if ("probe" in event.data) event.stopImmediatePropagation();
          say(`${name}: ${event.data.probe ?? `got ${Object.keys(event.data).join()}`}`);
        });
        worker.addEventListener("error", (event) => say(`${name}: error ${event.message}`));
      };
      window.Worker = class extends Old {
        constructor(url: string | URL, options?: WorkerOptions) {
          super(url, { ...options, name: String(url).includes("keeping") ? way : "" });
          if (!String(url).includes("keeping")) return;
          address = url;
          made = this;
          say("made");
          listen(this, "first");
        }
      };
      Object.assign(window, { heard,
        openHere: () => new Promise((resolve) => {
          const began = performance.now();
          const opening = indexedDB.open("quilto");
          opening.onsuccess = () => {
            const count = opening.result.transaction("originals").objectStore("originals").count();
            count.onsuccess = () => { opening.result.close(); resolve(`${count.result} originals after ${Math.round(performance.now() - began)} ms`); };
          };
          opening.onblocked = () => resolve("blocked");
          opening.onerror = () => resolve(`error ${opening.error}`);
          setTimeout(() => resolve("no answer in 5 s"), 5000);
        }),
        openInAnother: () => {
          const second = new Old(address, { type: "module" });
          listen(second, "second");
          second.postMessage({ task: "open", wantedId: sessionStorage.getItem("collage"), asksForRoom: false });
          setTimeout(() => second.terminate(), 4000);
        } });
    }, way);
    const photosBack = (timeout: number) => expect(page.locator("#photo-count")).toHaveText("3 photos", { timeout }).then(() => true, () => false);
    const say = (text: string) => console.log(`STUCK ${round} ${text}`);
    const look = async (when: string) => say(`${when}: ${await page.evaluate(async () => JSON.stringify({ heard: (window as any).heard, ids: [sessionStorage.getItem("collage"), localStorage.getItem("last-open-collage")], count: document.querySelector("#photo-count")!.textContent, said: document.body.innerText.replace(/\s+/g, " ").slice(0, 450), locks: await navigator.locks.query() }))}`);
    await page.goto("/");
    await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, ["#c03030", "#30a050", "#3060d0"].map((color, i) => ({ name: `${i}.jpg`, width: 600, height: 700, color }))));
    await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 });
    let reloads = 0;
    for (; reloads < 40; reloads++) {
      const next = ["Mosaic", "Grid", "Rows"][reloads % 3]!;
      await page.getByRole("radio", { name: next, exact: true }).click();
      await page.reload();
      if (!(await photosBack(5000))) break;
    }
    console.log(`RELOADS ${way}: ${reloads} in order`);
    if (reloads === 40) return void (await context.close());
    await look("after 5 s");
    const isBack = (tab: Page) => expect(tab.locator("#photo-count")).toHaveText("3 photos", { timeout: 10_000 }).then(() => true, () => false);
    const second = await context.newPage();
    await second.goto("/");
    say(`NOW a second tab beside it: ${await isBack(second)}`);
    await page.close();
    await second.reload();
    say(`NOW the first tab closed, the second loaded again: ${await isBack(second)}`);
    const blank = await context.newPage();
    for (const tab of context.pages()) if (tab !== blank) await tab.close();
    await blank.waitForTimeout(3000);
    await blank.goto("/");
    say(`NOW all tabs closed, and a new one: ${await isBack(blank)}`);
    await context.close();
    context = await open();
    const again = await context.newPage();
    await again.goto("/");
    say(`NOW the browser started anew: ${await isBack(again)}, ${await again.evaluate(() => document.body.innerText.replace(/\s+/g, " ").slice(0, 300))}`);
    await context.close();
  });
