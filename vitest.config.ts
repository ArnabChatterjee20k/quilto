import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { include: ["{packages,apps}/*/test/**/*.test.ts"], maxWorkers: 2, testTimeout: 15_000 },
});
