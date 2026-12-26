import type { Page } from "@playwright/test";

/**
 * Runs `script` at the start of every worker with this name that the page starts from now on, until the returned function is called. The page
 * can have the worker's file in memory already, so changing it on its way would do nothing.
 */
export async function beforeWorker(page: Page, name: "photo-worker" | "picture-worker" | "collage-file-worker" | "photomosaic-worker", script: string): Promise<() => Promise<void>> {
  const setting = [name, script] as const;
  await page.addInitScript(patchWorkers, setting);
  await page.evaluate(patchWorkers, setting);
  return () => page.evaluate(patchWorkers, [name, undefined] as const);
}

declare global {
  interface Window {
    scriptsBefore?: Record<string, string | undefined>;
  }
}

function patchWorkers([name, script]: readonly [string, string | undefined]): void {
  const isPatched = window.scriptsBefore !== undefined;
  const scripts = (window.scriptsBefore ??= {});
  scripts[name] = script;
  if (isPatched) return;
  window.Worker = class extends Worker {
    constructor(url: string | URL, options?: WorkerOptions) {
      const before = scripts[options?.name ?? ""];
      if (before !== undefined) {
        const file = new XMLHttpRequest();
        file.open("GET", url, false); // A constructor can't wait.
        file.send();
        url = URL.createObjectURL(new Blob([before, "\n", file.responseText], { type: "text/javascript" }));
      }
      super(url, options);
    }
  };
}
