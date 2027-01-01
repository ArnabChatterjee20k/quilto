import { expect, test } from "@playwright/test";
import type { Browser, Locator, Page } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";
import { spread, start as startWithPhotos } from "./spread-pages.ts";

const undo = (page: Page) => page.locator("#undo");
const undoTitle = (page: Page, label: string) => expect(undo(page)).toHaveAttribute("title", `Undo: ${label}`);
const layout = (page: Page, name: string) => page.locator("#layout").getByRole("radio", { name, exact: true });
const withText = async (page: Page) => (await page.locator("#text-summary").textContent())!.includes("Grandma");
const start = (page: Page) => page.getByRole("heading", { name: "Somebody shared a design with you" });
const question = (page: Page) => page.getByRole("dialog", { name: "Use this design?" });
const sheet = (page: Page) => page.locator("#share-dialog ui-dialog-content");
const copyButton = (page: Page) => page.locator("#copy-link");
const DAMAGED = "This link is cut off or changed, so its design can’t be opened. Ask for it again.";

const friends: Page[] = [];
let pageErrors: Error[], ownBrowser: Browser;
test.beforeEach(async ({ page, browser }) => {
  ownBrowser = browser; // The one of a page isn't fitted to the tests.
  pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error));
  // Not every browser lets a test read the clipboard.
  await page.addInitScript(() => {
    const copied: string[] = ((window as unknown as { copied: string[] }).copied = []);
    if (!navigator.clipboard) return; // An empty page has none.
    navigator.clipboard.write = async (items) => void copied.push(await (await items[0]!.getType("text/plain")).text());
    navigator.clipboard.writeText = async (text) => void copied.push(text);
  });
  await page.goto("/");
});
test.afterEach(async () => {
  for (const friend of friends.splice(0)) await friend.context().close(); // Or it would slow down the next test.
  expect(pageErrors).toEqual([]);
});

/** Its place is there before it. */
const designPicture = (page: Page, name: string) => page.getByRole("img", { name }).and(page.locator("[src]"));

const copied = (page: Page) => page.evaluate(() => (window as unknown as { copied: string[] }).copied);

async function addPhotos(page: Page, colors: readonly string[]): Promise<void> {
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, colors.map((color, i) => ({ name: `${color.slice(1)}-${i}.jpg`, width: i % 2 ? 800 : 600, height: 600, color }))));
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 });
}

/** The first drawing also builds what the graphics need. */
const DRAWN = { timeout: 60_000 };
/** How many quite different colors a picture has. */
const colorsIn = (picture: Locator) => picture.evaluate((image: HTMLImageElement) => {
  const context = new OffscreenCanvas(60, 40).getContext("2d")!;
  context.drawImage(image, 0, 0, 60, 40);
  const { data } = context.getImageData(0, 0, 60, 40);
  return new Set(Array.from({ length: data.length / 4 }, (_, i) => [0, 1, 2].map((part) => data[i * 4 + part]! >> 5).join())).size;
});

/** Dark letters above the colored photos, each line apart from the next. */
const linesOfTitle = (picture: Locator) => picture.evaluate((image: HTMLImageElement) => {
  const context = new OffscreenCanvas(300, 200).getContext("2d")!;
  context.drawImage(image, 0, 0, 300, 200);
  const { data } = context.getImageData(0, 0, 300, 200);
  const rows = Array.from({ length: 200 }, (_, y) => Array.from({ length: 300 }, (_, x) => [...data.subarray((y * 300 + x) * 4, (y * 300 + x) * 4 + 3)]));
  const above = rows.slice(0, rows.findIndex((row) => row.filter((color) => Math.max(...color) - Math.min(...color) > 60).length > 10));
  const isWritten = above.map((row) => row.filter((color) => Math.max(...color) < 90).length > 2);
  return isWritten.filter((is, y) => is && !isWritten[y - 1]).length;
});

