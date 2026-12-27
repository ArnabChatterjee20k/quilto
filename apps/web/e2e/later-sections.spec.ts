import { expect, test } from "@playwright/test";
import type { Page, Route } from "@playwright/test";
import { openRow } from "./export-rows.ts";
import { generatePhotos } from "./generated-photos.ts";
import { kept } from "./kept.ts";
import { showGroupOf } from "./preset-group.ts";
import { spread, start } from "./spread-pages.ts";

/** Export and All photos, which come right after the start. */
const LATER = /\/assets\/sections-[^/]*\.js/;
/** What places photos on a surface. */
const LYING = /\/assets\/lying-(?!code-)[^/]*\.js/;
const message = (page: Page) => page.locator("#part-missing");
const canOpen = (page: Page) => Promise.all(["#export", "#show-all-photos"].map((button) => expect(page.locator(button)).toBeEnabled({ timeout: 20_000 })));

async function addPhotos(page: Page): Promise<void> {
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, ["#c04030", "#3060c0"].map((color, i) => ({ name: `${i}.jpg`, width: 300, height: 200, color }))));
  await expect(page.locator("#photo-count")).toHaveText("2 photos");
}

/** The first `count` requests get `answer`, the others the file. */
async function fail(page: Page, count: number, answer: (route: Route) => unknown): Promise<string[]> {
  const asked: string[] = [];
  await page.context().route(LATER, (route) => {
    asked.push(route.request().url());
    return asked.length > count ? route.continue() : answer(route);
  });
  return asked;
}
const isGone = (route: Route) => route.fulfill({ status: 404, body: "" });

test("while Export and All photos are on their way, everything else works and goes on when they come", async ({ page }) => {
  let bring = () => {};
  const mayCome = new Promise<void>((resolve) => (bring = resolve));
  await page.context().route(LATER, async (route) => {
    await mayCome;
    await route.continue();
  });
  await page.goto("/");
  await addPhotos(page);
  await expect(page.locator("#export")).toBeDisabled();
  await expect(page.locator("#show-all-photos")).toBeDisabled();
  await page.locator("#text-section > summary").click();
  await page.locator("#add-text").click();
  await page.locator("#text-words").pressSequentially("Hel");
  bring();
  await canOpen(page);
  await page.locator("#text-words").pressSequentially("lo"); // The field still has the focus.
  await expect(page.locator("#text-summary")).toHaveText("Hello");
  await expect(message(page)).toBeHidden();
  await page.locator("#show-all-photos").click();
  await expect(page.locator("#photo-list")).toBeVisible();
  await page.locator("#all-photos-done").click();
  await page.locator("#export").click();
  await expect(page.locator("#save-picture")).toBeVisible();
});

test("on a phone, Export has the last choices and its rows in the moment when it can be pressed", async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 390, height: 664 });
  await page.goto("/");
  await addPhotos(page);
  await page.locator("#export").click();
  await openRow(page, "export-file");
  await page.locator("#export-scale").getByRole("radio", { name: "Full quality" }).click();
  await page.locator("#export-format").getByRole("radio", { name: "JPEG" }).click();
  await page.keyboard.press("Escape");
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 });

  const openAtOnce = async () => {
    let bring = () => {};
    const mayCome = new Promise<void>((resolve) => (bring = resolve));
    await page.context().route(LATER, async (route) => {
      await mayCome;
      await route.continue();
    });
    await page.reload();
    await expect(page.locator("#photo-count")).toHaveText("2 photos", { timeout: 20_000 });
    await expect(page.locator("#export")).toBeDisabled();
    // Pressed by the page itself, in the same moment.
    await page.evaluate(() => {
      const button = document.querySelector<HTMLButtonElement>("#export")!;
      new MutationObserver((_, observer) => {
        if (button.disabled) return;
        observer.disconnect();
        button.click();
      }).observe(button, { attributes: true });
    });
    bring();
    await expect(page.locator("#save-picture")).toBeInViewport({ ratio: 1, timeout: 20_000 });
    await expect(page.locator("#export-file > summary")).toContainText("JPEG, full quality");
    await page.context().unroute(LATER);
  };
  await openAtOnce();
  for (const inside of ["#export-format", "#save-collage-file"]) await expect(page.locator(inside)).toBeHidden();
  await page.keyboard.press("Escape");

  await page.locator("#panel-choice [value=settings]").click();
  await page.locator("aside > details > summary", { hasText: /^\s*Background/ }).click();
  await page.locator("#background-tab").getByRole("radio", { name: "None" }).click();
  await expect(page.locator("#background-summary")).toHaveText("Transparent");
  await page.waitForTimeout(600); // A change is written half a second later.
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 });
  await openAtOnce();
  await expect(page.getByText("A JPEG can’t be see-through, so the background turns white.")).toBeInViewport({ ratio: 1 });
  await expect(page.locator("#save-collage-file")).toBeHidden();
});

