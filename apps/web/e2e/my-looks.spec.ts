import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { startingChoices } from "../src/collage-choices.ts";
import { startingLight } from "../src/light-and-shadow.ts";
import { lookFile, lookToSave } from "../src/saved-looks.ts";
import { generatePhotos } from "./generated-photos.ts";
import { openKeyboard } from "./phone-keyboard.ts";

type Box = { readonly x: number; readonly y: number; readonly width: number; readonly height: number };

const looks = (page: Page) => page.locator("#preset-strip ui-segmented-control-item[value^=mine-]");
const look = (page: Page, name: string) => page.locator("#preset-strip").getByRole("radio", { name, exact: true });
const group = (page: Page, name: string) => page.locator("#preset-groups").getByRole("radio", { name, exact: true });
const undo = (page: Page) => page.locator("#undo");
/** What must not move while somebody saves or changes a look. */
const places = (page: Page) => page.evaluate(() => ["#stage", "#presets"].map((id) => {
  const { x, y, width, height } = document.querySelector(id)!.getBoundingClientRect();
  return [x, y, width, height];
}));

async function addPhotos(page: Page, colors: readonly string[]): Promise<void> {
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, colors.map((color, i) => ({ name: `${color.slice(1)}-${i}.jpg`, width: i % 2 ? 800 : 600, height: 600, color }))));
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 });
}

async function save(page: Page, name: string): Promise<void> {
  await group(page, "Mine").click();
  await page.getByRole("button", { name: "Save this look" }).click();
  await expect(page.locator("#own-look-name")).toBeFocused();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type(name);
  await page.keyboard.press("Enter");
  await expect(look(page, name)).toBeChecked();
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await addPhotos(page, ["#c03030", "#30a050", "#3060d0", "#d0a030"]);
});

test("a saved look is there on the next visit, and gives a collage with other photos and words the same look in one step", async ({ page }) => {
  test.slow();
  await look(page, "Postage").click();
  await page.locator("#text-section > summary").click();
  await page.getByRole("button", { name: "Add text", exact: true }).click();
  await page.keyboard.type("Grandma");
  await page.locator("#text-looks").getByRole("radio", { name: "Label" }).click();
  await expect(undo(page)).toHaveAttribute("title", "Undo: Text look");
  await page.locator("details:has(#background-tab) > summary").click();
  await page.locator("#background-tab [value=gradient]").click();
  await page.locator("#background-choices input").nth(3).check();
  const background = await page.locator("#background-summary").textContent();
  await save(page, "Our week");
  await expect(page.locator("#preset-name")).toHaveText("Our week");
  await expect(undo(page)).toHaveAttribute("title", "Undo: Background"); // Saving changes nothing about the collage.

  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 15_000 });
  await page.locator("#new-collage").click();
  await expect(page.locator("#empty")).toBeVisible();
  await addPhotos(page, ["#208080", "#802080"]);
  await page.locator("#text-section > summary").click();
  await page.getByRole("button", { name: "Add text", exact: true }).click();
  await page.keyboard.type("Hello");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await group(page, "Mine").click();
  await expect(looks(page)).toHaveCount(1);
  await expect(look(page, "Our week")).not.toBeChecked();
  await look(page, "Our week").click();
  await expect(undo(page)).toHaveAttribute("title", "Undo: Preset");
  await expect(page.locator("#background-summary")).toHaveText(background!);
  await expect(page.locator("#photo-count")).toHaveText("2 photos");
  await page.locator("#text-section").evaluate((section: HTMLDetailsElement) => (section.open = true));
  await expect(page.locator("#text-list button")).toHaveText("Hello");
  await page.locator("#text-list button").click();
  await expect(page.locator("#text-looks").getByRole("radio", { name: "Label" })).toBeChecked();
  await undo(page).click();
  await expect(page.locator("#background-summary")).toHaveText("White");
  await expect(look(page, "Our week")).not.toBeChecked();
});

