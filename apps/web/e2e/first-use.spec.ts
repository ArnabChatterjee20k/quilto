import { copyFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";

/** The pictures stay in the test's folder, to look at them side by side. */
for (const isPrivate of [true, false]) test(`${isPrivate ? "private window" : "own profile"}: photos are added, shown and saved as a picture, and are still there in the next visit`, async ({ page: privatePage, browserName, playwright, launchOptions, baseURL }) => {
  test.setTimeout(120_000);
  const context = isPrivate ? undefined : await playwright[browserName].launchPersistentContext(test.info().outputPath("profile"), { ...launchOptions, baseURL: baseURL!, viewport: { width: 1200, height: 800 } });
  const page = context ? await context.newPage() : privatePage;
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(`error: ${error}`));
  page.on("console", (message) => ["error", "warning"].includes(message.type()) && problems.push(`${message.type()}: ${message.text()}`));
  const pictures = (name: string) => test.info().outputPath(`${browserName}-${name}`);
  try {
    await page.goto("/");
    await expect(page.locator("#empty")).toBeVisible();
    const colors = ["#c03030", "#30a050", "#3060d0", "#e0b030", "#8030c0", "#30b0b0"];
    const files = await generatePhotos(page, colors.map((color, i) => ({ name: `${i}.jpg`, width: i % 2 ? 900 : 1600, height: 1200, color, topColor: "#f0e8d8", noisy: true })));
    await page.locator("#choose-photos").setInputFiles(files);
    await expect(page.locator("#photo-count")).toHaveText("6 photos");
    await expect(page.locator("#export")).toBeEnabled();
    await page.screenshot({ path: pictures("screen.png") });

    for (const type of ["PNG", "JPEG"]) {
      await page.locator("#export").click();
      await page.getByRole("radio", { name: type }).click();
      const [download] = await Promise.all([page.waitForEvent("download", { timeout: 30_000 }), page.getByRole("button", { name: "Save image" }).click()]);
      await copyFile(await download.path(), pictures(`saved.${type.toLowerCase()}`));
      await expect(page.locator("#saving")).toBeHidden();
    }

    await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 15_000 });
    const look = () => page.evaluate(async () => {
      const ask = <V>(request: IDBRequest<V>) => new Promise<V>((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
      const out: string[] = [];
      try {
        const db = await ask(indexedDB.open("quilto"));
        for (const store of db.objectStoreNames) {
          out.push(`${store} ${await ask(db.transaction(store).objectStore(store).count())}`);
          const first = (await ask(db.transaction(store).objectStore(store).getAll()))[0] as any;
          const blob = first instanceof Blob ? first : first?.data;
          out.push(`first ${blob && `${blob.size} read ${await blob.arrayBuffer().then((b: ArrayBuffer) => b.byteLength, String)}`}`);
        }
        db.close();
      } catch (error) { out.push(String(error)); }
      out.push(await navigator.storage.getDirectory().then(() => "private folder", (error) => `private folder: ${error}`));
      const gl = document.createElement("canvas").getContext("webgl2");
      out.push(gl ? String(gl.getParameter(gl.getExtension("WEBGL_debug_renderer_info")?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER)) : "no WebGL2");
      out.push(`session ${JSON.stringify({ ...sessionStorage })}`, `note: ${document.querySelector("#kept-note")!.textContent!.trim().replace(/\s+/g, " ")}`, `status: ${document.querySelector("#status")!.textContent}`, `keeping: ${document.querySelector("#keeping")!.textContent}`);
      return out.join("\n  ");
    });
    console.log("Before the reload:\n ", await look());
    await page.reload();
    await page.waitForTimeout(4000);
    console.log("After it:\n ", await look());
    await expect(page.locator("#photo-count")).toHaveText("6 photos");
    await expect(page.locator("#export")).toBeEnabled();
    await page.screenshot({ path: pictures("next-visit.png") });
  } finally {
    await context?.close();
    if (problems.length > 0) console.log(`The page said:\n${problems.join("\n")}`);
  }
});
