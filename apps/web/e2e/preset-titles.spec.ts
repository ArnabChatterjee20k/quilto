import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { generatePhotos, taken } from "./generated-photos.ts";
import { openAllFonts } from "./fonts.ts";
import { showGroupOf } from "./preset-group.ts";

const offer = (page: Page) => page.locator("#offered-title");
const preset = (page: Page, name: string) => page.locator("#preset-strip").getByRole("radio", { name, exact: true });
const collage = async (page: Page) => (await page.locator("#stage").boundingBox())!;

async function addPhotos(page: Page, years: readonly (number | undefined)[]): Promise<void> {
  const photos = await generatePhotos(page, years.map((_, i) => ({ name: `photo-${i}.jpg`, width: i % 2 ? 800 : 600, height: 600, color: ["#c55", "#5a5", "#55c", "#cc5"][i % 4]! })));
  await page.locator("#choose-photos").setInputFiles(photos.map((photo, i) => (years[i] ? taken(photo, `${years[i]}:06:05 12:00:00`) : photo)));
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 });
}

/** As quick as a hand, also when the page is slow to answer the first click. */
async function clickTwice(page: Page, x: number, y: number): Promise<void> {
  const session = await page.context().newCDPSession(page);
  await page.mouse.move(x, y);
  const sent: Promise<unknown>[] = [];
  for (const clickCount of [1, 2]) {
    for (const type of ["mousePressed", "mouseReleased"] as const) sent.push(session.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount }));
    await page.waitForTimeout(180);
  }
  await Promise.all(sent);
}

/** The words of the texts in the collage. */
const texts = (page: Page) => page.locator("#text-section > summary");

test.beforeEach(async ({ page }) => {
  await page.goto("/");
});

test("a preset for an occasion offers a title, which comes with one tap and goes with one undo step", async ({ page }) => {
  await addPhotos(page, [2024, 2026, 2024, 2024]);
  await expect(offer(page)).toBeHidden();
  const before = await collage(page);

  // Trying presets adds nothing by itself.
  for (const [name, words] of [["Birthday", "Happy birthday"], ["Travel", "Travel"], ["Diwali", "Happy Diwali"], ["Year in review", "2024"]] as const) {
    await preset(page, name).click();
    await expect(offer(page)).toHaveAccessibleName(`Add title: ${words}`);
    await expect(preset(page, name)).toBeInViewport({ ratio: 0.9 });
    expect(await collage(page)).toEqual(before);
    await expect(texts(page)).toContainText("None");
  }
  await preset(page, "Gallery").click();
  await expect(offer(page)).toBeHidden();

  await preset(page, "Year in review").click();
  await offer(page).click();
  await expect(offer(page)).toBeHidden();
  await expect(texts(page)).toContainText("2024");
  await expect(preset(page, "Year in review")).toBeChecked();
  await page.keyboard.press("Control+z");
  await expect(texts(page)).toContainText("None");
  await expect(preset(page, "Year in review")).toBeChecked();
  await expect(offer(page)).toBeVisible();

  // The offered title only changes with another tap, which is one undo step, too.
  await offer(page).click();
  await preset(page, "Love").click();
  await expect(offer(page)).toHaveAccessibleName("Change title to “With love”");
  await expect(texts(page)).toContainText("2024");
  await offer(page).click();
  await expect(texts(page)).toContainText("With love");
  await expect(offer(page)).toBeHidden();
  await expect(page.locator("#text-font").getByRole("radio", { name: "Caveat", includeHidden: true })).toBeChecked();
  await page.keyboard.press("Control+z");
  await expect(texts(page)).toContainText("2024");
  await expect(preset(page, "Love")).toBeChecked();
  await expect(offer(page)).toBeVisible();

  // The person's own words stay, and nothing is offered instead of them.
  await offer(page).click();
  await page.keyboard.type("Mia & Ben");
  await expect(texts(page)).toHaveText(/^\s*Text\s*Mia & Ben\s*$/);
  await preset(page, "Birthday").click();
  await expect(offer(page)).toBeHidden();
  await expect(texts(page)).toContainText("Mia & Ben");
});

test("right after a title is added, typing replaces its words", async ({ page }) => {
  await addPhotos(page, [2024, 2024]);
  await preset(page, "Birthday").click();
  await offer(page).click();
  await page.keyboard.type("Zoe");
  await expect(texts(page)).toHaveText(/^\s*Text\s*Zoe\s*$/);
});

