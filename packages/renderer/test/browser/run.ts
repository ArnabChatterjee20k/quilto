// Draws with the real renderer in Chromium and checks the pixels.
// Usage: npm run check:pixels -w @quilto/renderer [-- /absolute/path/screenshot.png]
import { chromium } from "playwright";
import type { LaunchOptions, Page } from "playwright";
import { createServer } from "vite";
import type { CheckResult, Measurement } from "./page.ts";

/** Mesa's software driver keeps only 16 bits of what a shader doesn't declare as highp, and phones may do that too. Chromium's own always keeps 32, which once hid black photos (#1140). */
const WITH_16_BITS: LaunchOptions = { args: ["--use-angle=gl-egl", "--ignore-gpu-blocklist"], ignoreDefaultArgs: ["--disable-gpu"] };

const server = await createServer({
  root: import.meta.dirname, configFile: false, logLevel: "error",
  cacheDir: `${import.meta.dirname}/../../node_modules/.vite`,
  server: { host: "127.0.0.1", port: 0, fs: { allow: [`${import.meta.dirname}/../../../..`] } },
});
await server.listen();

async function check(options: LaunchOptions, measureMore: (page: Page) => Promise<void> = async () => {}): Promise<void> {
  const browser = await chromium.launch(options);
  try {
    const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
    const problems: string[] = [];
    page.on("console", (message) => {
      if (["warning", "error"].includes(message.type())) problems.push(message.text());
    });
    page.on("pageerror", (error) => problems.push(String(error)));
    await page.goto(server.resolvedUrls!.local[0]!);
    await page.waitForFunction(() => "runChecks" in window);
    const driver = await page.evaluate(() => {
      const gl = document.createElement("canvas").getContext("webgl2")!;
      return String(gl.getParameter(gl.getExtension("WEBGL_debug_renderer_info")!.UNMASKED_RENDERER_WEBGL));
    });
    console.log(`\n${driver}`);
    if (options === WITH_16_BITS && !driver.includes("llvmpipe")) throw new Error("This isn't Mesa's software driver, so nothing is checked with 16 bits");

    const results = await page.evaluate(() => (window as unknown as { runChecks(): Promise<CheckResult[]> }).runChecks());
    results.push({ name: "the browser logs no warnings or errors", problem: problems.join("\n") });
    for (const { name, problem } of results) console.log(problem ? `FAIL ${name}\n     ${problem}` : `ok   ${name}`);
    await measureMore(page);
    const failed = results.filter(({ problem }) => problem).length;
    console.log(failed ? `${failed} of ${results.length} checks failed` : `all ${results.length} checks passed`);
    if (failed) process.exitCode = 1;
  } finally {
    await browser.close();
  }
}

try {
  await check({}, async (page) => {
    console.log((await page.evaluate(() => (window as unknown as { sharpness: string[] }).sharpness)).join("\n"));

    for (const count of [1000, 5000]) {
      const measurement = await page.evaluate(
        (photos) => (window as unknown as { measure(photos: number): Promise<Measurement> }).measure(photos), count);
      console.log(JSON.stringify(measurement));
    }
    console.log(JSON.stringify(await page.evaluate(() => (window as unknown as { measureCopies(): Promise<unknown> }).measureCopies())));
    const screenshot = process.argv[2];
    if (screenshot) {
      await page.evaluate(() => (window as unknown as { showSample(): Promise<void> }).showSample());
      await page.screenshot({ path: screenshot });
    }
  });
  if (process.platform === "linux") await check(WITH_16_BITS);
} finally {
  await server.close();
}
