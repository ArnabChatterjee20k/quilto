import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { openAllFonts } from "./fonts.ts";
import { generatePhotos } from "./generated-photos.ts";
import { kept } from "./kept.ts";

const LOVE = "ভালোবাসা";
test.slow(); // Each font is a file of its own to read, and its letters are measured before they are shown.

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, ["#d02020", "#20a040"].map((color, i) => ({ name: `${i}.jpg`, width: 640, height: 480, color }))));
  await expect(page.locator("#status")).toContainText("Added");
});

async function addText(page: Page, words: string): Promise<void> {
  if (!(await page.locator("#text-section").evaluate((section: HTMLDetailsElement) => section.open))) await page.locator("#text-section > summary").click();
  await page.locator("#add-text").click();
  await expect(page.locator("#text-words")).toBeFocused();
  await page.keyboard.insertText(words);
  await expect(page.locator("#text-words")).toHaveValue(words);
}
/** The text as it is written to the device, as a version without these letters would have written it with `isFromBefore`. */
const keptText = (page: Page, isFromBefore = false) => page.evaluate(async (isFromBefore) => {
  const ask = <Value>(request: IDBRequest<Value>) => new Promise<Value>((resolve, reject) => Object.assign(request, { onsuccess: () => resolve(request.result), onerror: () => reject(request.error) }));
  const database = await ask(indexedDB.open("quilto"));
  const [key] = await ask(database.transaction("collages").objectStore("collages").getAllKeys());
  const collage = await ask(database.transaction("collages").objectStore("collages").get(key!)) as { data: Blob; format: number };
  const stored = JSON.parse(await collage.data.text()) as { choices: { texts: { ownLetters?: true }[] } };
  if (isFromBefore) {
    delete stored.choices.texts[0]!.ownLetters;
    await ask(database.transaction("collages", "readwrite").objectStore("collages").put({ ...collage, data: new Blob([JSON.stringify(stored)]) }, key));
  }
  database.close();
  return stored.choices.texts[0]!;
}, isFromBefore);
const families = (page: Page) => page.evaluate(() => [...document.fonts].filter(({ family, status }) => family.includes("quilto-script") && status === "loaded").map(({ family }) => family.replace(/["']|quilto-script-/g, "")).sort());
/** What is drawn of the texts. */
const picture = (page: Page) => page.locator("#texts").evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());

test("Bengali letters follow the font, and only the files that they need are loaded", async ({ page }) => {
  await addText(page, "Mia");
  await page.waitForLoadState("networkidle");
  expect(await families(page)).toEqual([]);
  await addText(page, LOVE);
  await expect.poll(() => families(page)).toContain("plain-bengali");
  await openAllFonts(page);
  const seen = new Set([await picture(page)]);
  for (const [font, face] of [["Caveat", "hand-bengali"], ["Fraunces", "serif-bengali"], ["Righteous", "round-bengali"]] as const) {
    await page.getByRole("radio", { name: font, exact: true }).click();
    await expect(page.getByRole("radio", { name: font, exact: true })).toBeChecked();
    await expect.poll(() => families(page)).toContain(face);
    await expect.poll(async () => seen.has(await picture(page))).toBe(false);
    seen.add(await picture(page));
  }
  expect(await families(page)).not.toContainEqual(expect.stringContaining("devanagari"));
});

test("a text from before keeps its letters until its words change, also after typing something and taking it back", async ({ page }) => {
  await addText(page, LOVE);
  await kept(page);
  expect((await keptText(page)).ownLetters).toBe(true);
  const written = await keptText(page, true);
  await page.reload();
  await expect(page.locator("#text-summary")).toHaveText(LOVE);
  await page.waitForLoadState("networkidle");
  expect(await families(page)).toEqual([]);
  const before = await picture(page);
  await page.locator("#text-section > summary").click();
  await page.locator("#text-list button").click();
  await page.locator("#text-words").fill(`${LOVE} ${LOVE}`);
  await expect.poll(() => families(page)).toContain("plain-bengali"); // The looks to choose from need others, too.
  await page.locator("#text-words").fill(LOVE);
  await page.locator("#text-words").blur();
  await kept(page);
  expect(await keptText(page)).toEqual(written);
  await page.locator("#collage").focus();
  await page.keyboard.press("Escape");
  await expect.poll(() => picture(page)).toBe(before);
});

test("without a connection the device's letters stand in, and that is said", async ({ page }) => {
  await page.route(/plain-bengali|script-letters/, (route) => route.abort());
  await addText(page, LOVE);
  await expect(page.locator("#font-missing")).toHaveText("This font needs a connection the first time. Until then, it looks different.");
  await page.unroute(/plain-bengali|script-letters/);
  await page.evaluate(() => dispatchEvent(new Event("online")));
  await expect(page.locator("#font-missing")).toBeHidden();
  await expect.poll(() => families(page)).toContain("plain-bengali");
});

test("a caption gets them, too, also where the settings show it", async ({ page }) => {
  const stage = (await page.locator("#stage").boundingBox())!;
  await page.mouse.click(stage.x + stage.width * 0.3, stage.y + stage.height * 0.4);
  await page.locator("#photo-toolbar").getByRole("button", { name: "Caption", exact: true }).click();
  await page.keyboard.insertText(LOVE);
  await expect.poll(() => families(page)).toEqual(["plain-bengali"]);
  await expect(page.locator("#caption-sample")).toHaveText(LOVE);
  await expect(page.locator("#caption-sample")).toHaveCSS("font-family", /quilto-montserrat.+quilto-script-plain-bengali.+sans-serif/);
});
