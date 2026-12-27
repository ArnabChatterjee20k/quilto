import { createLaterFile } from "./later-file.ts";
import type { LaterState } from "./later-file.ts";

const file = createLaterFile(() => import("./tools.ts"));
/** What `tools.ts` has. It is there before a collage with several pages is. */
export const { code: tools, ready: toolsReady, tryNow: tryToolsNow, later: laterTool } = file;

let isAskedFor = false;
/** Whether it can be used. */
export let areToolsReady = false;
void toolsReady.then(() => (areToolsReady = true));
/** At once when photos are added or a kept collage has several pages, else after Export and All photos. */
export function askForTools(tell: (state: LaterState) => void): Promise<unknown> {
  if (!isAskedFor) file.load(Promise.resolve(), tell);
  isAskedFor = true;
  return toolsReady;
}