/** Black letters over bright photos, in the middle of the collage. */
const linesInMiddle = async (page: Page) => {
  const { x, y, width, height } = (await page.locator("#stage").boundingBox())!;
  const shot = await page.screenshot({ clip: { x: x + width * 0.35, y: y + height * 0.3, width: width * 0.3, height: height * 0.4 } });
  return page.evaluate(async (shot) => {
    const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${shot}`)).blob()), context = new OffscreenCanvas(image.width, image.height).getContext("2d")!;
    context.drawImage(image, 0, 0);
    const { data, width } = context.getImageData(0, 0, image.width, image.height);
    const isWritten = Array.from({ length: image.height }, (_, y) => Array.from({ length: width }, (_, x) => (y * width + x) * 4).filter((at) => Math.max(data[at]!, data[at + 1]!, data[at + 2]!) < 60).length > 2);
    return isWritten.filter((is, y) => is && !isWritten[y - 1]).length;
  }, shot.toString("base64"));
};

/** The part of an address that a stranger could have written. */
const hashOf = (page: Page, design: unknown) => page.evaluate(async (design) => {
  const bytes = await new Response(new Blob([JSON.stringify(design)]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer();
  return `#design=${btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "")}`;
}, design);

/** Circles, with a text. */
async function makeDesign(page: Page): Promise<void> {
  await addPhotos(page, ["#c03030", "#30a050", "#3060d0"]);
  await layout(page, "Circles").click();
  await page.locator("#text-section > summary").click(); // This closes the layouts.
  await page.getByRole("button", { name: "Add text", exact: true }).click();
  await page.keyboard.type("Grandma");
  await page.keyboard.press("Enter");
  await expect(page.locator("#text-summary")).toContainText("Grandma");
  await page.locator("#layout-section > summary").click();
}

async function designLink(page: Page, withTexts = false): Promise<string> {
  await page.getByRole("button", { name: "Share the design" }).click();
  await expect(sheet(page).getByRole("heading")).toHaveText("Link copied");
  if (withTexts) {
    await page.locator("#share-texts").click();
    await copyButton(page).click();
    await expect(copyButton(page)).toHaveText("Copy again");
  }
  return (await copied(page)).at(-1)!;
}

/** Another person, who has nothing from before. */
async function friendWith(link: string): Promise<Page> {
  const friend = await (await ownBrowser.newContext()).newPage();
  friends.push(friend);
  friend.on("pageerror", (error) => pageErrors.push(error));
  await friend.goto(link);
  return friend;
}

test("Share copies a link without the texts, asks nobody else, and only a press copies one with them", async ({ page }) => {
  await makeDesign(page);
  await page.waitForLoadState("networkidle");
  const requests: string[] = [], address = page.url();
  // Parts of the page itself may still come.
  page.on("request", (request) => (request.method() !== "GET" || !/^blob:/.test(request.url()) && !request.url().startsWith(new URL("assets/", address).href)) && requests.push(`${request.method()} ${request.url()}`));
  expect(await copied(page)).toEqual([]);
  const first = await designLink(page);
  expect(first.startsWith(`${address}#design=`)).toBe(true);
  expect(first.length).toBeLessThan(700);
  await expect(copyButton(page)).toHaveText("Copy again");

  await page.locator("#share-texts").click();
  await expect(sheet(page).getByRole("heading")).toHaveText("Share");
  await expect(copyButton(page)).toHaveText("Copy link with texts");
  expect(await copied(page)).toHaveLength(1);
  await copyButton(page).click();
  await expect(sheet(page).getByRole("heading")).toHaveText("Link copied");
  const all = await copied(page);
  expect(all).toHaveLength(2);
  expect(all[1]!.length).toBeGreaterThan(all[0]!.length);
  await sheet(page).getByRole("button", { name: "Close" }).click();
  await expect(sheet(page)).toBeHidden();
  expect(page.url()).toBe(address);
  expect(requests).toEqual([]);
});

test("whoever opens the link sees that a design waits, and gets it with their photos in one step", async ({ page }) => {
  test.slow();
  await makeDesign(page);
  const friend = await friendWith(await designLink(page, true));
  await expect(start(friend)).toBeVisible(DRAWN);
  await friend.reload(); // It is still in the address.
  await expect(start(friend)).toBeVisible(DRAWN);
  // The design is there with drawn photos, in place of the usual drawing.
  const picture = designPicture(friend, "The design, with drawn photos");
  await expect(picture).toBeVisible(DRAWN);
  await expect(friend.locator("#sample-photos")).toBeHidden();
  expect(await colorsIn(picture)).toBeGreaterThan(20);
  await addPhotos(friend, ["#d0a030", "#8020c0"]);
  await expect(layout(friend, "Circles")).toBeChecked();
  await expect(picture).toBeHidden();
  expect(await withText(friend)).toBe(true);
  expect(new URL(friend.url()).hash).toBe("");
  await undoTitle(friend, "Design from a link");
  await undo(friend).click();
  await expect(layout(friend, "Rows")).toBeChecked();
  expect(await withText(friend)).toBe(false);
  await friend.context().close();

  const other = await friendWith((await copied(page))[0]!);
  await other.getByRole("button", { name: "Start without it" }).click();
  await expect(other.getByRole("heading", { name: "Make a collage from your photos" })).toBeVisible();
  expect(new URL(other.url()).hash).toBe("");
  await addPhotos(other, ["#d0a030", "#8020c0"]);
  await expect(layout(other, "Rows")).toBeChecked();
  await other.context().close();
});

test("with a collage there, the design is offered, and one Undo brings back how it was", async ({ page }) => {
  test.slow();
  await makeDesign(page);
  const { hash } = new URL(await designLink(page));
  await sheet(page).getByRole("button", { name: "Close" }).click();
  await layout(page, "Grid").click();
  await page.evaluate((hash) => (location.hash = hash), hash);
  await expect(question(page)).toBeVisible();
  const picture = designPicture(page, "Your photos in this design");
  await expect(picture).toBeVisible(DRAWN);
  expect(await colorsIn(picture)).toBeGreaterThan(2);
  await expect(layout(page, "Grid")).toBeChecked(); // Only a picture.
  await page.locator("#leave-design").click();
  await expect(layout(page, "Grid")).toBeChecked();
  expect(new URL(page.url()).hash).toBe("");

  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 });
  await page.goto("about:blank");
  await page.goto(`/${hash}`);
  await page.locator("#use-design").click({ timeout: 30_000 });
  await expect(layout(page, "Circles")).toBeChecked();
  await expect(page.locator("#photo-count")).toHaveText("3 photos");
  expect(await withText(page)).toBe(true); // Their own.
  await undoTitle(page, "Design from a link");
  await undo(page).click();
  await expect(layout(page, "Grid")).toBeChecked();
});

