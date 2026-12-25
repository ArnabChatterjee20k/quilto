import { expect, test } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";

for (let round = 0; round < 40; round++)
  test(`a change and a reload at once ${round}`, async ({ page }) => {
    test.setTimeout(240_000);
    page.on("console", (message) => message.type() !== "log" && console.log(`CONSOLE ${round}: ${message.text()}`));
    page.on("requestfailed", (request) => console.log(`FAILED ${round}: ${request.url()} ${request.failure()?.errorText}`));
    await page.addInitScript(() => {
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
          super(url, options);
          if (!String(url).includes("keeping")) return;
          address = url;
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
    });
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
    console.log(`RELOADS ${round}: ${reloads} in order`);
    if (reloads === 40) return;
    await look("after 5 s");
    say(`the page itself opens the storage: ${await page.evaluate(() => (window as any).openHere())}`);
    say(`back after up to 15 s more: ${await photosBack(15_000)}`);
    await page.evaluate(() => (window as any).openInAnother());
    await page.waitForTimeout(5000);
    await look("then, with a second worker");
    await page.reload();
    say(`back after another reload: ${await photosBack(15_000)}`);
    await look("at the end");
  });
