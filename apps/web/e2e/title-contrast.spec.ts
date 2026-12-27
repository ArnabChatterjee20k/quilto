import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { presetsInOrder } from "@quilto/engine";
import { generatePhotos } from "./generated-photos.ts";
import { showGroupOf } from "./preset-group.ts";

/** What all but a fifth of what is around the letters needs. The least today is 3.1, on Love notes. */
const READABLE = 3;
/** With nothing behind it by choice, on black and white squares. The white squares beyond the soft edge count too. */
const BARE_ON_SQUARES = 1.3;

/** The contrast that all but a fifth of what is right around the letters has at least, as far as an eighth of their height. `marked` is the same picture with the letters in green, which tells where they are. */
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
    /** Of the first line. So the distances below are the same part of the letters on every screen. */
    const rows = new Set(letters.map((at) => Math.floor(at / width))), top = Math.min(...rows);
    let bottom = top;
    while (rows.has(bottom)) bottom++;
    const apart = (part: number) => Math.max(1, Math.round((bottom - top) * part));
    /** Every pixel up to `reach` away from a letter. */
    const near = (reach: number) => new Set(letters.flatMap((at) => Array.from({ length: (reach * 2 + 1) ** 2 }, (_, i) => at + ((i % (reach * 2 + 1)) - reach) + (Math.floor(i / (reach * 2 + 1)) - reach) * width)));
    const own = light(letters.sort((one, other) => light(one) - light(other))[letters.length >> 1]!), edges = near(apart(0.04)); // Those are partly letters.
    const around = [...near(apart(0.12))].filter((at) => at >= 0 && at < width * height && !edges.has(at)).map((at) => (Math.max(light(at), own) + 0.05) / (Math.min(light(at), own) + 0.05));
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
  const preset = (name: string) => page.locator("#preset-strip").getByRole("radio", { name, exact: true });
  const contrastOn = async (name: string) => {
    if (!(await preset(name).isVisible())) await showGroupOf(page, name);
    await preset(name).evaluate((item: HTMLElement) => item.click());
    await expect(preset(name)).toBeChecked();
    await page.waitForTimeout(300);
    const shown = await picture();
    await text.getByRole("button", { name: "Our summer" }).click();
    await page.locator("#text-own-color").fill("#00ff00");
    const contrast = await contrastAround(blank, shown, await picture());
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    return contrast ?? 0;
  };
  return { preset, contrastOn };
}

const PARTS = 4;
for (let part = 0; part < PARTS; part++) test(`a title that nobody changed can be read on every preset, part ${part + 1} of ${PARTS}`, async ({ page }) => {
  test.setTimeout(300_000);
  const { contrastOn } = await withTitle(page), hardToRead: string[] = [];
  for (const { name } of presetsInOrder.filter((_, i) => i % PARTS === part)) {
    const contrast = await contrastOn(name);
    if (contrast < READABLE) hardToRead.push(`${name}: ${contrast.toFixed(1)}`);
  }
  expect(hardToRead).toEqual([]);
});

test("on black and white squares, a new title has a label, which goes with one Undo and is there after a reload", async ({ page }) => {
  test.setTimeout(120_000);
  const { preset, contrastOn } = await withTitle(page), squares = preset("Checkerboard");
  expect(await contrastOn("Checkerboard")).toBeGreaterThan(5);
  const behind = async (name: string) => {
    await page.locator("#collage").focus();
    await page.keyboard.press("Escape"); // Undo and Redo leave the title picked.
    await page.locator("#text-section").getByRole("button", { name: "Our summer" }).click();
    await expect(page.locator("#text-backing").getByRole("radio", { name, exact: true })).toBeChecked();
  };
  await behind("Box");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(squares).not.toBeChecked();
  await behind("Nothing");
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await behind("Box");
  await page.waitForTimeout(1_500);
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 });
  await page.reload();
  await page.locator("#text-section").evaluate((section: HTMLDetailsElement) => (section.open = true));
  await behind("Box");
});

test("a title with nothing behind it can be read on squares of black and white, and stays without anything behind it", async ({ page }) => {
  test.setTimeout(120_000);
  const { contrastOn } = await withTitle(page);
  const behind = (name: string) => page.locator("#text-backing").getByRole("radio", { name, exact: true });
  await behind("Shadow").click();
  await behind("Nothing").click();
  for (const [name, needed] of [["Checkerboard", BARE_ON_SQUARES], ["Love notes", READABLE]] as const) expect(await contrastOn(name), name).toBeGreaterThan(needed);
  await page.locator("#text-section").getByRole("button", { name: "Our summer" }).click();
  await expect(behind("Nothing")).toBeChecked();
});
