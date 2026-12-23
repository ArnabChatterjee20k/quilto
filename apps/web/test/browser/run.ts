// Draws pictures for saving in Chromium, and checks them against the preview and the saved files.
// Usage: npm run check:pictures -w @quilto/web
import { readFile } from "node:fs/promises";
import { chromium } from "@playwright/test";
import { createServer } from "vite";
import type { PictureChoices } from "../../src/picture.ts";

const server = await createServer({ root: `${import.meta.dirname}/../..`, logLevel: "error", server: { host: "127.0.0.1", port: 0 } });
await server.listen();
const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });
try {
  const page = await browser.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.goto(`${server.resolvedUrls!.local[0]}test/browser/index.html`);
  await page.waitForFunction(() => "compareSaved" in window);
  const results = await page.evaluate(() => window.runChecks());
  for (const choices of [{ format: "png", scale: 1 }, { format: "jpeg", scale: 2 }, { format: "png", scale: 0.5 }] satisfies PictureChoices[]) {
    const [download, outcome] = await Promise.all([page.waitForEvent("download"), page.evaluate((chosen) => window.save(chosen), choices)]);
    const base64 = (await readFile(await download.path())).toString("base64");
    const problem = outcome === "saved" ? await page.evaluate(([file, chosen]) => window.compareSaved(file, chosen), [base64, choices] as const) : JSON.stringify(outcome);
    results.push({ name: `saves ${download.suggestedFilename()} at ${choices.scale} with the drawn pixels`, problem });
  }
  results.push({ name: "the page has no errors", problem: errors.join("\n") });
  for (const { name, problem } of results) console.log(problem ? `FAIL ${name}\n     ${problem}` : `ok   ${name}`);
  if (results.some(({ problem }) => problem)) process.exitCode = 1;
} finally {
  await browser.close();
  await server.close();
}
