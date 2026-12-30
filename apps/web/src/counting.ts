import type { CollageChoices } from "./collage-choices.ts";
import { isDesignLink } from "./design-address.ts";

/** How a finished export left Quilto. */
export interface FinishedExport {
  readonly format: "png" | "jpeg" | "pdf" | "video" | "collage file";
  readonly way: "saved" | "shared";
  readonly pages: number;
  readonly video?: { readonly look: string; readonly seconds: number } | undefined;
}

/**
 * The website counts visits, and what is chosen in exports. The desktop app is built without a base (see `website` in `vite.config.ts`), and
 * then nothing of this is in it.
 */
const isWebsite = import.meta.env.BASE_URL !== "/";

/** When the browser has nothing else to do. Nobody waits for it, and a failure is nobody's concern. */
function whenIdle(send: (events: typeof import("./usage-events.ts")) => void): void {
  const load = () => void import("./usage-events.ts").then(send).catch(() => {});
  if (typeof requestIdleCallback === "function") requestIdleCallback(load, { timeout: 4000 });
  else setTimeout(load, 1500);
}

export function countVisit(): void {
  if (!isWebsite) return;
  const isFromLink = isDesignLink(location.hash); // It is gone once the design is open.
  const count = () => whenIdle(({ visited }) => visited(isFromLink));
  if (document.readyState === "complete") count();
  else addEventListener("load", count, { once: true });
}
/** Photos of this visit, or those of a collage that was kept. Only the first time is sent. */
export function countPhotos(count: number, isComingBack: boolean): void {
  if (isWebsite && count > 0) whenIdle(({ gotPhotos }) => gotPhotos(count, isComingBack));
}
export function countExport(finished: FinishedExport, choices: CollageChoices): void {
  if (isWebsite) whenIdle(({ exported }) => exported(finished, choices));
}
/** `problem` is only its kind. What the browser says about it can have names of files. */
export function countFailedExport(format: FinishedExport["format"], problem: string): void {
  if (isWebsite) whenIdle(({ exportFailed }) => exportFailed(format, problem));
}
export function countCopiedLink(choices: CollageChoices): void {
  if (isWebsite) whenIdle(({ linkCopied }) => linkCopied(choices));
}