test("a preset on a table comes with its small things, and with several pages both sides hear what goes along", async ({ page }) => {
  test.slow();
  const things = page.locator("#sticker-summary"), preset = (name: string) => page.locator("#preset-strip").getByRole("radio", { name, exact: true });
  await startWithPhotos(page, [3, 2]);
  await spread(page, 2);
  const without = (await things.textContent())!;
  await page.locator("#preset-groups").getByRole("radio", { name: "All", exact: true }).click();
  await preset("Wooden desk").click();
  await expect(things).not.toHaveText(without);
  const withThings = (await things.textContent())!;
  const link = await designLink(page), { hash } = new URL(link);
  await expect(page.locator("#share-note")).toHaveText("Not in the link: the other pages.");
  await sheet(page).getByRole("button", { name: "Close" }).click();
  await preset("Gallery").click();
  await expect(things).toHaveText(without);
  await page.evaluate((hash) => (location.hash = hash), hash);
  await expect(page.locator("#design-text")).toContainText("This page gets its look, and all pages its size, background and colors.");
  await expect(designPicture(page, "Your photos in this design")).toBeVisible(DRAWN);
  await page.locator("#use-design").click();
  await expect(things).toHaveText(withThings);
  const friend = await friendWith(link);
  await expect(designPicture(friend, "The design, with drawn photos")).toBeVisible(DRAWN);
  await undoTitle(page, "Design from a link");

  // An empty page is no start page.
  await page.locator("#add-page").click();
  await expect(page.locator("#fill-page [data-choose=photos]")).toBeVisible();
  await page.evaluate((hash) => (location.hash = hash), hash);
  await expect(question(page)).toBeVisible();
  await expect(designPicture(page, "The design, with drawn photos")).toBeVisible(DRAWN);
});