test("another offered title keeps a font that was chosen by hand", async ({ page }) => {
  await addPhotos(page, [2024, 2024]);
  await preset(page, "Birthday").click();
  await offer(page).click();
  await page.locator("#text-section").evaluate((section: HTMLDetailsElement) => (section.open = true));
  const font = (name: string) => page.locator("#text-font").getByRole("radio", { name, includeHidden: true });
  await openAllFonts(page);
  await font("Oswald").click();
  await expect(font("Oswald")).toBeChecked();
  await preset(page, "Love").click();
  await offer(page).click();
  await expect(texts(page)).toContainText("With love");
  await expect(font("Oswald")).toBeChecked();
});

test("a double click chooses or adds one thing, and not what comes under the pointer", async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  await addPhotos(page, [2024, 2024]);
  for (const name of ["Birthday", "Travel", "Baby"]) {
    await preset(page, name).click();
    await expect(offer(page)).toBeEnabled();
    const { x, y, width, height } = (await offer(page).boundingBox())!;
    await page.waitForTimeout(600);
    await clickTwice(page, x + width / 2, y + height / 2);
    await expect(offer(page)).toBeHidden();
    await page.waitForTimeout(300);
    await expect(preset(page, name)).toBeChecked();
    await page.keyboard.press("Control+z");
    await expect(texts(page)).toContainText("None");
  }
  // The other way round, the button comes under the pointer.
  await preset(page, "Gallery").click();
  await expect(offer(page)).toBeHidden();
  await preset(page, "Love").scrollIntoViewIfNeeded();
  const strip = (await page.locator("#presets").boundingBox())!;
  await page.locator("#preset-strip").evaluate((strip) => {
    const [love, all] = [[...strip.children].find(({ textContent }) => textContent!.trim() === "Love")!.getBoundingClientRect(), strip.getBoundingClientRect()];
    strip.scrollLeft += love.right - all.right + 4;
  });
  const love = (await preset(page, "Love").boundingBox())!;
  expect(love.x + love.width).toBeGreaterThan(strip.x + strip.width - 40);
  await clickTwice(page, love.x + love.width - 30, love.y + love.height / 2);
  await expect(offer(page)).toBeVisible();
  await expect(texts(page)).toContainText("None");
});

test("a double click on a preset at the end of the row chooses only that one, and the row stays where it is", async ({ page }) => {
  await page.setViewportSize({ width: 1410, height: 900 });
  await addPhotos(page, [2024, 2024]);
  /** The last one with its middle in sight, whichever presets there are. */
  const last = (await page.locator("#preset-strip").evaluate((strip) => [...strip.querySelectorAll("ui-segmented-control-item:not([hidden])")].findLast((item) => {
    const { left, right } = item.getBoundingClientRect();
    return (left + right) / 2 < strip.getBoundingClientRect().right - 8;
  })!.textContent!.trim()));
  const place = () => preset(page, last).evaluate((item) => item.getBoundingClientRect().left);
  const before = await place();
  const { x, y, width, height } = (await preset(page, last).boundingBox())!;
  await clickTwice(page, x + width / 2, y + height / 2);
  await page.waitForTimeout(300);
  await expect(preset(page, last)).toBeChecked();
  expect(await place()).toBe(before);
});

test("beside a number of photos, only the button for the number is there", async ({ page }) => {
  await addPhotos(page, [2024, 2024]);
  const change = page.locator("#change-letters");
  await preset(page, "Big number").click();
  await expect(change).toBeVisible();
  await expect(offer(page)).toBeHidden();
  await page.getByRole("checkbox", { name: "Keep layout" }).click();
  await preset(page, "Birthday").click();
  await expect(preset(page, "Birthday")).toBeChecked();
  await expect(change).toBeVisible();
  await expect(offer(page)).toBeHidden();
  await page.getByRole("checkbox", { name: "Keep layout" }).click();
  await preset(page, "Love").click();
  await expect(change).toBeHidden();
  await expect(offer(page)).toBeVisible();
});

test("Undo with the button in focus goes on to the collage when the button goes", async ({ page }) => {
  await addPhotos(page, [2024, 2024]);
  await preset(page, "Birthday").click();
  await page.waitForTimeout(600);
  await offer(page).focus();
  await page.keyboard.press("Control+z");
  await expect(offer(page)).toBeHidden();
  await expect(page.locator("#collage")).toBeFocused();
});

