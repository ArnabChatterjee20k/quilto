/** Makes WebKit's database hang as in #739, with Quilto from before it was mended, then looks whether another database answers. */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { webkit } from "@playwright/test";
import type { Page } from "@playwright/test";
import { generatePhotos } from "../e2e/generated-photos.ts";

const URL_OF_APP = "http://localhost:4390/";

const use = (page: Page, task: "write" | "read" | "read quilto", name: string, waitMs: number) => page.evaluate(async ([task, name, waitMs]) => {
  const from = performance.now();
  const steps: string[] = [];
  const work = async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open(name, 1);
      r.onupgradeneeded = () => void r.result.createObjectStore("c");
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    steps.push("open");
    if (task === "write") {
      await new Promise<void>((resolve, reject) => {
        const t = db.transaction("c", "readwrite");
        for (let i = 0; i < 20; i++) t.objectStore("c").put(new File([new Uint8Array(1_000_000).fill(i)], ""), i);
        t.oncomplete = () => resolve();
        t.onabort = () => reject(t.error);
      });
      steps.push("written");
    }
    const store = task === "read quilto" ? "collages" : "c";
    const all = await new Promise<unknown[]>((resolve) => {
      const g = db.transaction(store).objectStore(store).getAll();
      g.onsuccess = () => resolve(g.result);
    });
    steps.push(`${all.length} entries`);
    if (store === "c") steps.push(`last byte ${new Uint8Array(await (all.at(-1) as Blob).slice(-1).arrayBuffer())[0]}`);
    db.close();
    return "done";
  };
  const end = await Promise.race([work().catch(String), new Promise<string>((resolve) => setTimeout(resolve, waitMs, "NO ANSWER"))]);
  return `${steps.join(", ")}: ${end} after ${Math.round(performance.now() - from)} ms`;
}, [task, name, waitMs] as const);

const isBack = (page: Page) => page.waitForFunction(() => document.querySelector("#photo-count")?.textContent === "3 photos", undefined, { timeout: 10_000 }).then(() => true, () => false);

for (let session = 1; session <= Number(process.argv[2]); session++) {
  const folder = await mkdtemp(join(tmpdir(), "hang-"));
  let context = await webkit.launchPersistentContext(folder, { viewport: { width: 1280, height: 800 } });
  let page = context.pages()[0] ?? (await context.newPage());
  page.on("dialog", (dialog) => void dialog.accept());
  await page.goto(URL_OF_APP);
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, ["red", "green", "blue"].map((color, i) => ({ name: `${i}.jpg`, color, width: 1200, height: 900 }))));
  await page.waitForFunction(() => document.querySelector("#keeping")?.textContent === "Kept on this device", undefined, { timeout: 60_000 });
  let hung = 0;
  for (let round = 1; round <= 60 && !hung; round++) {
    await page.getByRole("radio", { name: round % 2 ? "Grid" : "Columns", exact: true }).click();
    await page.reload();
    if (!(await isBack(page))) hung = round;
  }
  console.log(`session ${session}: ${hung ? `hung in round ${hung}` : "didn't hang in 60 rounds"}`);
  if (hung) {
    console.log("  the first:", await use(page, "read quilto", "quilto", 5000));
    console.log("  another database, same page:", await use(page, "write", "second", 20_000));
    await page.reload();
    console.log("  after a reload, the first:", await use(page, "read quilto", "quilto", 5000));
    console.log("  after a reload, the second:", await use(page, "read", "second", 10_000));
    console.log("  after a reload, a third:", await use(page, "write", "third", 20_000));
    const tab = await context.newPage();
    await tab.goto(URL_OF_APP);
    console.log("  another tab, a fourth:", await use(tab, "write", "fourth", 20_000));
    await context.close();
    await new Promise((resolve) => setTimeout(resolve, 3000));
    context = await webkit.launchPersistentContext(folder);
    page = context.pages()[0] ?? (await context.newPage());
    await page.goto(URL_OF_APP);
    console.log("  browser started anew, the first:", await use(page, "read quilto", "quilto", 10_000));
    for (const name of ["second", "third", "fourth"]) console.log(`  browser started anew, the ${name}:`, await use(page, "read", name, 10_000));
  }
  await context.close();
  await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
}