test("a photo that is being dragged stays under the pointer when they come", async ({ page }) => {
  let bring = () => {};
  const mayCome = new Promise<void>((resolve) => (bring = resolve));
  await page.context().route(LATER, async (route) => {
    await mayCome;
    await route.continue();
  });
  await page.goto("/");
  await addPhotos(page);
  const { x, y, width, height } = (await page.locator("#collage").boundingBox())!;
  const undo = page.locator("#undo");
  const before = await undo.getAttribute("title");
  await page.mouse.move(x + width * 0.35, y + height * 0.45);
  await page.mouse.down();
  await page.mouse.move(x + width * 0.5, y + height * 0.45, { steps: 4 });
  bring();
  await canOpen(page);
  await page.mouse.move(x + width * 0.65, y + height * 0.45, { steps: 4 });
  await page.mouse.up();
  await expect(undo).not.toHaveAttribute("title", before!);
});

test("without an answer the page says so, and asks once more beside the first request", async ({ page }) => {
  test.slow();
  const asked = await fail(page, 1, () => {});
  await page.goto("/");
  await addPhotos(page);
  await expect(message(page)).toHaveText(/Export and All photos are still loading\.\s*Try again/, { timeout: 15_000 });
  expect(asked).toHaveLength(1);
  await message(page).getByRole("button", { name: /^(Try|Load) again$/ }).click();
  await canOpen(page);
  await expect(message(page)).toBeHidden();
  expect(asked.length).toBeGreaterThan(1); // On a slow computer, it asks a third time by itself.
  await page.context().unrouteAll({ behavior: "ignoreErrors" }); // The first one is still open.
});

test("when they can’t be loaded, a line says so beside a collage, not on the start page, and Try again brings them", async ({ page }) => {
  test.slow();
  let isThere = false;
  await page.context().route(LATER, (route) => (isThere ? route.continue() : isGone(route)));
  await page.goto("/");
  await expect(page.locator("#part-missing span")).toHaveCount(1);
  await page.waitForTimeout(3000);
  await expect(message(page)).toBeHidden(); // Nobody there knows Export yet.
  await addPhotos(page);
  await expect(message(page)).toHaveText(/Export and All photos couldn’t be loaded\. Check your connection\.\s*Try again\s*Dismiss/, { timeout: 15_000 });
  await expect(message(page)).toBeVisible();
  isThere = true;
  await page.locator("#load-part").evaluate((button: HTMLButtonElement) => button.click()); // They may come by themselves just before.
  await expect(message(page)).toBeHidden();
  await canOpen(page);
});

test("the line can be dismissed, and doesn’t come back for the same reason", async ({ page }) => {
  test.slow();
  const asked = await fail(page, 1000, isGone);
  await page.goto("/");
  await addPhotos(page);
  await expect(message(page)).toBeVisible({ timeout: 15_000 });
  await message(page).getByRole("button", { name: "Dismiss" }).click();
  await expect(message(page)).toBeHidden();
  const before = asked.length;
  await expect.poll(() => asked.length, { timeout: 20_000 }).toBeGreaterThan(before + 1);
  await expect(message(page)).toBeHidden();
  await page.getByRole("button", { name: "Zoom in" }).click(); // It lay on that.
});