test("a look is renamed, deleted and brought back, and the collage stays as it is", async ({ page }) => {
  test.slow();
  await group(page, "Mine").click();
  await expect(page.getByText("Keep a look you like and use it with other photos.")).toBeVisible();
  await save(page, "First");
  await expect(page.getByText("Keep a look you like and use it with other photos.")).toBeHidden();
  await group(page, "All").click();
  await look(page, "Darkroom").click();
  await save(page, "Evening");
  await expect(looks(page)).toHaveText(["Evening", "First"]);

  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(page.locator("#own-look-name")).toHaveValue("Evening");
  await page.keyboard.press("Backspace"); // All of it is selected.
  await page.keyboard.type("Night 0+-"); // Outside of a field, these zoom.
  await page.keyboard.press("Enter");
  await expect(looks(page)).toHaveText(["Night 0+-", "First"]);
  await expect(page.locator("#own-look-form")).toBeHidden();

  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.keyboard.type("Nothing");
  await page.keyboard.press("Escape");
  await expect(looks(page)).toHaveText(["Night 0+-", "First"]);
  await expect(page.getByRole("button", { name: "Edit", exact: true })).toBeFocused();

  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(looks(page)).toHaveText(["First"]);
  await expect(page.locator("#own-look-message")).toContainText("Deleted “Night 0+-”");
  await expect(page.locator("#preset-name")).toHaveText("Your own mix");
  await expect(undo(page)).toHaveAttribute("title", "Undo: Preset");
  await page.locator("#undo-look").click();
  await expect(looks(page)).toHaveText(["Night 0+-", "First"]);
  await expect(look(page, "Night 0+-")).toBeChecked();
  await page.reload();
  await group(page, "Mine").click();
  await expect(looks(page)).toHaveText(["Night 0+-", "First"]);
  await expect(look(page, "Night 0+-")).toBeChecked();
});

test("a look goes to another device as a small file, and what can't be used there is named", async ({ page, browser }) => {
  test.slow();
  await look(page, "Postage").click();
  await save(page, "Letters");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Share", exact: true }).click()]);
  expect(download.suggestedFilename()).toBe("Letters.quilto-look.txt");
  const written = await readFile((await download.path())!, "utf8");
  expect(written.length).toBeLessThan(5000);

  const other = await browser.newPage();
  await other.goto(page.url());
  await addPhotos(other, ["#208080", "#802080"]);
  const open = (name: string, content: string) => other.locator("#choose-look").setInputFiles({ name, mimeType: "text/plain", buffer: Buffer.from(content) });
  const message = other.locator("#own-look-message");
  await open("Letters.quilto-look.txt", written);
  await expect(message).toHaveText(/^\s*Added “Letters” to your looks\. Choose it to use it\./);
  await look(other, "Letters").click();
  await expect(undo(other)).toHaveAttribute("title", "Undo: Preset");

  const newer = JSON.parse(written);
  newer.name = "Tomorrow";
  newer.choices.confetti = { kind: "stars" };
  newer.parts.confetti = "confetti";
  await open("Tomorrow.quilto-look.txt", JSON.stringify(newer));
  await expect(message).toContainText("This Quilto can’t use its confetti");
  await open("shopping.txt", "milk");
  await expect(message).toContainText("“shopping.txt” is no look");
  await expect(looks(other)).toHaveText(["Tomorrow", "Letters"]);
  // Dropped or chosen with the photos, it is a look, too.
  await other.locator("#choose-photos").setInputFiles({ name: "Again.quilto-look.txt", mimeType: "text/plain", buffer: Buffer.from(written) });
  await expect(looks(other)).toHaveText(["Letters", "Tomorrow", "Letters"]);
  await other.close();
});

