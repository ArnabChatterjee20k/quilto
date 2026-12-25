import type { Page } from "@playwright/test";

interface Request {
  readonly task?: string;
  readonly part?: unknown;
}

/**
 * Gives every request to what keeps the collage to `change`, which sends it or doesn't. That is a worker, or in WebKit a frame that
 * takes them from a channel of its own. `change` runs in either, so what it notes for the test belongs in `top`.
 */
export async function changeRequests(page: Page, change: (message: Request, send: () => void) => void): Promise<void> {
  const script = `for (const { prototype } of [Worker, MessagePort]) {
    const { postMessage } = prototype;
    prototype.postMessage = function (message, ...others) { (${change})(message ?? {}, () => postMessage.call(this, message, ...others)); };
  }`;
  for (const frame of page.frames()) await frame.evaluate(script);
}
