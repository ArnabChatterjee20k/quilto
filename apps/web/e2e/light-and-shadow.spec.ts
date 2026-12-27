import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { openFrames } from "./frames.ts";
import { generatePhotos } from "./generated-photos.ts";
import { edge } from "./picked-frame.ts";

const shadows = ["Palm leaf", "Branch", "Fern", "Monstera", "Tree canopy", "Window", "Blinds", "Curtain", "Plant on a sill"];

const more: Readonly<Record<string, readonly string[]>> = {
  Leaves: ["Olive branch", "Eucalyptus", "Bamboo", "Banana leaf", "Wildflowers", "Cherry blossom"],
  Windows: ["Arched window", "Round window", "Shutters", "Lace curtain", "Leaves at the window"],
  Light: ["Water", "Disco ball", "Through glass", "Rainbow prism", "Fairy lights", "Stage light"],
  Playful: ["Cat at the window", "Birds on a wire", "Garden fence"],
};

let pageErrors: Error[];
test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error));
  await page.goto("/");
});
test.afterEach(() => expect(pageErrors).toEqual([]));

test("every shadow lies on the collage, each as one step, with settings only while there is one", async ({ page }) => {
  test.setTimeout(500_000); // Nine kinds.
  await start(page, 6);
  await expect(summary(page)).toHaveText("None");
  await openSection(page);
  await expect(strength(page)).toBeHidden();
  const layer = page.locator("#light-and-shadow");
  await expect(layer).toBeHidden();
  const plain = await seen(page);
  for (const name of shadows) {
    await choose(page, name);
    await expect(strength(page)).toBeVisible();
    await expect(layer).toBeVisible();
    await expect.poll(async () => darker(plain, await seen(page)), name).toBeGreaterThan(0.05);
  }
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(summary(page)).toHaveText("Curtain");
  await choose(page, "None");
  await expect(strength(page)).toBeHidden();
  await expect(layer).toBeHidden();
  expect(await seen(page)).toEqual(plain);
});

for (const [group, names] of Object.entries(more)) test(`${group}: each new kind is seen on the screen, and in the saved picture as there`, async ({ page }) => {
  test.setTimeout(500_000);
  await start(page, 6);
  await openSection(page);
  const plain = await seen(page);
  for (const name of names) {
    await choose(page, name);
    await expect(page.locator("#light-and-shadow")).toBeVisible();
    await expect.poll(async () => Math.max(...(await seen(page)).map((value, i) => Math.abs(value - plain[i]!))), name).toBeGreaterThan(15);
  }
  await expect(page.locator("#light-and-shadow")).not.toHaveAttribute("data-coarse", { timeout: 40_000 });
  const onScreen = await seen(page), { greens: saved } = await save(page, "PNG");
  expect(onScreen.reduce((sum, value, i) => sum + Math.abs(value - saved[i]!), 0) / saved.length).toBeLessThan(3);
});

test("a time of day is one step, stays with another kind, and its colors come back in the next visit", async ({ page }) => {
  test.setTimeout(500_000);
  await start(page, 6);
  await openSection(page);
  const golden = page.getByRole("button", { name: "Golden hour" }), noon = page.getByRole("button", { name: "Noon" });
  await golden.click();
  await expect(summary(page)).toHaveText("Window", { timeout: 100_000 });
  await expect(golden).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#light-group").getByRole("radio", { name: "Windows" })).toBeChecked();
  await choose(page, "Water");
  await expect(golden).toHaveAttribute("aria-pressed", "true");
  await noon.click();
  await expect(golden).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(golden).toHaveAttribute("aria-pressed", "true");
  const colors = page.getByRole("radiogroup", { name: "Light", exact: true });
  await colors.getByRole("radio", { name: "Cool" }).check({ force: true });
  await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Color of the light");
  await page.locator("#shadow-color").getByLabel("Your own color").fill("#aa2244");
  await expect(page.locator("#shadow-color .own-color")).toHaveAttribute("data-chosen");
  await kept(page);
  await page.reload();
  await expect(summary(page)).toHaveText("Water", { timeout: 100_000 });
  await openSection(page);
  await expect(colors.getByRole("radio", { name: "Cool" })).toBeChecked();
  await expect(page.locator("#shadow-color").getByLabel("Your own color")).toHaveValue("#aa2244");
});

