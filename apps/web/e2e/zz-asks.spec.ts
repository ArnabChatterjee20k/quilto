import { test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";

const soon = <T>(what: Promise<T>, ms = 6000) => Promise.race([what, new Promise<string>((done) => setTimeout(() => done("NOTHING"), ms))]).catch((error: Error) => `ERROR ${error.message.split("\n")[0]}`);

async function watch(page: Page, name: string) {
  const start = Date.now();
  const say = (what: string) => console.log(`ASKS ${name} ${Date.now() - start} ${what}`);
  page.on("load", () => say("load")).on("console", (m) => m.text().startsWith("PAGE") && say(m.text())).on("pageerror", (e) => say(`pageerror ${e.message}`));
  page.on("dialog", (dialog) => {
    say(`dialog ${dialog.type()}`);
    void soon(dialog.dismiss()).then((how) => say(`dismissed ${how}`));
  });
  await page.addInitScript(() => addEventListener("beforeunload", (event) => {
    const active = navigator.userActivation?.hasBeenActive;
    setTimeout(() => console.log("PAGE later prevented", event.defaultPrevented, "active", active));
    console.log("PAGE beforeunload, active", active);
  }));
  return say;
}

async function leave(page: Page, say: (what: string) => void, how: string) {
  say(`--- ${how}`);
  if (how === "location.reload") say(`asked for ${await soon(page.evaluate(() => void setTimeout(() => location.reload())))}`);
  if (how === "location.href") say(`asked for ${await soon(page.evaluate(() => void setTimeout(() => (location.href = "/?elsewhere"))))}`);
  if (how === "page.reload") say(`reload ${(await soon(page.reload({ timeout: 5000 }))) ? "ended" : ""}`);
  if (how === "page.close") say(`close ${await soon(page.close({ runBeforeUnload: true }))}`);
  await new Promise((done) => setTimeout(done, 2500));
  say(`answers ${await soon(page.evaluate(() => document.title))}`);
}

const ways = ["location.reload", "location.href", "page.reload"];
for (const stays of [0, 1, 2]) for (const last of ways) {
  test(`plain after ${stays} stays ${last}`, async ({ page }) => {
    const say = await watch(page, `plain/${stays}/${last}`);
    await page.route("**/*", (route) => route.fulfill({ contentType: "text/html", body: `<title>plain</title><h1>Hello</h1><script>const ask = (e) => e.preventDefault(); addEventListener("beforeunload", ask)</script>` }));
    await page.goto("/plain");
    await page.locator("h1").click();
    for (let i = 0; i < stays; i++) await leave(page, say, "location.reload");
    await page.evaluate("removeEventListener('beforeunload', ask)");
    await leave(page, say, `${last}`);
  });
  test(`quilto after ${stays} stays ${last}`, async ({ page }) => {
    const say = await watch(page, `quilto/${stays}/${last}`);
    let letGo = () => {};
    const isLetGo = new Promise<void>((done) => (letGo = done));
    await page.route(/photo-worker/, async (route) => { await isLetGo; await route.continue(); });
    await page.goto("/");
    await page.getByRole("heading", { name: "Make a collage from your photos" }).click();
    await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, [{ name: "a.jpg", width: 600, height: 400, color: "#c03030" }]));
    await page.waitForTimeout(1000);
    for (let i = 0; i < stays; i++) await leave(page, say, "location.reload");
    letGo();
    await page.waitForTimeout(3000);
    await page.locator("#new-collage").click().catch(() => say("no new"));
    await page.waitForTimeout(1500);
    say(`empty ${await page.locator("#empty").isVisible()} asks by hand ${await page.evaluate(() => !dispatchEvent(new Event("beforeunload", { cancelable: true })))}`);
    await leave(page, say, `${last}`);
  });
}
