import type { BrowserContext } from "@playwright/test";

/**
 * For `test.afterEach`. A test can be over while it still changes the answer to a request, such as for a worker. Playwright then throws the
 * answer away, and the test would fail for that (#987). From this call on, that is ignored. Nobody waits for the rest of `unrouteAll`, because it
 * can wait without end for a worker that was stopped.
 */
export function dropLateAnswers({ context }: { readonly context: BrowserContext }): void {
  for (const each of [...context.pages(), context]) void each.unrouteAll({ behavior: "ignoreErrors" }).catch(() => {});
}