for (const size of [{ width: 390, height: 844 }, { width: 1280, height: 800 }, { width: 844, height: 390 }, { width: 320, height: 568 }])
  test(`at ${size.width}x${size.height}, nothing moves while a look is saved, edited and deleted`, async ({ page }) => {
    test.slow();
    await page.setViewportSize(size);
    if (size.height < 500) await page.locator("#preset-group").selectOption("Mine");
    else await group(page, "Mine").click();
    const before = await places(page);
    const isWhole = async (...ids: string[]) => {
      for (const id of ids) await expect(page.locator(id), id).toBeInViewport({ ratio: 0.99 });
      expect(await places(page)).toEqual(before);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(size.width);
    };
    await isWhole("#save-look");
    await page.locator("#save-look").click();
    await expect.poll(() => page.locator("#own-look-form canvas").evaluate((canvas: HTMLCanvasElement) => canvas.width), { timeout: 15_000 }).toBeGreaterThan(20);
    await isWhole("#own-look-name", "#own-look-form [type=submit]", "#cancel-look", "#own-look-note");
    await page.keyboard.press("Enter");
    await expect(look(page, "My look 1")).toBeChecked();
    await isWhole("#edit-look");
    await page.locator("#edit-look").click();
    await isWhole("#own-look-name", "#own-look-form [type=submit]", "#cancel-look", "#share-look", "#delete-look");
    await page.locator("#delete-look").click();
    await isWhole("#save-look", "#undo-look");
  });

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true });

  test("the name and its buttons stay above the keyboard", async ({ page }) => {
    await group(page, "Mine").tap();
    await page.locator("#save-look").tap();
    await openKeyboard(page, 300);
    for (const id of ["#own-look-name", "#own-look-form [type=submit]", "#cancel-look"])
      await expect.poll(() => page.locator(id).evaluate((part) => part.getBoundingClientRect().bottom <= visualViewport!.height && part.getBoundingClientRect().top >= 0), id).toBe(true);
    await page.locator("#own-look-form [type=submit]").tap();
    await openKeyboard(page, 0);
    await expect(look(page, "My look 1")).toBeChecked();
  });

  test("at most 50 looks are kept, and that is said", async ({ page }) => {
    await group(page, "Mine").tap();
    await page.locator("#save-look").tap();
    await page.locator("#own-look-form [type=submit]").tap();
    await page.evaluate(() => {
      const [first] = JSON.parse(localStorage.getItem("saved-looks")!) as { id: string }[];
      localStorage.setItem("saved-looks", JSON.stringify(Array.from({ length: 50 }, (_, i) => ({ ...first, id: `mine-${i}` }))));
    });
    await page.reload();
    await group(page, "Mine").tap();
    await expect(looks(page)).toHaveCount(50);
    await page.locator("#save-look").tap();
    await expect(page.locator("#own-look-message")).toContainText("There is room for 50 looks. Delete one, then save this.");
    await expect(page.locator("#own-look-message")).toBeInViewport({ ratio: 1 });
    await expect(looks(page)).toHaveCount(50);
  });
});

test("For you and Mine stay apart, and a saved look doesn't change what is suggested", async ({ page }) => {
  test.slow();
  const shown = page.locator("#preset-strip ui-segmented-control-item:not([hidden])");
  const labels = () => shown.evaluateAll((items) => items.map((item) => item.ariaLabel));
  await group(page, "For you").click();
  await expect(shown).toHaveCount(12, { timeout: 20_000 });
  const suggested = await labels();
  await save(page, "Our week");
  expect(await labels()).toEqual(["Our week"]);
  await group(page, "For you").click();
  await expect(shown).toHaveCount(12);
  expect(await labels()).toEqual(suggested);
  await expect(page.getByRole("button", { name: "Save this look" })).toBeHidden();
  await group(page, "All").click();
  await expect(shown.first()).toHaveAccessibleName("Our week");
  await expect(shown.nth(1)).toHaveAccessibleName("Gallery");
});

for (const size of [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 844, height: 390 }, { width: 1280, height: 800 }])
  test(`at ${size.width}x${size.height}, Edit and the button for letters are both in reach beside the row`, async ({ page }) => {
    await page.setViewportSize(size);
    await look(page, "Paper number").click();
    if (await group(page, "Mine").isVisible()) await group(page, "Mine").click();
    else await page.locator("#preset-group").selectOption("Mine");
    await page.locator("#save-look").click();
    await page.keyboard.press("Enter");
    await expect(page.locator("#edit-look")).toBeVisible();
    await page.locator("#edit-look").click({ trial: true }); // Nothing lies on them.
    await page.locator("#change-letters").click({ trial: true });
    const [edit, button] = [(await page.locator("#edit-look").boundingBox())!, (await page.locator("#change-letters").boundingBox())!];
    expect(Math.abs(edit.y + edit.height / 2 - button.y - button.height / 2)).toBeLessThan(10);
    expect(edit.x + edit.width <= button.x || button.x + button.width <= edit.x).toBe(true);
    expect(Math.max(edit.x + edit.width, button.x + button.width)).toBeLessThanOrEqual(size.width);
    await expect(looks(page).first()).toBeInViewport({ ratio: 0.5 });
  });

