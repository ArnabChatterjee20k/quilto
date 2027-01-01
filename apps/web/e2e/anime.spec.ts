import { expect, test } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";

test("all photos turn into anime in one step, faces are hidden, and Undo brings the photos back", async ({ page }) => {
  test.slow();
  await page.goto("/");
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, [
    { name: "Priya at home.jpg", width: 900, height: 600, color: "#7a9a6a", face: [0.5, 0.45, 0.14] },
    { name: "two friends.jpg", width: 800, height: 800, color: "#6a7a9a", faces: [[0.3, 0.4, 0.12], [0.7, 0.45, 0.12]] },
    { name: "hill.jpg", width: 600, height: 900, color: "#3a8a5a", topColor: "#9acaea" },
  ]));
  await expect(page.locator("#photo-count")).toHaveText("3 photos");
  await expect(page.locator("#keeping")).toHaveText("Kept on this device");
  const picture = () => page.locator("#collage").screenshot().then((taken) => taken.toString("base64"));
  const settled = async () => {
    let before = "";
    await expect.poll(async () => before === (before = await picture()), { intervals: [700] }).toBe(true);
    return before;
  };
  await page.locator("#photo-colors-section > summary").click();
  await page.locator("#anime-part > summary").click();
  const before = await settled();

  const note = page.locator("#anime-note");
  await page.getByRole("button", { name: "Turn all photos into anime" }).click();
  await expect(note).toContainText("3 photos are anime now, with 3 hidden faces.", { timeout: 40_000 });
  await expect(note).toContainText("Look at each one before you share it");
  await expect.poll(picture).not.toBe(before);
  await settled();
  await expect(page.locator("#photo-count")).toHaveText("3 photos");

  // Undo brings back photos that can be painted, and not the painted ones.
  const painted = await picture();
  await page.locator("#undo").click();
  await expect.poll(picture, { timeout: 15_000 }).not.toBe(painted);
  await page.getByRole("button", { name: "Turn all photos into anime" }).click();
  await page.locator("#anime-part").getByRole("button", { name: "Stop" }).click();
  await expect(note).toHaveText("Stopped. Your photos are as they were.");
  await page.locator("#redo").click();

  // What is kept for the next visit is the painted photos, which have other names, and they aren't painted twice.
  await expect(page.locator("#keeping")).toHaveText("Kept on this device");
  await page.reload();
  await expect(page.locator("#photo-count")).toHaveText("3 photos");
  await page.locator("#photo-colors-section").evaluate((section: HTMLDetailsElement) => (section.open = true));
  await page.locator("#anime-part > summary").click();
  await page.getByRole("button", { name: "Turn all photos into anime" }).click();
  await expect(note).toHaveText("All photos are anime already. Undo it first to try another style.");
});

test("painting can be stopped, and then the photos stay as they were", async ({ page }) => {
  test.slow();
  await page.goto("/");
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, Array.from({ length: 12 }, (_, i) => ({ name: `${i}.jpg`, width: 1200, height: 900, color: "teal" }))));
  await expect(page.locator("#photo-count")).toHaveText("12 photos");
  await page.locator("#photo-colors-section > summary").click();
  await page.locator("#anime-part > summary").click();
  await page.getByRole("button", { name: "Turn all photos into anime" }).click();
  await page.locator("#anime-part").getByRole("button", { name: "Stop" }).click();
  await expect(page.locator("#anime-note")).toHaveText("Stopped. Your photos are as they were.");
  await expect(page.getByRole("button", { name: "Turn all photos into anime" })).toBeVisible();
  await expect(page.locator("#photo-count")).toHaveText("12 photos");
});

test("every style draws another picture, and faces stay when they aren't to be hidden", async ({ page }) => {
  test.slow();
  await page.goto("/");
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, [{ name: "friend.jpg", width: 900, height: 900, color: "#7a9a6a", face: [0.5, 0.45, 0.2] }]));
  await expect(page.locator("#keeping")).toHaveText("Kept on this device");
  await page.locator("#photo-colors-section > summary").click();
  await page.locator("#anime-part > summary").click();
  const note = page.locator("#anime-note"), hides = page.getByRole("checkbox", { name: "Hide faces" }), pictures = new Set<string>();
  await expect(hides).toBeChecked();
  for (const [style, isHidden] of [["Soft", true], ["90s", true], ["Manga", true], ["Manga", false]] as const) {
    await page.locator("#anime-style").getByText(style, { exact: true }).click();
    await hides.setChecked(isHidden);
    await page.getByRole("button", { name: "Turn all photos into anime" }).click();
    await expect(note).toContainText(isHidden ? "1 photo is anime now, with 1 hidden face." : "1 photo is anime now. People can still be recognized.", { timeout: 40_000 });
    await page.waitForTimeout(1500); // Until the sharper copy is drawn, too.
    pictures.add((await page.locator("#collage").screenshot()).toString("base64"));
    await page.locator("#undo").click();
    await page.waitForTimeout(500);
  }
  expect(pictures.size).toBe(4);
});

test("the AI is only downloaded when it is chosen, and without it the photos stay as they were", async ({ page }) => {
  const asked: string[] = [];
  await page.route(/\/models\/|\/anime-model-|\/ort-/, (route) => {
    asked.push(new URL(route.request().url()).pathname);
    return route.request().url().includes("/models/") ? route.abort() : route.continue();
  });
  await page.goto("/");
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, [{ name: "tree.jpg", width: 900, height: 600, color: "#3f6a2f" }]));
  await expect(page.locator("#keeping")).toHaveText("Kept on this device");
  await page.locator("#photo-colors-section > summary").click();
  await page.locator("#anime-part > summary").click();
  const button = page.getByRole("button", { name: "Turn all photos into anime" });
  await button.click();
  await expect(page.locator("#anime-note")).toContainText("1 photo is anime now");
  expect(asked).toEqual([]);
  await page.locator("#undo").click();
  await page.locator("#anime-style").getByText("AI", { exact: true }).click();
  await button.click();
  await expect(page.locator("#anime-note")).toHaveText("The AI couldn’t be loaded, so your photos are as they were. Check your connection, or try another style.");
  expect(asked.some((path) => path.includes("/models/"))).toBe(true);
  await expect(button).toBeVisible();
});