test("an offered title looks readable on every preset, until its color is chosen by hand", async ({ page }) => {
  await addPhotos(page, [2024, 2024]);
  await preset(page, "Birthday").click();
  await offer(page).click();
  const text = page.locator("#text-section");
  await text.evaluate((section: HTMLDetailsElement) => (section.open = true));
  const [white, ink, shadow, nothing] = [["", "White"], ["", "Ink"], ["#text-backing ", "Shadow"], ["#text-backing ", "Nothing"]].map(([part, name]) => page.locator(`#text-section ${part}`.trim()).getByRole("radio", { name: name!, exact: true })) as [Locator, Locator, Locator, Locator];
  const pickTitle = () => text.getByRole("button", { name: "Happy birthday" }).click();
  /** Choosing a preset puts the title down. */
  const choosePreset = async (name: string) => {
    await showGroupOf(page, name);
    await preset(page, name).click();
    if (await text.getByRole("button", { name: "Happy birthday" }).isVisible()) await pickTitle();
  };
  for (const [name, color, behind] of [["Wedding", ink, nothing], ["Holidays", white, shadow], ["Picnic", ink, nothing], ["Birthday", white, shadow]] as const) {
    await choosePreset(name);
    await expect(color, name).toBeChecked();
    await expect(behind, name).toBeChecked();
  }

  // What is behind it, chosen by hand, stays. Its color does, too, except where nobody could read it.
  await nothing.click();
  for (const [name, color] of [["Wedding", ink], ["Birthday", white]] as const) {
    await choosePreset(name);
    await expect(nothing, name).toBeChecked();
    await expect(color, name).toBeChecked();
  }

  const red = text.getByRole("radio", { name: "Red", exact: true });
  await red.click();
  await choosePreset("Holidays");
  await expect(red).toBeChecked();
  await expect(nothing).toBeChecked();
});

test("White that is tapped for an offered title stays, also where it is hard to read", async ({ page }) => {
  await addPhotos(page, [2024, 2024]);
  await preset(page, "Birthday").click();
  await offer(page).click();
  const text = page.locator("#text-section");
  await text.evaluate((section: HTMLDetailsElement) => (section.open = true));
  const color = (name: string) => text.getByRole("radio", { name, exact: true });
  const pickTitle = async () => {
    const title = text.getByRole("button", { name: "Happy birthday" });
    if (await title.isVisible()) await title.click();
  };
  await preset(page, "Wedding").click();
  await pickTitle();
  await expect(color("Ink")).toBeChecked();
  await color("White").click();
  await expect(color("White")).toBeChecked();
  await showGroupOf(page, "Picnic");
  await preset(page, "Picnic").click();
  await pickTitle();
  await expect(color("White")).toBeChecked();
});

test("another offered title keeps the look that was chosen, also when its font is the one that was offered", async ({ page }) => {
  await addPhotos(page, [2024, 2024]);
  await preset(page, "Birthday").click();
  await offer(page).click();
  await page.locator("#text-section").evaluate((section: HTMLDetailsElement) => (section.open = true));
  const sticker = page.locator("#text-looks").getByRole("radio", { name: "Sticker" });
  await sticker.click();
  await expect(sticker).toBeChecked();
  await preset(page, "Wedding").click();
  await expect(offer(page)).toHaveAccessibleName("Change title to “Our wedding”");
  await offer(page).click();
  await expect(texts(page)).toContainText("Our wedding");
  await expect(sticker).toBeChecked();
  await expect(page.locator("#text-font + .more-fonts")).toHaveText("More fonts Pacifico");
});

test("a year is only offered when photos say when they were taken", async ({ page }) => {
  await addPhotos(page, [undefined, undefined]);
  await preset(page, "Year in review").click();
  await page.waitForTimeout(1500); // Reading the dates takes a moment.
  await expect(offer(page)).toBeHidden();
  await preset(page, "Travel").click();
  await expect(offer(page)).toHaveAccessibleName("Add title: Travel");
});

test("in Freeform, the title is a text at the top of the photos, and the same button is gone then", async ({ page }) => {
  await addPhotos(page, [2026, 2026, 2026, 2026]);
  await page.getByRole("radio", { name: "Freeform", exact: true }).click();
  await page.getByRole("checkbox", { name: "Keep layout" }).click(); // A preset would leave Freeform otherwise.
  await preset(page, "Birthday").click();
  await offer(page).click();
  await expect(texts(page)).toContainText("Happy birthday");
  await expect(offer(page)).toBeHidden();
  await page.keyboard.press("Control+z");
  await expect(texts(page)).toContainText("None");
});

