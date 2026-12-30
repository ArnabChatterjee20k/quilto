/**
 * Opens the built site as if it were at its address, and checks what it counts, and that nothing waits for that: node test/counting.ts [folder]
 * The service that counts is played by this script: at first it never answers, then it fails. Nothing is sent to the real one.
 */
import { resolve } from "node:path";
import { chromium } from "@playwright/test";
import { preview } from "vite";
import { generatePhotos } from "../e2e/generated-photos.ts";

const SITE = "https://arnabchatterjee20k.github.io";
const server = await preview({ appType: "mpa", base: "/quilto/", build: { outDir: resolve(process.argv[2] ?? "dist") }, preview: { port: 0 }, logLevel: "warn" });
const local = new URL(server.resolvedUrls!.local[0]!).origin;
const browser = await chromium.launch();
const problems: string[] = [];
const expectThat = (isSo: boolean, what: string) => void (isSo || problems.push(what));

interface Counted { readonly name: string; readonly url: string; readonly referrer?: string; readonly props?: readonly string[]; readonly engagementTime?: number }
/** A visit in which the person doesn't look like a test. */
async function visit(service: "silent" | "failing" | "answering", more: { readonly asksNotTo?: boolean; readonly onlyLooks?: boolean } = {}) {
  const context = await browser.newContext({ viewport: { width: 1200, height: 800 }, serviceWorkers: "block" });
  await context.addInitScript((asksNotTo) => {
    Object.defineProperty(navigator, "webdriver", { get: () => false });
    if (asksNotTo) Object.defineProperty(navigator, "globalPrivacyControl", { get: () => true });
  }, more.asksNotTo);
  const counted: Counted[] = [];
  await context.route(`${SITE}/**`, async (route) => {
    const { pathname, search } = new URL(route.request().url());
    await route.fulfill({ response: await route.fetch({ url: local + pathname + search }) });
  });
  await context.route("https://sgp.cloud.appwrite.io/**", async (route) => {
    counted.push(route.request().postDataJSON() as Counted);
    if (service === "failing") await route.abort();
    if (service === "answering") await route.fulfill({ status: 204, headers: { "access-control-allow-origin": SITE } });
  });
  const page = await context.newPage();
  page.on("pageerror", (error) => problems.push(`${service}: error in the page: ${error.message}`));
  page.on("console", (message) => message.type() === "error" && !/net::ERR|Failed to load/.test(message.text()) && problems.push(`${service}: ${message.text()}`));
  await page.goto(`${SITE}/quilto/?utm_source=reel&secret=1`, { referer: "https://www.instagram.com/some?user=1" });
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, ["#c04030", "#3060c0", "#30a060"].map((color, i) => ({ name: `secret ${i}.jpg`, width: 1200, height: 900, color }))));
  await page.locator("#photo-count", { hasText: "3 photos" }).waitFor(); // Not what is said about it, which other news can replace.
  const until = async (name: string) => {
    for (const end = Date.now() + 8000; Date.now() < end; await page.waitForTimeout(100)) if (counted.some((one) => one.name === name)) return;
  };
  const begun = Date.now();
  if (more.onlyLooks) {
    await page.locator("#background-section > summary, aside > details:has(#background-choices) > summary").first().click();
    await page.locator("#text-section > summary").click();
  }
  await page.locator("#export").click();
  if (more.onlyLooks) {
    await until("export_opened");
    await page.waitForTimeout(500);
    return { context, page, counted, until, exportMs: 0 };
  }
  const [download] = await Promise.all([page.waitForEvent("download"), page.locator("#save-picture").click()]);
  expectThat(await download.failure() === null, `${service}: the picture isn't saved`);
  return { context, page, counted, until, exportMs: Date.now() - begun };
}

try {
  const [silent, failing, answering, asksNotTo, onlyLooks] = await Promise.all([visit("silent"), visit("failing"), visit("answering"), visit("answering", { asksNotTo: true }), visit("answering", { onlyLooks: true })]);
  for (const { counted, until } of [silent, failing, answering]) {
    for (const name of ["photos_added", "export_completed"]) await until(name);
    expectThat(counted.map(({ name }) => name).sort().join() === "export_completed,export_opened,pageview,photos_added", `it counts ${JSON.stringify(counted.map(({ name }) => name))}`);
    const [visited, exported] = ["pageview", "export_completed"].map((wanted) => counted.find(({ name }) => name === wanted)); // On a slow device, their order can be another one.
    expectThat(visited?.url === `${SITE}/quilto/?utm_source=reel` && visited.referrer?.startsWith("https://www.instagram.com/") === true && !visited.referrer.includes("?"), `the visit is ${JSON.stringify(visited)}`);
    expectThat(exported?.props !== undefined && exported.props.length % 2 === 0 && exported.props.length <= 32 && exported.props.includes("combination"), `the export is ${JSON.stringify(exported)}`);
    expectThat(!JSON.stringify(counted).includes("secret"), "a name or a part of the address is sent");
  }
  await answering.page.evaluate(() => {
    Object.defineProperty(document, "hidden", { get: () => true, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await answering.until("engagement_time");
  expectThat((answering.counted.at(-1)?.engagementTime ?? 0) > 0, "it doesn't count how long the page was looked at");
  // Who has saved something doesn't count as one who left without.
  const leftWithout = ({ counted }: { readonly counted: readonly Counted[] }) => counted.find(({ name }) => name === "left_without_export");
  // What a page sends while it really goes does arrive, but Playwright no longer sees it.
  await Promise.all([answering, onlyLooks].map(({ page }) => page.evaluate(() => dispatchEvent(new PageTransitionEvent("pagehide")))));
  await onlyLooks.until("left_without_export");
  expectThat(leftWithout(answering) === undefined, "it says that somebody left without an export who made one");
  expectThat(leftWithout(onlyLooks)?.props?.join().startsWith("reached,export opened,photos,3,stayed") === true, `about who left without an export it says ${JSON.stringify(onlyLooks.counted.at(-1))}`);
  const hints = leftWithout(onlyLooks)?.props?.join() ?? "";
  expectThat(hints.includes("last used,background > text > export,trouble,none,undone,never,loading,"), `as hints why somebody left it says ${hints}`);
  await asksNotTo.page.waitForTimeout(3000);
  expectThat(asksNotTo.counted.length === 0, "it counts somebody who asks not to be tracked");
  console.log(`Exports took ${silent.exportMs} ms with a service that never answers, ${failing.exportMs} with a failing one, ${answering.exportMs} with one that answers and ${asksNotTo.exportMs} without counting`);
  console.log(JSON.stringify(answering.counted, undefined, 1));
} catch (error) {
  problems.push(String(error));
} finally {
  await browser.close();
  await server.close();
}
if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exitCode = 1;
}
