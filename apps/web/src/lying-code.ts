import { holdsPhoto, takeLyingCode } from "@quilto/engine";
import type { CollageSticker } from "@quilto/engine";
import type { CollageChoices } from "./collage-choices.ts";
import { createLaterFile } from "./later-file.ts";
import type { LaterState } from "./later-file.ts";
import { pagesOf } from "./pages.ts";

type Lying = typeof import("./lying.ts");

const file = createLaterFile(() => import("./lying.ts"));
export const tryLyingNow = file.tryNow;
let arrived: Lying | undefined;
let isAsked = false;
let tellState: (state: LaterState) => void = () => {};
/** `tell` says when it takes long or can't be loaded. */
export function listenForLying(tell: typeof tellState): void {
  tellState = tell;
}

/** What places photos on a surface, and the small things there. Undefined until somebody asked for it and it came. */
export const lying = () => arrived;

/** Resolves once it is there. It is asked for until then. */
export function askForLying(): Promise<unknown> {
  if (!isAsked) file.load(Promise.resolve(), (state) => tellState(state));
  isAsked = true;
  return file.ready.then((code) => takeLyingCode(arrived = code));
}

/** Of one that didn't come with the preset, or got another color, the place tells. */
export const canBelongToPhoto = (sticker: CollageSticker) => (sticker.fromPreset || sticker.findsPlace) === true && holdsPhoto(sticker);

export const hasPrints = ({ layout }: Pick<CollageChoices, "layout">) => layout.kind === "scatter" && layout.prints !== undefined;

/** Whether one of its pages would be wrong without it. */
export const needsLying = (choices: CollageChoices) =>
  pagesOf(choices).some((page) => hasPrints(page) || page.stickers.some((sticker) => sticker.fromPreset || canBelongToPhoto(sticker)));
