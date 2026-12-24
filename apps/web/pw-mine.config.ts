import { defineConfig } from "@playwright/test";

const port = 4397;

export default defineConfig({
  testDir: "e2e",
  workers: 1,
  // Still one at a time, but lets --shard split a file.
  fullyParallel: true,
  timeout: 20_000,
  forbidOnly: Boolean(process.env.CI),
  use: {
    actionTimeout: 5_000,
    baseURL: `http://localhost:${port}`,
    viewport: { width: 1200, height: 800 },
    launchOptions: { args: ["--enable-unsafe-swiftshader"] },
  },
  // The built app, so the worker is tested the way it ships.
  webServer: {
    command: `vite build --outDir dist-mine --logLevel warn && vite preview --outDir dist-mine --port ${port} --strictPort`,
    port,
    reuseExistingServer: false,
  },
});
