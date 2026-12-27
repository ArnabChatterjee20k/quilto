import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";

/** What all but a fifth of what is around the letters needs. White letters with a shadow over the white squares of Checkerboard have 2.4, and can be read. The next preset has 4.1. */
const needed = (preset: string) => (preset === "Checkerboard" ? 2.2 : 3.5);

/** The contrast that all but a fifth of what is right around the letters has at least. `marked` is the same picture with the letters in green, which tells where they are. */
function contrastAround(blank: Page, shown: Buffer, marked: Buffer): Promise<number | undefined> {
  return blank.evaluate(async (pictures) => {
    const [shown, marked] = await Promise.all(pictures.map(async (base64) => {
      const image = new Image();
      image.src = `data:image/png;base64,${base64}`;
      await image.decode();
      const context = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height }).getContext("2d")!;
      context.drawImage(image, 0, 0);
      return context.getImageData(0, 0, image.width, image.height);
    })) as [ImageData, ImageData];
    const { width, height } = shown, letters: number[] = [];
    const isLetter = (at: number) => marked.data[at * 4]! < 60 && marked.data[at * 4 + 1]! > 200 && marked.data[at * 4 + 2]! < 60;
    for (let at = 0; at < width * height; at++) if (isLetter(at)) letters.push(at);
    const light = (at: number) => [0.2126, 0.7152, 0.0722].reduce((sum, share, part) => {
      const value = shown.data[at * 4 + part]! / 255;
      return sum + share * (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
    }, 0);
    /** Every pixel up to `reach` away from a letter. */
    const near = (reach: number) => new Set(letters.flatMap((at) => Array.from({ length: (reach * 2 + 1) ** 2 }, (_, i) => at + ((i % (reach * 2 + 1)) - reach) + (Math.floor(i / (reach * 2 + 1)) - reach) * width)));
    const own = light(letters.sort((one, other) => light(one) - light(other))[letters.length >> 1]!), edges = near(1);
    const around = [...near(3)].filter((at) => at >= 0 && at < width * height && !edges.has(at)).map((at) => (Math.max(light(at), own) + 0.05) / (Math.min(light(at), own) + 0.05));
    return around.sort((one, other) => one - other)[Math.floor(around.length / 5)];
  }, [shown.toString("base64"), marked.toString("base64")]);
}

/** Opens Quilto with a title, and gives what measures it on a preset. */
async function withTitle(page: Page) {
  await page.goto("/");
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, ["#8899aa", "#99aa88", "#aa9988", "#9988aa"].map((color, i) => ({ name: `photo-${i}.jpg`, width: 400, height: 300, color }))));
  await expect(page.locator("#photo-count")).toHaveText("4 photos");
  const text = page.locator("#text-section");
  await text.evaluate((section: HTMLDetailsElement) => (section.open = true));
  await page.locator("#add-title").click();
  await page.locator("#text-words").fill("Our summer by the sea");
  const blank = await page.context().newPage();
  await page.bringToFront();
  const picture = async () => {
    await page.locator("#collage").focus();
    await page.keyboard.press("Escape"); // Without the frame around the title.
    await page.waitForTimeout(100);
    return page.locator("#collage").screenshot();
  };
  const contrastOn = async (preset: Locator) => {
    await preset.evaluate((item: HTMLElement) => item.click());
    await page.waitForTimeout(300);
    const shown = await picture();
    await text.getByRole("button", { name: "Our summer" }).click();
    await page.locator("#text-own-color").fill("#00ff00");
    const contrast = await contrastAround(blank, shown, await picture());
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    return contrast ?? 0;
  };
  return { presets: page.locator("#preset-strip").getByRole("radio"), contrastOn };
}

const PARTS = 4;
for (let part = 0; part < PARTS; part++) test(`a title that nobody changed can be read on every preset, part ${part + 1} of ${PARTS}`, async ({ page }) => {
  test.setTimeout(300_000);
  const { presets, contrastOn } = await withTitle(page);
  const count = await presets.count(), hardToRead: string[] = [];
  expect(count).toBeGreaterThan(75);
  for (let i = part; i < count; i += PARTS) {
    const name = await presets.nth(i).getAttribute("aria-label") ?? "";
    const contrast = await contrastOn(presets.nth(i));
    if (contrast < needed(name)) hardToRead.push(`${name}: ${contrast.toFixed(1)}`);
  }
  expect(hardToRead).toEqual([]);
});

test("a title with nothing behind it can be read on squares of black and white, and stays without anything behind it", async ({ page }) => {
  test.setTimeout(120_000);
  const { presets, contrastOn } = await withTitle(page);
  const behind = (name: string) => page.locator("#text-backing").getByRole("radio", { name, exact: true });
  await behind("Shadow").click();
  await behind("Nothing").click();
  for (const name of ["Checkerboard", "Love notes"]) expect(await contrastOn(presets.and(page.getByRole("radio", { name, exact: true }))), name).toBeGreaterThan(needed(name));
  await page.locator("#text-section").getByRole("button", { name: "Our summer" }).click();
  await expect(behind("Nothing")).toBeChecked();
});
