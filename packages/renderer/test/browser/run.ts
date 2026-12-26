// Draws with the real renderer in Chromium and checks the pixels.
// Usage: npm run check:pixels -w @quilto/renderer [-- /absolute/path/screenshot.png]
import { chromium } from "playwright";
import { createServer } from "vite";
import type { CheckResult, Measurement } from "./page.ts";

const server = await createServer({
  root: import.meta.dirname, configFile: false, logLevel: "error",
  cacheDir: `${import.meta.dirname}/../../node_modules/.vite`,
  server: { host: "127.0.0.1", port: 0, fs: { allow: [`${import.meta.dirname}/../../../..`] } },
});
await server.listen();
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
  const problems: string[] = [];
  page.on("console", (message) => {
    if (["warning", "error"].includes(message.type())) problems.push(message.text());
  });
  page.on("pageerror", (error) => problems.push(String(error)));
  await page.goto(server.resolvedUrls!.local[0]!);
  await page.waitForFunction(() => "runChecks" in window);

  const results = await page.evaluate(() => (window as unknown as { runChecks(): Promise<CheckResult[]> }).runChecks());
  results.push({ name: "the browser logs no warnings or errors", problem: problems.join("\n") });
  for (const { name, problem } of results) console.log(problem ? `FAIL ${name}\n     ${problem}` : `ok   ${name}`);

  await browser.close(); await server.close(); process.exit(0);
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
  const failed = results.filter(({ problem }) => problem).length;
  console.log(failed ? `${failed} of ${results.length} checks failed` : `all ${results.length} checks passed`);
  if (failed) process.exitCode = 1;
} finally {
  await browser.close();
  await server.close();
}