for (const [width, height] of [[320, 568], [390, 844], [480, 320], [667, 375], [844, 390], [1280, 800]] as const)
  test(`at ${width}x${height}, the button has room beside the presets, and moves nothing`, async ({ page }) => {
    await addPhotos(page, [2026, 2026, 2026, 2026]);
    await page.setViewportSize({ width, height });
    await page.locator("#preset-strip").getByRole("radio", { name: "Birthday" }).scrollIntoViewIfNeeded();
    const before = await collage(page);
    await preset(page, "Birthday").click();
    await expect(offer(page)).toBeInViewport({ ratio: 1 });
    expect(await collage(page)).toEqual(before);
    expect(await offer(page).evaluate((element) => element.scrollWidth <= element.clientWidth && element.scrollHeight <= element.clientHeight)).toBe(true);
    const [button, chosen, line] = await Promise.all([offer(page).boundingBox(), preset(page, "Birthday").boundingBox(), page.locator("#presets").boundingBox()]);
    expect(chosen!.x + chosen!.width).toBeLessThanOrEqual(button!.x - (height > 520 ? 19 : -1)); // Also not faded.
    expect(button!.x + button!.width).toBeLessThanOrEqual(line!.x + line!.width);
    // At least two presets are in sight before it.
    const left = height > 520 ? line!.x : await page.locator("#preset-group").evaluate((list) => list.getBoundingClientRect().right);
    const inSight = await page.locator("#preset-strip ui-segmented-control-item:not([hidden])").evaluateAll((items, [from, to]) => items.filter((item) => item.getBoundingClientRect().left >= from! - 1 && item.getBoundingClientRect().right <= to! + 1).length, [left, button!.x]);
    expect(inSight).toBeGreaterThanOrEqual(2);
    // The presets stay where they are when it goes.
    await page.mouse.click(button!.x + button!.width / 2, button!.y + button!.height / 2);
    await expect(offer(page)).toBeHidden();
    expect((await preset(page, "Birthday").boundingBox())!.x).toBeCloseTo(chosen!.x, 0);

    // It has room for its longest words as well.
    await preset(page, "Holidays").click();
    await expect(offer(page)).toHaveAccessibleName("Change title to “Happy holidays”");
    await expect(offer(page)).toBeInViewport({ ratio: 1 });
    expect(await offer(page).evaluate((element) => element.scrollWidth <= element.clientWidth && element.scrollHeight <= element.clientHeight)).toBe(true);
    expect((await collage(page)).height).toEqual(before.height);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/change-${width}.png` });
  });

test.describe("on a phone, the text after an offered title", () => {
  test.use({ viewport: { width: 390, height: 844 } });
  const place = (page: Page, name: string) => page.locator("#title-place").getByRole("radio", { name, exact: true });

  test("stands beside the photos, as after any other title", async ({ page }) => {
    test.slow();
    await addPhotos(page, [2026, 2026, 2026, 2026]);
    const undo = page.locator("#undo");
    const addNext = async () => {
      await page.locator("[data-text=done]").click();
      await page.locator("#panel-choice").getByText("Text", { exact: true }).click();
      await page.locator("#add-text").click();
      await page.keyboard.type("With love, Mia");
    };
    // The margin of Wedding is so wide that both texts share one edge.
    for (const [name, at] of [["Birthday", "Bottom"], ["Wedding", "Top"]] as const) for (const isChanged of [false, true]) {
      await page.locator("#panel-choice").getByText("Presets", { exact: true }).click();
      await preset(page, name).click();
      await offer(page).click();
      if (isChanged) {
        await page.locator("#panel-choice").getByText("Text", { exact: true }).click();
        await page.locator("#text-words").fill("Mia is 60");
      }
      await addNext();
      await expect(place(page, at), `${name} ${isChanged}`).toBeChecked();
      await place(page, "Bottom").click();
      await expect(place(page, "Bottom")).toBeChecked();
      while (!(await undo.getAttribute("title"))!.endsWith(": Preset")) await undo.click();
    }
    // Also when something else was changed meanwhile.
    await page.locator("#panel-choice").getByText("Presets", { exact: true }).click();
    await preset(page, "Birthday").click();
    await offer(page).click();
    await page.locator("[data-text=done]").click();
    await page.locator("#panel-choice").getByText("Presets", { exact: true }).click();
    await page.locator("#shuffle").click();
    await preset(page, "Love").click();
    await page.locator("#panel-choice").getByText("Text", { exact: true }).click();
    await page.locator("#add-text").click();
    await page.keyboard.type("With love, Mia");
    await expect(place(page, "Bottom")).toBeChecked();
  });
});