test("on a phone held sideways, the chosen look isn't under the buttons, and nothing shows between them", async ({ page }) => {
  test.slow();
  await page.setViewportSize({ width: 844, height: 390 });
  await look(page, "Paper number").click();
  await page.locator("#change-letters").click();
  await page.getByLabel("Your number or letters").fill("A");
  await expect(page.locator("#change-letters")).toHaveText("Change A");
  await page.locator("#preset-group").focus(); // As a person does by opening it. The field for the letters closes then.
  await page.locator("#preset-group").selectOption("Mine");
  for (let i = 0; i < 6; i++) {
    await page.locator("#save-look").click();
    await page.keyboard.press("Enter");
    await expect(page.locator("#edit-look")).toBeVisible();
  }
  await page.locator("#preset-group").selectOption("All");
  await look(page, "Paper number").click();
  await expect(page.locator("#edit-look")).toBeHidden();
  await page.locator("#preset-group").selectOption("Mine");
  const tapped = page.locator("#preset-strip ui-segmented-control-item:visible").nth(5);
  // To the left of where Edit comes, so the button for letters comes to lie there.
  await tapped.evaluate((item) => { document.querySelector("#presets")!.scrollLeft += item.getBoundingClientRect().right - 745; });
  expect(Math.abs((await tapped.boundingBox())!.x + (await tapped.boundingBox())!.width - 745)).toBeLessThan(3);
  await tapped.dispatchEvent("click");
  await expect(page.locator("#edit-look")).toBeVisible();
  await expect(tapped).toBeChecked();
  const [edit, button] = [(await page.locator("#edit-look").boundingBox())!, (await page.locator("#change-letters").boundingBox())!];
  await expect.poll(async () => { const box = (await tapped.boundingBox())!; return box.x + box.width; }).toBeLessThanOrEqual(button.x);
  expect(edit.x - button.x - button.width).toBeLessThanOrEqual(16); // As far as the edges of both reach.
});

test("what is pressed right after the letters were typed gets the click, though the row gets shorter", async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await look(page, "Paper number").click();
  await page.locator("#change-letters").click();
  await page.getByLabel("Your number or letters").fill("A");
  await page.locator("#preset-group").selectOption("Mine");
  await page.locator("#presets").evaluate((row) => (row.scrollLeft = row.scrollWidth)); // As far as it goes now is too far then.
  const { x, y, width, height } = (await page.locator("#save-look").boundingBox())!;
  await page.mouse.move(x + width / 2, y + height / 2);
  await page.mouse.down();
  await page.waitForTimeout(150);
  await page.mouse.up();
  await expect(page.locator("#own-look-name")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#change-letters")).toBeVisible();
  await expect(page.locator("#edit-look")).toBeVisible();
});

test("the chosen look isn't under a button after a phone is turned", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await look(page, "Paper number").click();
  await page.locator("#change-letters").click();
  await page.getByLabel("Your number or letters").fill("A");
  await expect(page.locator("#change-letters")).toHaveText("Change A");
  await group(page, "Mine").click();
  for (let i = 0; i < 3; i++) {
    await page.locator("#save-look").click();
    await page.keyboard.press("Enter");
    await expect(page.locator("#edit-look")).toBeVisible();
  }
  await look(page, "My look 2").click();
  await page.setViewportSize({ width: 844, height: 390 });
  await expect.poll(async () => {
    const [chosen, letters] = [(await look(page, "My look 2").boundingBox())!, (await page.locator("#change-letters").boundingBox())!];
    return chosen.x + chosen.width - letters.x;
  }).toBeLessThanOrEqual(0);
});

