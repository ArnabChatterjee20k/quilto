import { defineConfig } from "vitest/config";

// The limit only ends a test that hangs: a busy machine makes every test slow. Tests of speed measure processor time (packages/engine/test/timing.ts).
export default defineConfig({
  test: { include: ["{packages,apps}/*/test/**/*.test.ts"], maxWorkers: 2, testTimeout: 60_000, setupFiles: "packages/engine/test/with-lying.ts" },
});
