import { createHash } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";
import { removeAllPhotos } from "./removing-photos.ts";

const COUNT = 3;

/** Of every stored original, read in full. */
function storedHashes(page: Page): Promise<string[]> {
  return page.evaluate(() => new Promise<string[]>((resolve, reject) => {
    const opening = indexedDB.open("quilto");
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => {
      const asked = opening.result.transaction("originals").objectStore("originals").getAll();
      asked.onsuccess = () => {
        opening.result.close();
        resolve(Promise.all((asked.result as Blob[]).map(async (file) => {
          try {
            return [...new Uint8Array(await crypto.subtle.digest("SHA-256", await file.arrayBuffer()))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
          } catch (error) {
            return `unreadable: ${error}`;
          }
        })).then((all) => all.sort()));
      };
    };
  }));
}

test.use({ actionTimeout: 60_000 });

for (let round = 0; round < 8; round++)
  test(`the originals are the same bytes after a late Undo and after a reload, ${round}`, async ({ page }) => {
    test.setTimeout(240_000);
    const slow = { timeout: 60_000 };
    page.on("dialog", (dialog) => void dialog.accept());
    await page.route(/keeping-worker/, async (route) => {
      const answer = await route.fetch();
      const text = (await answer.text()).replace(/6e4|60000|60_000/, "300");
      await route.fulfill({ response: answer, headers: { ...answer.headers(), "cache-control": "no-store" }, body: text });
    });
    await page.goto("/");
    const files = await generatePhotos(page, Array.from({ length: COUNT }, (_, i) => ({ name: `photo-${round}-${i}.jpg`, width: i % 2 ? 600 : 900, height: 700, color: ["#c03030", "#30a050", "#3060d0"][i]!, topColor: "#f4f0e0", noisy: true })));
    const expected = files.map(({ buffer }) => createHash("sha256").update(buffer).digest("hex")).sort();
    const settled = async () => {
      await expect(page.locator("#photo-count")).toHaveText(`${COUNT} photos`, slow);
      await expect(page.locator("#keeping")).toHaveText("Kept on this device", slow);
    };
    await page.locator("#choose-photos").setInputFiles(files);
    await settled();
    expect(await storedHashes(page), "stored").toEqual(expected);
    await page.reload();
    await settled();
    const bringBack = await removeAllPhotos(page);
    await page.waitForTimeout(3000); // Ten times the short minute.
    await bringBack();
    await settled();
    expect(await storedHashes(page), "after a late Undo").toEqual(expected);
    await page.reload();
    await settled();
    expect(await storedHashes(page), "after a reload").toEqual(expected);
    // Once more, in the same visit.
    await (await removeAllPhotos(page))();
    await settled();
    await page.reload();
    await settled();
    expect(await storedHashes(page), "after an Undo at once and a reload").toEqual(expected);
    console.log(`round ${round}: ${COUNT} originals of ${files.map(({ buffer }) => buffer.length).join(", ")} bytes are the same at every step`);
  });
