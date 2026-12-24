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