test("a collage that is opened without its stickers says that they come, and other pages have their picture", async ({ page }) => {
  test.slow();
  await start(page, [3, 3]);
  await canOpen(page);
  await spread(page, 2);
  await page.locator("#sticker-section > summary").click();
  await page.getByRole("button", { name: "Add heart", exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(page.locator("#sticker-summary")).toHaveText("Heart");
  await kept(page);
  let isThere = false;
  await page.context().route(/later-stickers/, (route) => (isThere ? route.continue() : route.abort()));
  await page.reload();
  const pictures = page.locator("#page-strip li img");
  await expect(message(page)).toContainText("Your stickers can’t be shown yet. They come once there is a connection.", { timeout: 30_000 });
  await expect(message(page)).toBeVisible();
  await expect(pictures.nth(1)).toBeVisible({ timeout: 30_000 });
  await expect(pictures.first()).toBeHidden();
  isThere = true;
  await expect(message(page)).toBeHidden({ timeout: 20_000 }); // They come by themselves.
  await expect(pictures.first()).toBeVisible({ timeout: 30_000 });
});

test("they come by themselves when the connection is back", async ({ page }) => {
  const asked = await fail(page, 2, (route) => route.abort());
  await page.goto("/");
  await addPhotos(page);
  await canOpen(page);
  await expect(message(page)).toBeHidden();
  expect(new Set(asked).size).toBe(3); // Each with an address of its own, or a browser that remembers a failure wouldn't ask.
});

test("on a page from before an update, loading it again stays on offer after the message is dismissed", async ({ page }) => {
  await page.context().route(LATER, isGone);
  await page.route("/", async (route) => {
    if (route.request().resourceType() === "document") return route.continue();
    const response = await route.fetch({ maxRetries: 3 });
    await route.fulfill({ response, body: (await response.text()).replace(/(<script type="module"[^>]* src="[^"]*index-)[\w-]+/, "$1NEWERONE") });
  });
  await page.goto("/");
  await addPhotos(page);
  await expect(page.locator("#new-version")).toBeVisible({ timeout: 15_000 });
  await expect(message(page)).toBeHidden(); // One at a time.
  await page.locator("#dismiss-new-version").click();
  await expect(message(page)).toHaveText(/Export and All photos are missing until the page is loaded again\.\s*Load again/);
  await expect(message(page)).toBeVisible();
  await page.context().unroute(LATER);
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 });
  const loaded = page.waitForEvent("load");
  await message(page).getByRole("button", { name: /^(Try|Load) again$/ }).click();
  await loaded;
  await expect(page.locator("#photo-count")).toHaveText("2 photos", { timeout: 20_000 });
  await canOpen(page);
});

/** Holds requests back until `bring`. */
async function holdLying(page: Page) {
  let bring = () => {};
  const mayCome = new Promise<void>((resolve) => (bring = resolve));
  let count = 0;
  await page.context().route(LYING, async (route) => {
    count++;
    await mayCome;
    await route.continue();
  });
  return { bring, asked: () => count };
}
const preset = (page: Page, name: string) => page.locator("#preset-strip").getByRole("radio", { name, exact: true });
const pictureOf = async (page: Page) => (await page.locator("#collage").screenshot()).toString("base64");
/** The collage on Journal page as it is before the page is loaded again. */
async function onJournalPage(page: Page): Promise<string> {
  await page.goto("/");
  await addPhotos(page);
  await showGroupOf(page, "Journal page");
  await preset(page, "Journal page").click();
  await expect(page.locator("#preset-name")).toHaveText("Journal page");
  await expect(page.locator("#sticker-summary")).not.toHaveText("None");
  await expect(page.locator("#preset-strip")).toHaveAttribute("aria-busy", "false", { timeout: 90_000 });
  await kept(page);
  await page.mouse.move(0, 0);
  return pictureOf(page);
}
/** Every state in which the collage can be seen, from the first moment of the page. */
const noteWhatIsSeen = (page: Page) => page.addInitScript(() => {
  const seen: string[] = [];
  Object.assign(window, { seen });
  const look = () => {
    const summary = document.querySelector("#sticker-summary")?.textContent, isOpen = document.body && !document.body.hasAttribute("data-empty");
    if (isOpen && seen.at(-1) !== summary) seen.push(`${summary}`);
    requestAnimationFrame(look);
  };
  look();
});

