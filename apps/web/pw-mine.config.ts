import { defineConfig, firefox, webkit } from "@playwright/test";
import { fitTestsTo } from "./e2e/other-browsers.ts";
import { HAD_COLLAGE } from "./src/first-collage.ts";

const port = 4473;
/** "firefox" or "webkit" instead of Chromium. GitHub's workflow "Other browsers" sets it. */
const { QUILTO_BROWSER } = process.env as { QUILTO_BROWSER?: "firefox" | "webkit" };
if (QUILTO_BROWSER) fitTestsTo({ firefox, webkit }[QUILTO_BROWSER]);

const config = defineConfig({
  testDir: "e2e",
  // CI runs two at a time, except the tests with the tag @alone, which measure how long something takes.
  workers: 1,
  // Lets --shard and several workers split a file.
  fullyParallel: true,
  // On a Mac of GitHub, Firefox draws without a graphics card and needs a few times as long.
  timeout: QUILTO_BROWSER ? 60_000 : 20_000,
  expect: { timeout: QUILTO_BROWSER ? 15_000 : 5_000 },
  reporter: "list", // In CI too, so that its log says how long each test takes.
  forbidOnly: Boolean(process.env.CI),
  use: {
    actionTimeout: QUILTO_BROWSER ? 15_000 : 5_000,
    baseURL: `http://localhost:${port}`,
    // As for somebody who has made a collage before, so that all presets are there at once.
    storageState: { cookies: [], origins: [{ origin: `http://localhost:${port}`, localStorage: [{ name: HAD_COLLAGE, value: "yes" }] }] },
    viewport: { width: 1200, height: 800 },
    ...(QUILTO_BROWSER ? { browserName: QUILTO_BROWSER, screenshot: "only-on-failure" } : { launchOptions: { args: ["--enable-unsafe-swiftshader"] } }),
  },
  // The built app, so the worker is tested the way it ships.
  webServer: {
    command: `vite build --outDir dist-mine --logLevel warn && vite preview --outDir dist-mine --port ${port} --strictPort`,
    port,
    reuseExistingServer: false,
  },
});
config.expect = { timeout: 30_000 }; config.timeout = 120_000; config.workers = 1; config.use.actionTimeout = 60_000; config.retries = 0; export default config;