test("a design with a title is drawn as the collage has it, waits for all photos, and is there once however often it is opened", async ({ page }) => {
  test.slow();
  const shades = Array.from({ length: 12 }, (_, i) => `hsl(${i * 30} 90% 50%)`);
  await addPhotos(page, ["#c03030", "#30a050"]);
  await layout(page, "Grid").click();
  await page.locator("#text-section > summary").click();
  await page.locator("#add-title").click();
  await page.keyboard.type("Anna is 30");
  await page.keyboard.press("Escape");
  const link = await designLink(page, true), friend = await friendWith(link), waiting = designPicture(friend, "The design, with drawn photos");
  await expect(waiting).toBeVisible(DRAWN);
  expect(await linesOfTitle(waiting)).toBe(1); // Its font wasn't there before.
  await friend.locator("#choose-photos").setInputFiles(await generatePhotos(friend, shades.map((color, i) => ({ name: `${i}.jpg`, width: 600, height: 600, color }))));
  await expect(friend.locator("#keeping")).toHaveText("Kept on this device", { timeout: 40_000 });
  await expect(friend.locator("#text-summary")).toContainText("Anna is 30");

  // They come back later than the question, as many do on a slow phone.
  await friend.route(/keeping-worker/, async (route) => {
    const answer = await route.fetch({ maxRetries: 3 }), later = `{
      const send = self.postMessage.bind(self);
      self.postMessage = (news, options) => void (news?.thumbnails ? setTimeout(() => send(news, options), 8000) : send(news, options));
    }`;
    await route.fulfill({ response: answer, body: `${later}\n${await answer.text()}` });
  });
  await friend.goto("about:blank");
  await friend.goto(link);
  const offered = designPicture(friend, "Your photos in this design");
  await expect(offered).toBeVisible(DRAWN);
  expect(await colorsIn(offered)).toBeGreaterThanOrEqual(shades.length); // Not one is missing.
  expect(await linesOfTitle(offered)).toBe(1);
  const summary = await friend.locator("#text-summary").textContent();
  await friend.locator("#use-design").click();
  await undoTitle(friend, "Design from a link");
  await expect(friend.locator("#text-summary")).toHaveText(summary!); // Not two texts.
});

test("a text from a link has the same lines in the collage before and after the page is loaded again", async ({ page }) => {
  test.slow();
  const text = { id: "t", words: "https://example.com/", x: 0.5, y: 0.5, width: 0.8, size: 0.09, angle: 0, align: "center", font: "montserrat", color: [0, 0, 0, 1], backing: { kind: "none" } };
  const hash = await hashOf(page, { format: 1, withWords: true, choices: { layout: { kind: "grid", columns: 2 }, texts: [text] } });
  await page.evaluate((hash) => (location.hash = hash), hash);
  await expect(start(page)).toBeVisible();
  await addPhotos(page, ["#f09090", "#90f090", "#9090f0", "#f0f090"]);
  await expect.poll(() => linesInMiddle(page), DRAWN).toBe(1); // Without room for the whole word, it goes on in a second one.
  await page.reload();
  await expect.poll(() => linesInMiddle(page), DRAWN).toBe(1);
});

test("a word in Hindi that the photos form arrives, drawn where the link is opened", async ({ page }) => {
  test.slow();
  const hash = await hashOf(page, { format: 1, withWords: true, words: "मीरा", choices: { layout: { kind: "shape", form: "letters" } } });
  await page.evaluate((hash) => (location.hash = hash), hash);
  await expect(start(page)).toBeVisible();
  await expect(page.locator("#design-waits-note")).toBeEmpty();
  await addPhotos(page, ["#c03030", "#30a050", "#3060d0"]);
  await expect(page.locator("#shape-words")).toHaveValue("मीरा");
});

test("the picture of a design stays large enough above a list of collages", async ({ page }) => {
  test.slow();
  await page.setViewportSize({ width: 390, height: 844 });
  for (const color of ["#c03030", "#30a050"]) {
    await addPhotos(page, [color]);
    await page.locator("#new-collage").click();
    await expect(page.locator("#empty")).toBeVisible();
  }
  await expect(page.locator("#kept-collages li")).toHaveCount(2);
  const hash = await hashOf(page, { format: 1, choices: { layout: { kind: "grid", columns: 2 } } });
  await page.evaluate((hash) => (location.hash = hash), hash);
  const picture = designPicture(page, "The design, with drawn photos");
  await expect(picture).toBeVisible(DRAWN);
  expect((await picture.boundingBox())!.height).toBeGreaterThanOrEqual(150);
});