test("on a dark collage there is nothing to reset in the next visit either, and Reset brings back its own start", async ({ page }) => {
  test.setTimeout(500_000);
  await start(page, 4, 12);
  await page.locator("aside > details > summary", { hasText: "Background" }).click();
  await page.getByRole("option", { name: "Ink" }).click();
  await openSection(page);
  const picture = page.locator("#light-kind canvas").first();
  await expect.poll(() => picture.evaluate((canvas: HTMLCanvasElement) => canvas.getContext("2d")!.getImageData(canvas.width >> 1, canvas.height >> 1, 1, 1).data[3]), { timeout: 40_000 }).toBe(255); // Its look at the collage is over.
  await choose(page, "Window");
  const reset = page.locator("#light-reset"), dark = await valueOf(strength(page));
  expect(Number(dark)).toBeLessThan(35);
  await expect(reset).toBeHidden();
  await kept(page);
  await page.reload();
  await expect(summary(page)).toHaveText("Window", { timeout: 100_000 });
  await openSection(page);
  await page.waitForTimeout(3000); // It can come late.
  await expect(reset).toBeHidden();
  await strength(page).press("End");
  await reset.click();
  await expect.poll(() => valueOf(strength(page))).toBe(dark);
  await expect(reset).toBeHidden();
});

test("at noon, a kind that had colors before is plain too", async ({ page }) => {
  test.setTimeout(500_000);
  await start(page, 4);
  await openSection(page);
  await choose(page, "Blinds");
  await page.locator("#light-color").getByRole("radio", { name: "Pink" }).check({ force: true });
  await choose(page, "Window");
  const noon = page.getByRole("button", { name: "Noon" });
  await noon.click();
  await choose(page, "Blinds");
  await expect(noon).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#light-color").getByRole("radio", { name: "As it is" })).toBeChecked();
});

for (const way of ["a second press", "Reset"]) test(`${way} takes the time of day from all kinds, as one step`, async ({ page }) => {
  test.setTimeout(500_000);
  await start(page, 4);
  await openSection(page);
  const golden = page.getByRole("button", { name: "Golden hour" });
  await golden.click();
  await expect(summary(page)).toHaveText("Window", { timeout: 100_000 });
  for (const name of ["Palm leaf", "Garden fence"]) await choose(page, name);
  await expect(golden).toHaveAttribute("aria-pressed", "true");
  if (way === "Reset") await page.locator("#light-reset").click();
  else await golden.click();
  await expect(golden).toHaveAttribute("aria-pressed", "false");
  for (const name of ["Palm leaf", "Window", "Garden fence"]) {
    await choose(page, name);
    await expect(golden).toHaveAttribute("aria-pressed", "false");
    await expect(page.locator("#light-color").getByRole("radio", { name: "As it is" })).toBeChecked();
    await expect(page.locator("#light-reset")).toBeHidden();
  }
  for (let i = 0; i < 4; i++) await page.getByRole("button", { name: "Undo" }).click();
  await expect(golden).toHaveAttribute("aria-pressed", "true");
  await expect(summary(page)).toHaveText("Garden fence");
});

test("what stands can't be lit from below", async ({ page }) => {
  test.setTimeout(500_000);
  await start(page, 4);
  await openSection(page);
  await choose(page, "Cat at the window");
  const from = page.locator("#light-from");
  await expect(from.getByRole("radio", { name: "Bottom left" })).toBeHidden();
  await choose(page, "Water");
  await expect(from.getByRole("radio", { name: "Bottom left" })).toBeVisible();
});

test("its settings are one step each, Reset brings back how it started, and it is there in the next visit", async ({ page }) => {
  test.setTimeout(500_000);
  await start(page, 6);
  await openSection(page);
  await choose(page, "Branch");
  const reset = page.locator("#light-reset"), from = page.locator("#light-from");
  await expect(reset).toBeHidden();
  await expect.poll(() => valueOf(strength(page))).toBe("35");
  for (const [name, before] of [["Strength of the shadow", "35"], ["Softness of the shadow", "40"], ["Size of the shadow", "100"], ["Turn the shadow", "0"]] as const) {
    const slider = page.getByRole("slider", { name, exact: true });
    await slider.press("ArrowRight");
    await expect.poll(() => valueOf(slider)).toBe(`${Number(before) + 1}`);
    await expect(page.locator("#undo")).toHaveAttribute("title", `Undo: ${name}`);
  }
  await from.getByRole("radio", { name: "Bottom left" }).click();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(from.getByRole("radio", { name: "Top right" })).toBeChecked();
  await page.getByRole("button", { name: "Redo" }).click();
  await kept(page);
  await page.reload();
  await expect(summary(page)).toHaveText("Branch", { timeout: 100_000 });
  await expect(page.locator("#light-and-shadow")).toBeVisible({ timeout: 100_000 });
  await openSection(page);
  await expect.poll(() => valueOf(strength(page))).toBe("36");
  await expect(from.getByRole("radio", { name: "Bottom left" })).toBeChecked();
  await reset.click();
  await expect(reset).toBeHidden();
  await expect(page.locator("#light-section > summary")).toBeFocused();
  await expect.poll(() => valueOf(strength(page))).toBe("35");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => valueOf(strength(page))).toBe("36");
});

