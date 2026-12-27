import type { Page } from "@playwright/test";

/** Faces are found once the answer is called. */
export async function holdFaceFinder(page: Page): Promise<() => void> {
  let bring = () => {};
  const mayCome = new Promise<void>((resolve) => (bring = resolve));
  await page.context().route(/quilto_faces.*\.wasm/, async (route) => {
    await mayCome;
    await route.continue();
  });
  return bring;
}

/** How many of the kept photos have a face. */
export function photosWithFaces(page: Page): Promise<number> {
  return page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve) => {
      const request = indexedDB.open("quilto");
      request.onsuccess = () => resolve(request.result);
    });
    const all = await new Promise<unknown[]>((resolve) => {
      const request = database.transaction("pictures").objectStore("pictures").getAll();
      request.onsuccess = () => resolve(request.result);
    });
    database.close();
    const texts = await Promise.all(all.map((picture) => (picture instanceof Blob ? picture.text() : "")));
    return texts.filter((text) => text.includes('"faces":[{')).length;
  });
}