test("a link that is cut off, changed or far too long says so, and nothing else happens", async ({ page }) => {
  await makeDesign(page);
  const link = await designLink(page), { hash } = new URL(link);
  await sheet(page).getByRole("button", { name: "Close" }).click();
  for (const broken of [hash.slice(0, -12), `${hash}!`, `#design=${"A".repeat(20_000)}`, "#design="]) {
    await page.evaluate((hash) => (location.hash = hash), broken);
    await expect(page.locator("#design-text")).toHaveText(DAMAGED);
    await expect(page.locator("#use-design")).toBeHidden();
    await page.locator("#leave-design").click();
    await expect(page.locator("#design-text")).toBeHidden();
    await expect(layout(page, "Circles")).toBeChecked();
  }
  const friend = await friendWith(link.slice(0, -12));
  await expect(friend.locator("#damaged-design")).toHaveText(DAMAGED);
  await expect(friend.locator("#sample-photos")).toBeHidden(); // It stands in its place.
  await expect(friend.getByRole("heading", { name: "Make a collage from your photos" })).toBeVisible();
});

test("nothing that a stranger wrote in a link is run or fetched", async ({ page }) => {
  const markup = "<img src=https://example.com/a.png onerror=document.title=1>";
  const text = { id: "t", words: markup, x: 0.5, y: 0.5, width: 0.5, size: 0.05, angle: 0, align: "left", font: "montserrat", color: [1, 1, 1, 1], backing: { kind: "none" } };
  const hash = await hashOf(page, { format: 1, withWords: true, choices: { layout: { kind: "grid", columns: 2 }, margin: 1e300, texts: [text, { ...text, font: "url(https://example.com/f.woff2)" }], background: { kind: "image", imageId: "https://example.com/b.png", fit: "cover", blur: 0, color: [1, 1, 1, 1], grain: 0 } } });
  const strange: string[] = [];
  page.on("request", (request) => new URL(request.url()).hostname.endsWith("example.com") && strange.push(request.url()));
  await page.evaluate((hash) => (location.hash = hash), hash);
  await expect(start(page)).toBeVisible();
  await expect(page.locator("#design-waits-note")).toContainText("can’t use its");
  await addPhotos(page, ["#c03030", "#30a050", "#3060d0"]);
  await expect(layout(page, "Grid")).toBeChecked();
  await expect(page.locator("#text-summary")).toContainText("<img src=");
  expect([await page.title(), await page.locator("img[src*=example]").count(), strange]).toEqual([expect.stringContaining("Quilto"), 0, []]);
});

