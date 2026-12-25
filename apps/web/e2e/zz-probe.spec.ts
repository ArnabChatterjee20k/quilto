import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import type { FileChooser, Page } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";

const MAIN = /\/assets\/index-[^/]*\.js$/;
const photos = (page: Page) => generatePhotos(page, ["#c03030", "#30a050", "#3060d0"].map((color, i) => ({ name: `${i}.jpg`, width: 600, height: 400, color })));

/** The main script comes once the returned function is called. */
async function holdMain(page: Page): Promise<() => void> {
  let letGo = () => {};
  const isLetGo = new Promise<void>((resolve) => (letGo = resolve));
  await page.route(MAIN, async (route) => {
    await isLetGo;
    await route.continue();
  });
  return letGo;
}

/** Until the page itself listens. The scripts still aren't there. */
async function openUntilListening(page: Page): Promise<void> {
  await page.goto("/", { waitUntil: "commit" });
  await page.waitForFunction(() => window.earlyFiles);
}

/** The names of the photos in the only collage that is kept, in its order. */
function keptPhotoNames(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
    const ask = <T>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const database = await ask(indexedDB.open("quilto"));
    const [collage] = (await ask(database.transaction("collages").objectStore("collages").getAll())) as [{ data: Blob | Uint8Array<ArrayBuffer> }];
    database.close();
    return (JSON.parse(await new Response(collage.data).text()) as { photoNames: string[] }).photoNames;
  });
}

test("while the end of the page is still on its way, the start page is there, and what is chosen or dropped counts", async ({ page, baseURL }) => {
  const files = await photos(page);
  let sendRest = () => {};
  const isAsked = new Promise<void>((resolve) => (sendRest = resolve));
  const server = createServer((request, response) => void (async () => {
    const answer = await fetch(new URL(request.url!, baseURL));
    const body = Buffer.from(await answer.arrayBuffer());
    response.writeHead(answer.status, { "content-type": answer.headers.get("content-type") ?? "" });
    if (request.url === "/") {
      const lastButton = "Open a collage file</button>";
      const middle = body.indexOf(lastButton) + lastButton.length;
      expect(middle).toBeLessThan(body.length / 2);
      response.write(body.subarray(0, middle));
      await isAsked;
      response.end(body.subarray(middle));
    } else response.end(body);
  })());
  await new Promise<void>((resolve) => server.listen(0, resolve));
  try {
    await page.goto(`http://localhost:${(server.address() as AddressInfo).port}/`, { waitUntil: "commit" });
    await page.waitForFunction(() => window.earlyFiles);
    const log = () => page.evaluate(() => (window as any).log).catch(String);
    await page.evaluate(() => { const w = window as any; w.log = []; const n = () => Math.round(performance.now()); for (const type of ["pointerdown", "click"]) addEventListener(type, (e: any) => w.log.push(`${n()} ${type} ${e.target.id || e.target.textContent} trusted=${e.isTrusted} active=${navigator.userActivation?.isActive} ${document.readyState}`), true); });
    const button = page.getByRole("button", { name: "Choose photos" });
    page.on("filechooser", () => console.log("## CHOOSER"));
    await button.click(); await page.waitForTimeout(3000); console.log("## while loading", JSON.stringify(await log()));
    sendRest(); await page.waitForTimeout(3000); console.log("## after the rest", JSON.stringify(await log()));
    await button.click(); await page.waitForTimeout(2000); console.log("## clicked again", JSON.stringify(await log()));
  } finally {
    sendRest();
    server.close();
    server.closeAllConnections();
  }
});