for (const words of ["MIA", "মা", "प्रे"])
  test(`a look made with ${words} keeps no words, opens from its file and gives a new collage the example, with its button beside the row`, async ({ page, browser }) => {
    test.slow();
    await look(page, "Paper number").click();
    await group(page, "Mine").click();
    const before = await places(page), change = page.locator("#change-letters");
    await change.click();
    await page.getByLabel("Your number or letters").fill(words);
    await expect(change).toHaveText(`Change ${words}`, { timeout: 20_000 });
    await save(page, "Letters");
    await expect(change).toBeVisible();
    const [row, edit, button] = await Promise.all([page.locator("#preset-strip"), page.locator("#edit-look"), change].map(async (each) => (await each.boundingBox())!)) as [Box, Box, Box];
    for (const box of [edit, button]) expect(Math.abs(box.y + box.height / 2 - row.y - row.height / 2)).toBeLessThan(10);
    expect(row.x + row.width).toBeLessThanOrEqual(edit.x + 1);
    expect(edit.x + edit.width).toBeLessThanOrEqual(button.x + 1);
    expect(button.width).toBeLessThan(150);
    expect(await places(page)).toEqual(before);

    await page.getByRole("button", { name: "Edit", exact: true }).click();
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Share", exact: true }).click()]);
    const written = await readFile((await download.path())!, "utf8");
    expect(written).not.toContain(words);
    expect(written.length).toBeLessThan(5000);

    const other = await browser.newPage();
    await other.goto(page.url());
    await other.locator("#choose-collage-file").setInputFiles({ name: "Letters.quilto-look.txt", mimeType: "text/plain", buffer: Buffer.from(written) });
    await expect(other.locator("#before-start")).toHaveText("“Letters” is in your presets now. Choose photos to use it.");
    await addPhotos(other, ["#208080", "#802080", "#c0a020"]);
    await expect(look(other, "Letters")).toBeChecked();
    await expect(other.locator("#layout [value=shape]")).toHaveAttribute("data-checked", "");
    await expect(other.locator("#change-letters")).toHaveText("Your number or letters");
    await other.close();
  });