test("the link is really on the clipboard after one press, and is what opens the design", async ({ baseURL, browserName }) => {
  test.slow();
  const other = await friendWith(baseURL!); // Its clipboard is the browser's own, without the stand-in of the other tests.
  if (browserName === "chromium") await other.context().grantPermissions(["clipboard-write"]); // Without a window it allows nobody by itself. The others don't know this permission.
  await makeDesign(other);
  await other.getByRole("button", { name: "Share the design" }).click();
  await expect(sheet(other).getByRole("heading")).toHaveText("Link copied");
  await expect(other.locator("#design-link")).toBeHidden();
  await sheet(other).getByRole("button", { name: "Close" }).click();
  await other.evaluate(() => document.body.prepend(Object.assign(document.createElement("textarea"), { id: "pasted" })));
  await other.locator("#pasted").focus();
  await other.keyboard.press("ControlOrMeta+v");
  await expect(other.locator("#pasted")).toHaveValue(/^http.*#design=[\w-]{50,}$/);
  await expect(start(await friendWith(await other.locator("#pasted").inputValue()))).toBeVisible(DRAWN);
});

test("a browser that doesn't let the page copy shows the link to copy by hand", async ({ page }) => {
  await makeDesign(page);
  await page.evaluate(() => {
    navigator.clipboard.write = navigator.clipboard.writeText = () => Promise.reject(new DOMException("No", "NotAllowedError"));
  });
  await page.getByRole("button", { name: "Share the design" }).click();
  await expect(sheet(page).getByRole("heading")).toHaveText("Share");
  const field = page.locator("#design-link");
  await expect(field).toBeFocused();
  expect(await field.evaluate((input: HTMLInputElement) => [input.value.includes("#design="), input.selectionEnd! - input.selectionStart! === input.value.length])).toEqual([true, true]);
  await expect(page.locator("#share-note")).toContainText("copy the link from here");
});

for (const isQuick of [true, false]) test(`a phone sends the collage file to another app, ${isQuick ? "at once" : "with one more press after a longer while"}, and saves it nowhere`, async ({ page }) => {
  test.slow();
  const downloads: string[] = [];
  page.on("download", (download) => downloads.push(download.suggestedFilename()));
  await page.addInitScript((isActive) => {
    Object.defineProperty(navigator, "userActivation", { value: { isActive } });
    delete window.showSaveFilePicker;
    navigator.canShare = () => true;
    navigator.share = async ({ files }: ShareData = {}) => void ((window as unknown as { shared: string }).shared = files![0]!.name);
  }, isQuick);
  await page.reload();
  await makeDesign(page);
  await designLink(page);
  await expect(page.locator("#share-photos")).toContainText("To send your photos too, use the collage file.");
  const button = page.locator("#send-with-photos");
  await expect(button).toHaveText("Send with photos…");
  await button.click();
  if (!isQuick) {
    await expect(page.locator("#saving-result-text")).toHaveText("Your collage file is ready to send.", { timeout: 40_000 });
    await page.getByRole("button", { name: "Share", exact: true }).click();
  }
  await expect.poll(() => page.evaluate(() => (window as unknown as { shared?: string }).shared), { timeout: 40_000 }).toMatch(/\.quilto$/);
  await expect(page.locator("#status")).toHaveText("Shared");
  expect(downloads).toEqual([]);
});

for (const width of [320, 390])
  test.describe(`${width} px wide`, () => {
    test.use({ viewport: { width, height: 700 }, hasTouch: true, isMobile: true });

    test("the header, the sheet and the start page fit", async ({ page }) => {
      await addPhotos(page, ["#c03030", "#30a050", "#3060d0"]);
      const fits = (selector: string) => page.locator(selector).evaluateAll((all, width) => all.map((one) => one.getBoundingClientRect()).filter(({ left, right, height }) => left < 0 || right > width || height < 44).length, width);
      expect(await fits("header button:visible")).toBe(0);
      const link = await designLink(page);
      expect(await fits("#share-dialog ui-dialog-content button:visible")).toBe(0);
      const inside = await page.evaluate(() => ["#share-dialog ui-dialog-content", "#send-with-photos"].map((id) => document.querySelector(id)!.getBoundingClientRect().bottom));
      expect(inside[0]! - inside[1]!).toBeGreaterThanOrEqual(12);
      const friend = await ownBrowser.newContext({ viewport: { width, height: 700 } }).then((context) => context.newPage());
      await friend.goto(link);
      await expect(start(friend)).toBeVisible(DRAWN);
      expect(await friend.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await friend.context().close();
    });
  });

test("with Share in it, the whole header fits at every width", async ({ page }) => {
  await addPhotos(page, ["#c55", "#5a5", "#55c"]);
  await page.addStyleTag({ content: "#sorting-note { display: none; }" }); // A message takes the place of the number of photos.
  await page.evaluate(() => document.querySelector("#sorting-note")!.classList.remove("message"));
  for (const [width, height] of [[320, 568], [360, 664], [430, 932], [480, 320], [500, 664], [568, 320], [600, 340], [667, 375], [780, 900], [844, 390], [999, 700], [1000, 700]] as const) {
    await page.setViewportSize({ width, height });
    const edges = () => page.locator("header").evaluate((header) => {
      const shown = [...header.querySelectorAll("button")].filter((button) => button.offsetWidth > 0), buttons = shown.map((button) => button.getBoundingClientRect());
      return { past: Math.max(...buttons.map((box) => box.right)) > innerWidth - 6, narrow: buttons.some((box) => box.width < 44), high: header.getBoundingClientRect().height > 62,
        squashed: header.querySelector("#share svg")!.getBoundingClientRect().width < 20,
        covered: [...header.querySelectorAll("button:not(:disabled)")].filter((button) => {
          const { left, right, top, height } = button.getBoundingClientRect();
          return right > left && ![left + 2, right - 2].every((x) => button.contains(document.elementFromPoint(x, top + height / 2)));
        }).map(({ id }) => id) };
    });
    await expect.poll(edges, `${width} x ${height}`).toEqual({ past: false, narrow: false, high: false, squashed: false, covered: [] });
  }
});

test("only a link with a design loads what reads it, and the start page tells of it and has room for its picture meanwhile", async ({ page, baseURL }) => {
  test.slow();
  const asked: string[] = [];
  page.on("request", (request) => asked.push(request.url()));
  await page.goto("/");
  await expect(page.locator("#start-usual h1")).toBeVisible();
  await addPhotos(page, ["#c55", "#5a5"]);
  const link = await designLink(page);
  expect(asked.filter((url) => /designs|example-photos/.test(url))).toEqual([]);

  const friend = await friendWith("about:blank");
  let answer = () => {};
  const isWanted = new Promise<void>((resolve) => (answer = resolve));
  await friend.route(/assets\/designs-/, async (route) => {
    await isWanted;
    await route.continue();
  });
  await friend.goto(new URL(link).href.replace(new URL(link).origin, new URL(baseURL!).origin));
  await expect(friend.getByRole("heading", { name: "Somebody shared a design with you" })).toBeVisible();
  await expect(friend.locator("#start-usual h1")).toBeHidden();
  await expect(friend.locator("#sample-photos")).toBeHidden();
  const place = await friend.locator("#waiting-design").boundingBox();
  expect(place!.height).toBeGreaterThan(150);
  answer();
  await expect(designPicture(friend, "The design, with drawn photos")).toBeVisible(DRAWN);
  expect((await friend.locator("#waiting-design").boundingBox())!.height).toBeCloseTo(place!.height, -1);
});

test("when the code for a design can't be loaded, the page says so and tries again", async ({ page }) => {
  test.slow();
  await makeDesign(page);
  const link = await designLink(page), friend = await friendWith("about:blank");
  await friend.route(/assets\/designs-/, (route) => route.abort());
  await friend.goto(link);
  await expect(friend.getByRole("dialog", { name: "The design couldn’t be loaded" })).toBeVisible();
  await friend.getByRole("button", { name: "Not now" }).click();
  await expect(friend.locator("#start-usual h1")).toBeVisible();
  await friend.reload();
  await expect(friend.getByRole("dialog", { name: "The design couldn’t be loaded" })).toContainText("Check your connection");
  await friend.unroute(/assets\/designs-/);
  await friend.getByRole("button", { name: "Try again" }).click();
  await expect(designPicture(friend, "The design, with drawn photos")).toBeVisible(DRAWN);
});

test("photos chosen while the design is still loading get it, without a question", async ({ page }) => {
  test.slow();
  await makeDesign(page);
  const link = await designLink(page), friend = await friendWith("about:blank");
  let answer = () => {};
  const isAnswered = new Promise<void>((resolve) => (answer = resolve));
  await friend.route(/assets\/designs-/, async (route) => {
    await isAnswered;
    await route.continue();
  });
  await friend.goto(link);
  await expect(start(friend)).toBeVisible();
  await addPhotos(friend, ["#c03030", "#30a050", "#3060d0"]);
  answer();
  await expect.poll(() => new URL(friend.url()).hash, DRAWN).toBe("");
  await friend.waitForTimeout(500);
  await expect(friend.getByRole("dialog")).toBeHidden();
  await expect(layout(friend, "Circles")).toBeChecked();
});

test("a picture of the design that can't be drawn says so, and Try again draws it", async ({ page }) => {
  test.slow();
  await makeDesign(page);
  const link = await designLink(page), friend = await friendWith("about:blank");
  await friend.addInitScript(() => {
    const { toBlob } = HTMLCanvasElement.prototype;
    HTMLCanvasElement.prototype.toBlob = function (done, ...rest) {
      if ((window as unknown as { canDraw?: boolean }).canDraw) toBlob.call(this, done, ...rest);
      else done(null);
    };
  });
  await friend.goto(link);
  const failed = friend.locator("#empty .not-drawn");
  await expect(failed).toContainText("The picture of the design couldn’t be drawn.", DRAWN);
  await expect(friend.locator("#waiting-design")).toBeHidden();
  await friend.evaluate(() => Object.assign(window, { canDraw: true }));
  await failed.getByRole("button", { name: "Try again" }).click();
  await expect(failed).toBeHidden();
  await expect(designPicture(friend, "The design, with drawn photos")).toBeVisible(DRAWN);
});

const note = (page: Page) => page.locator("#anime-note"), loader = (page: Page) => page.locator("#anime-loader");
/** Manga has no colors, so this is how many pixels weren't drawn. */
const coloredPixels = async (page: Page) => {
  const shot = (await page.locator("#collage").screenshot({ style: "#stage > :not(#collage) { visibility: hidden !important; } * { outline: none !important; }" })).toString("base64");
  return page.evaluate(async (shot) => {
    const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${shot}`)).blob()), context = new OffscreenCanvas(image.width, image.height).getContext("2d")!;
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, image.width, image.height);
    let count = 0;
    for (let i = 0; i < data.length; i += 4) if (Math.max(data[i]!, data[i + 1]!, data[i + 2]!) - Math.min(data[i]!, data[i + 1]!, data[i + 2]!) > 60) count++;
    return count;
  }, shot);
};
async function makeManga(page: Page): Promise<string> {
  await addPhotos(page, ["#c03030", "#30a050"]);
  await layout(page, "Circles").click();
  await page.locator("#photo-colors-section > summary").click();
  await page.locator("#anime-part > summary").click();
  await page.locator("#anime-styles").getByRole("button", { name: "Manga", exact: true }).click();
  await expect(note(page)).toContainText("Manga is on 2 photos.", { timeout: 40_000 });
  return designLink(page);
}

test("an anime style comes with the link, is drawn over new photos and those added later, and goes with one Undo", async ({ page }) => {
  test.slow();
  const link = await makeManga(page);
  await expect(page.locator("#share-note")).not.toContainText("anime");
  const friend = await friendWith(link);
  await expect(start(friend)).toBeVisible(DRAWN);
  await expect(friend.locator("#design-waits-note")).toContainText("the anime style Manga");
  await addPhotos(friend, ["#d0a030", "#8020c0", "#2050d0"]);
  await expect(note(friend)).toContainText("Manga is on 3 photos.", { timeout: 40_000 });
  await expect(layout(friend, "Circles")).toBeChecked();
  await expect.poll(() => coloredPixels(friend), { timeout: 15_000 }).toBe(0);
  await undoTitle(friend, "Design from a link");

  await addPhotos(friend, ["#10b0b0"]);
  await expect(note(friend)).toContainText("Manga is on 1 photo.", { timeout: 40_000 });
  await expect.poll(() => coloredPixels(friend), { timeout: 15_000 }).toBe(0);
  await expect(friend.locator("#photo-count")).toHaveText("4 photos");
  await undoTitle(friend, "Add 1 photo");
  await undo(friend).click();
  await expect(friend.locator("#photo-count")).toHaveText("3 photos");
  await undo(friend).click();
  await expect(layout(friend, "Rows")).toBeChecked();
  await expect.poll(() => coloredPixels(friend), { timeout: 15_000 }).toBeGreaterThan(5000);
});

test("for a collage that is there, the design says that it draws, one Undo brings all back, and the same style isn't drawn twice", async ({ page }) => {
  test.slow();
  const link = await makeManga(page), { hash } = new URL(link);
  await sheet(page).getByRole("button", { name: "Close" }).click();
  const friend = await friendWith(new URL("/", link).href);
  await addPhotos(friend, ["#d0a030", "#8020c0"]);
  await friend.evaluate((hash) => (location.hash = hash), hash);
  await expect(friend.locator("#design-text")).toContainText("the anime style Manga");
  await friend.locator("#use-design").click();
  await expect(note(friend)).toContainText("Manga is on 2 photos.", { timeout: 40_000 });
  await expect.poll(() => coloredPixels(friend), { timeout: 15_000 }).toBe(0);
  await undoTitle(friend, "Design from a link");
  await undo(friend).click();
  await expect(layout(friend, "Rows")).toBeChecked();
  await expect.poll(() => coloredPixels(friend), { timeout: 15_000 }).toBeGreaterThan(5000);

  await page.evaluate(() => {
    const shown = ((window as unknown as { shown: number[] }).shown = []) as number[], loader = document.querySelector<HTMLElement>("#anime-loader")!;
    new MutationObserver(() => !loader.hidden && shown.push(1)).observe(loader, { attributes: true });
  });
  await page.evaluate((hash) => (location.hash = hash), hash);
  await page.locator("#use-design").click({ timeout: 30_000 });
  await page.waitForTimeout(2000);
  await undoTitle(page, "Turn into anime"); // It has this design already.
  expect(await page.evaluate(() => (window as unknown as { shown: number[] }).shown)).toEqual([]);
  await expect(loader(page)).toBeHidden();
});