test("over a surface the light starts on the side the surface is lit from, unless another side was chosen", async ({ page }) => {
   // Without a graphics card, a surface takes seconds.
  await start(page, 2);
  await page.locator("aside > details > summary", { hasText: "Background" }).click();
  await page.getByRole("radio", { name: "Surface", exact: true }).click();
  await page.locator("#background-choices").getByRole("radio", { name: "Light oak", exact: true }).check();
  await openSection(page);
  await choose(page, "Window");
  const from = page.locator("#light-from");
  await expect(from.getByRole("radio", { name: "Top left" })).toBeChecked();
  await expect(page.locator("#light-reset")).toBeHidden();
  await from.getByRole("radio", { name: "Top right" }).click();
  await choose(page, "Fern");
  await expect(from.getByRole("radio", { name: "Top right" })).toBeChecked();
});

test("presets and Shuffle leave it alone", async ({ page }) => {
  test.setTimeout(500_000);
  await start(page, 6);
  await openSection(page);
  await choose(page, "Fern");
  for (const i of [3, 5]) {
    await page.locator("#preset-strip").getByRole("radio").nth(i).click();
    await expect(summary(page)).toHaveText("Fern");
  }
  await page.getByRole("button", { name: "Shuffle" }).click();
  await expect(summary(page)).toHaveText("Fern");
  await expect(page.locator("#light-and-shadow")).toBeVisible();
});

test("the saved picture has the same shadow as the screen, also over a frame", async ({ page }) => {
  test.setTimeout(500_000);
  await start(page, 6);
  await openFrames(page, "Whole collage");
  await page.locator("#collage-frame-kind").getByRole("radio", { name: "White border", exact: true }).click();
  await openSection(page);
  await choose(page, "Monstera");
  await strength(page).press("End");
  await expect(page.locator("#light-summary")).toHaveText("Monstera");
  await expect(page.locator("#light-and-shadow")).not.toHaveAttribute("data-coarse", { timeout: 40_000 });
  const onScreen = await seen(page);
  const { greens: saved } = await save(page, "PNG");
  const differences = onScreen.map((value, i) => Math.abs(value - saved[i]!));
  expect(Math.max(...onScreen) - Math.min(...onScreen)).toBeGreaterThan(100);
  expect(differences.reduce((sum, one) => sum + one, 0) / differences.length).toBeLessThan(3);
  expect(differences.filter((one) => one > 20).length).toBeLessThan(differences.length * 0.01);
});

test("while the view moves it has fewer pixels and looks the same, and it is sharp again at rest", async ({ page }) => {
  test.setTimeout(500_000);
  await start(page, 6);
  await openSection(page);
  await choose(page, "Blinds");
  await strength(page).press("End");
  const layer = page.locator("#light-and-shadow");
  await expect(layer).not.toHaveAttribute("data-coarse", { timeout: 40_000 });
  const pixelsAcross = () => page.evaluate(() => ["#light-and-shadow", "#collage"].map((canvas) => document.querySelector<HTMLCanvasElement>(canvas)!.width));
  const move = () => page.locator("#collage").evaluate(async (canvas) => {
    for (let i = 0; i < 8; i++) {
      canvas.dispatchEvent(new WheelEvent("wheel", { deltaX: i % 2 ? 3 : -4, deltaY: i % 2 ? 2 : -3, bubbles: true, cancelable: true }));
      await new Promise(requestAnimationFrame);
    }
    await new Promise(requestAnimationFrame);
  });
  await page.evaluate(() => {
    const { setTimeout } = window;
    const atRest: TimerHandler[] = [];
    window.setTimeout = ((act: TimerHandler, ms?: number, ...values: unknown[]) => (ms === 250 ? atRest.push(act) * 0 : setTimeout(act, ms, ...values))) as typeof window.setTimeout;
    addEventListener("rest", () => (atRest.at(-1) as () => void)());
  });
  await move();
  const [across, whole] = await pixelsAcross();
  expect(across).toBe(Math.ceil(whole! / 2));
  const moving = await seen(page);
  await page.evaluate(() => dispatchEvent(new Event("rest")));
  await expect(layer).not.toHaveAttribute("data-coarse");
  expect(await pixelsAcross()).toEqual([whole, whole]);
  const resting = await seen(page);
  const differences = resting.map((value, i) => Math.abs(value - moving[i]!));
  expect(Math.max(...resting) - Math.min(...resting)).toBeGreaterThan(100);
  expect(differences.reduce((sum, one) => sum + one, 0) / differences.length).toBeLessThan(2);
});