test("in Mine too, the chosen look stays in sight in another size, and looks far from it are drawn later", async ({ page }) => {
  test.slow();
  const strip = page.locator("#preset-strip");
  await page.setViewportSize({ width: 900, height: 700 });
  await look(page, "Blush").click();
  await group(page, "Mine").click();
  for (let i = 0; i < 12; i++) {
    await page.locator("#save-look").click();
    await page.keyboard.press("Enter");
    await expect(looks(page)).toHaveCount(i + 1);
  }
  await expect(strip).not.toHaveAttribute("data-drawing", { timeout: 30_000 });
  const chosen = looks(page).nth(5);
  await chosen.click();
  await page.locator("aside > details > summary", { hasText: /^\s*Size/ }).click();
  await page.evaluate(() => void setInterval(() => document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Shift", bubbles: true })), 50)); // Somebody goes on doing something.
  for (const [size, ratio] of [["Story", 9 / 16], ["Square", 1]] as const) {
    await page.getByRole("radio", { name: size }).click();
    // The row gets busy only in the next frame, so this waits for the picture of the chosen one.
    await expect.poll(() => looks(page).locator("canvas").evaluateAll((canvases, ratio) => {
      const areNew = canvases.map((canvas) => Math.abs((canvas as HTMLCanvasElement).width / (canvas as HTMLCanvasElement).height - ratio) < 0.02);
      return { chosen: areNew[5], all: !areNew.includes(false) };
    }, ratio), { message: size, timeout: 20_000 }).toEqual({ chosen: true, all: false });
    await expect(chosen).toBeInViewport({ ratio: 1 });
  }
});

/** A palm leaf, blue light and Match photos. */
async function nightFile(): Promise<{ readonly name: string; readonly mimeType: string; readonly buffer: Buffer }> {
  const file = lookFile(lookToSave({
    ...startingChoices, lightAndShadow: startingLight("palm"), matching: { strength: 40, photoId: null }, adjustments: { ...startingChoices.adjustments, effect: "pink-light", effectColors: [[0.1, 0.3, 1, 1]] },
  }, "Night"));
  return { name: file.name, mimeType: "text/plain", buffer: Buffer.from(await file.text()) };
}

test("a look opened on the start page waits for photos, goes with the next preset, and leaves what somebody changed", async ({ browser, page: first }) => {
  test.slow();
  const page = await browser.newPage();
  await page.goto(first.url());
  await expect(page.getByRole("button", { name: "Open a collage file" })).toBeVisible();
  const note = page.locator("#before-start");
  await page.locator("#choose-collage-file").setInputFiles({ name: "Shopping.quilto-look.txt", mimeType: "text/plain", buffer: Buffer.from("milk") });
  await expect(note).toHaveText("“Shopping.quilto-look.txt” is no look that Quilto can open.");
  await page.locator("#choose-collage-file").setInputFiles(await nightFile());
  await expect(note).toHaveText("“Night” is in your presets now. Choose photos to use it.");
  await expect(note).toBeVisible();
  await expect(page.getByRole("button", { name: "Choose photos", exact: true })).toBeFocused();
  await expect(page.locator("#open-file-dialog")).toBeHidden();

  await addPhotos(page, ["#c03030", "#30a050", "#3060d0"]);
  await expect(look(page, "Night")).toBeChecked();
  const leaf = page.locator("#light-and-shadow"), effect = (id: string) => page.locator(`#photo-effects [value=${id}]`), matching = page.locator("#match-on");
  const expectLook = async (isThere: boolean) => {
    await expect(leaf).toBeVisible({ visible: isThere });
    await expect(effect("pink-light")).toBeChecked({ checked: isThere });
    await expect(matching).toBeChecked({ checked: isThere });
  };
  await expectLook(true);
  await group(page, "All").click();
  await look(page, "Gallery").click();
  await expectLook(false);
  await undo(page).click();
  await expectLook(true);
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 });
  await page.waitForTimeout(600); // It is written half a second after a change.
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 });
  await page.reload();
  await expectLook(true);

  const filters = page.locator("details:has(#photo-effects) > summary");
  if (!(await effect("warm-light").isVisible())) await filters.click();
  await effect("warm-light").click();
  await group(page, "All").click();
  await look(page, "Gallery").click();
  await expect(leaf).toBeHidden();
  await expect(matching).not.toBeChecked();
  await expect(effect("warm-light")).toBeChecked();
  await page.close();
});

test("the picture of an own look has its light and shadow", async ({ page }) => {
  test.setTimeout(90_000);
  await addPhotos(page, ["#d02020", "#20a040", "#2050d0"]);
  await save(page, "Plain");
  await page.locator("#light-section > summary").click();
  await page.locator("#light-group").getByRole("radio", { name: "Light", exact: true }).click();
  await page.locator("#light-kind").getByRole("radio", { name: "Water" }).click();
  await expect(page.locator("#light-summary")).toHaveText("Water", { timeout: 20_000 });
  await page.locator("#shadow-color").getByRole("radio", { name: "Cool" }).check({ force: true });
  await page.getByRole("slider", { name: "Strength of the shadow", exact: true }).press("End");
  await save(page, "Sea");
  const redOf = (name: string) => look(page, name).locator("canvas").evaluate((canvas: HTMLCanvasElement) => {
    const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
    return data.reduce((sum, value, i) => (i % 4 === 0 ? sum + value : sum), 0) / (data.length / 4);
  });
  await expect.poll(async () => (await redOf("Plain")) - (await redOf("Sea")), { timeout: 30_000 }).toBeGreaterThan(25);
});

test("with photos, the button for collage files still only opens collages", async ({ page }) => {
  await page.locator("#choose-collage-file").setInputFiles(await nightFile());
  await expect(page.locator("#open-file-title")).toHaveText("Night.quilto-look.txt can’t be opened");
  await expect(looks(page)).toHaveCount(0);
});
