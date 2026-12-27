import { holdsPhoto, takeLyingCode } from "@quilto/engine";
import type { CollageSticker } from "@quilto/engine";
import type { CollageChoices } from "./collage-choices.ts";
import { createLaterCode } from "./later-code.ts";
import { pagesOf } from "./pages.ts";

type Lying = typeof import("./lying.ts");

/** Without an answer, the next one who needs it asks anew. */
const STALLED_AFTER_MS = 15_000;
/** What nobody waits for isn't asked for again before. */
const NEXT_TRY_AFTER_MS = 5000;

const importCode = createLaterCode(() => import("./lying.ts"));
let arrived: Lying | undefined;
let underway: Promise<Lying> | undefined;
let failedAt = -Infinity;

/** What places photos on a surface, and the small things there. Undefined until `loadLying` is done. */
export const lying = () => arrived;

/** Fails when it can't be loaded. The next call tries again. */
export function loadLying(): Promise<Lying> {
  return arrived ? Promise.resolve(arrived) : underway ??= new Promise<Lying>((resolve, reject) => {
    setTimeout(() => reject(new Error("The connection stalled")), STALLED_AFTER_MS);
    importCode().then((code) => {
      takeLyingCode(code);
      resolve(arrived = code);
    }).catch(reject);
  }).catch((error: unknown) => {
    failedAt = performance.now();
    throw error;
  }).finally(() => (underway = undefined));
}

/** For what can be shown without it for a while. `then` runs once it is there. */
export function askForLying(then: () => void): void {
  if (performance.now() - failedAt > NEXT_TRY_AFTER_MS) loadLying().then(then, () => undefined);
}

/** Of one that didn't come with the preset, or got another color, the place tells. */
export const canBelongToPhoto = (sticker: CollageSticker) => (sticker.fromPreset || sticker.findsPlace) === true && holdsPhoto(sticker);

export const hasPrints = ({ layout }: Pick<CollageChoices, "layout">) => layout.kind === "scatter" && layout.prints !== undefined;

/** Whether one of its pages would be wrong without it. */
export const needsLying = (choices: CollageChoices) =>
  pagesOf(choices).some((page) => hasPrints(page) || page.stickers.some((sticker) => sticker.fromPreset || canBelongToPhoto(sticker)));