test("on a clear background it lies only on the photos", async ({ page }) => {
  test.setTimeout(500_000);
  await start(page, 6);
  await page.locator("aside > details > summary", { hasText: "Background" }).click();
  await page.locator("aside > details[open]").getByRole("radio", { name: "None", exact: true }).click();
  const plain = await seen(page);
  await openSection(page);
  await choose(page, "Blinds");
  await strength(page).press("End");
  await expect.poll(async () => darker(plain, await seen(page))).toBeGreaterThan(0.05);
  const shaded = await seen(page);
  const clear = (await save(page, "PNG")).alphas.flatMap((alpha, i) => (alpha === 0 ? [i] : []));
  expect(clear.length).toBeGreaterThan(50);
  for (const i of clear) expect(Math.abs(shaded[i]! - plain[i]!)).toBeLessThan(2);
});

test("without its drawing it says so and changes nothing, and it can be chosen again", async ({ page, context }) => {
  await start(page, 4);
  await context.route(/shade-worker/, (route) => route.abort());
  await openSection(page);
  await page.locator("#light-kind").getByRole("radio", { name: "Palm leaf", exact: true }).click();
  await expect(page.locator("#light-problem")).toBeVisible({ timeout: 100_000 });
  await expect(summary(page)).toHaveText("None");
  await expect(page.locator("#light-kind").getByRole("radio", { name: "None", exact: true })).toBeChecked();
  await context.unroute(/shade-worker/);
  await choose(page, "Palm leaf");
  await expect(page.locator("#light-problem")).toBeHidden();
});

const summary = (page: Page) => page.locator("#light-summary");
const strength = (page: Page) => page.getByRole("slider", { name: "Strength of the shadow", exact: true });
const openSection = (page: Page) => page.locator("#light-section > summary").click();
const valueOf = async (slider: Locator) => (await slider.getAttribute("aria-valuenow")) ?? (await slider.inputValue());

async function choose(page: Page, name: string): Promise<void> {
  await openGroupOf(page, name);
  await page.locator("#light-kind").getByRole("radio", { name, exact: true }).click();
  await expect(summary(page)).toHaveText(name, { timeout: 100_000 });
}

/** The four groups share one grid, of which only the open one shows. */
async function openGroupOf(page: Page, name: string): Promise<void> {
  const group = Object.entries(more).find(([, names]) => names.includes(name))?.[0] ?? (["Window", "Blinds", "Curtain", "Plant on a sill"].includes(name) ? "Windows" : name === "None" ? undefined : "Leaves");
  if (group) await page.locator("#light-group").getByRole("radio", { name: group, exact: true }).click();
}

async function start(page: Page, count: number, lightness = 70): Promise<void> {
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, Array.from({ length: count }, (_, i) => ({ name: `${i}.jpg`, width: i % 3 ? 1200 : 800, height: i % 3 ? 800 : 1200, color: `hsl(${i * 40} 50% ${lightness}%)` }))));
  await expect(page.locator("#status")).toContainText("Added", { timeout: 100_000 });
  await expect(page.locator("#preset-strip")).toHaveAttribute("aria-busy", "false", { timeout: 60_000 }); // The page can stand still until all previews are drawn (#409).
}

async function kept(page: Page): Promise<void> {
  await page.waitForTimeout(600); // A change is written half a second later.
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 100_000 });
}

/** The green of 60 by 40 places all over the collage, as somebody sees it. */
async function seen(page: Page): Promise<number[]> {
  const picture = await page.screenshot({ clip: await edge(page) });
  return (await small(page, picture.toString("base64"))).greens;
}

async function save(page: Page, format: string) {
  await page.getByRole("button", { name: "Export" }).click();
  await page.getByRole("radio", { name: format }).click();
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 60_000 }), page.locator("#save-picture").click()]);
  return small(page, (await readFile(await download.path())).toString("base64"));
}

const small = (page: Page, picture: string) => page.evaluate(async (picture) => {
  const image = await createImageBitmap(new Blob([Uint8Array.from(atob(picture), (letter) => letter.charCodeAt(0))]));
  const [width, height] = [60, 40], count = image.width * image.height;
  const context = new OffscreenCanvas(image.width, image.height).getContext("2d")!;
  context.drawImage(image, 0, 0);
  const { data } = context.getImageData(0, 0, image.width, image.height);
  const [greens, alphas, parts] = Array.from({ length: 3 }, () => new Array<number>(width * height).fill(0)) as [number[], number[], number[]];
  for (let i = 0; i < count; i++) {
    const place = Math.floor((Math.floor(i / image.width) * height) / image.height) * width + Math.floor(((i % image.width) * width) / image.width);
    greens[place]! += data[i * 4 + 1]!;
    alphas[place]! += data[i * 4 + 3]!;
    parts[place]!++;
  }
  return { greens: greens.map((sum, i) => sum / parts[i]!), alphas: alphas.map((sum, i) => sum / parts[i]!) };
}, picture);

/** The part of the places that is clearly darker. */
const darker = (before: readonly number[], after: readonly number[]) => after.filter((value, i) => value < before[i]! - 15).length / after.length;