test("a kept collage on a surface waits for what places its photos, and is then where it was", async ({ page }) => {
  test.setTimeout(240_000); // Without a graphics card, a surface takes seconds.
  const before = await onJournalPage(page), things = await page.locator("#sticker-summary").textContent();
  const { bring, asked } = await holdLying(page);
  await noteWhatIsSeen(page);
  await page.reload();
  await expect(page.locator("#opening")).toBeVisible({ timeout: 20_000 });
  await expect.poll(asked).toBe(1);
  await page.waitForTimeout(1500);
  await expect(page.locator("#opening")).toBeVisible();
  await expect(page.locator("#collage")).toBeHidden();
  bring();
  await expect(page.locator("#photo-count")).toHaveText("2 photos", { timeout: 20_000 });
  await expect(page.locator("#opening")).toBeHidden();
  await expect(page.locator("#preset-strip")).toHaveAttribute("aria-busy", "false", { timeout: 90_000 });
  await expect.poll(() => pictureOf(page), { timeout: 30_000 }).toBe(before);
  expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).toEqual([things]);
  await expect(page.locator("#undo")).toBeDisabled(); // Nothing had to be put right.
});

test("a kept collage on a surface says when what places its photos doesn't come, and opens once it does", async ({ page }) => {
  test.setTimeout(240_000);
  const before = await onJournalPage(page);
  let isGoneNow = true;
  await page.context().route(LYING, (route) => (isGoneNow ? isGone(route) : route.continue()));
  await page.reload();
  await expect(message(page)).toContainText("Your collage is still on this device and opens as soon as the rest is there.", { timeout: 20_000 });
  await expect(page.locator("#opening")).toBeHidden();
  isGoneNow = false;
  await expect(page.locator("#photo-count")).toHaveText("2 photos", { timeout: 20_000 });
  await expect(message(page)).toBeHidden();
  await expect(page.locator("#preset-strip")).toHaveAttribute("aria-busy", "false", { timeout: 90_000 });
  await expect.poll(() => pictureOf(page), { timeout: 30_000 }).toBe(before);
});

test("a preset on a surface is there once it can be placed, says so when it can't, and gives way to another one", async ({ page }) => {
  test.setTimeout(240_000);
  let isGoneNow = true;
  await page.context().route(LYING, (route) => (isGoneNow ? isGone(route) : route.continue()));
  await page.goto("/");
  await addPhotos(page);
  await showGroupOf(page, "Journal page");
  const name = page.locator("#preset-name"), before = (await name.textContent())!;
  await preset(page, "Journal page").click();
  await expect(message(page)).toContainText("Presets on a surface couldn’t be loaded. Check your connection.");
  await expect(name).toHaveText(before);
  isGoneNow = false;
  await message(page).getByRole("button", { name: "Try again" }).click();
  await expect(name).toHaveText("Journal page");
  await expect(preset(page, "Journal page")).toBeChecked();
  await page.locator("#undo").click();
  await expect(name).toHaveText(before); // It was one step.

  await page.context().unroute(LYING);
  await kept(page);
  const { bring } = await holdLying(page);
  await page.reload();
  await expect(page.locator("#photo-count")).toHaveText("2 photos", { timeout: 20_000 });
  await showGroupOf(page, "Journal page");
  await preset(page, "Journal page").click();
  await showGroupOf(page, "Classic");
  await preset(page, "Classic").click();
  await expect(name).toHaveText("Classic");
  bring();
  await page.waitForTimeout(1000);
  await expect(name).toHaveText("Classic");
});
