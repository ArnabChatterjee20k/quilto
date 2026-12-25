import type { CollageText } from "@quilto/engine";
import type { lookWhereItLands } from "./unreadable-texts.ts";

type Look = Parameters<typeof lookWhereItLands>[0];

/**
 * Texts that are where the app put them, with the text that their look comes from, if there was one. Undo brings back the same
 * objects, so it also brings back whether somebody had moved them. In a kept collage all count as put there by a person.
 */
const unmoved = new WeakMap<CollageText, { readonly lookFrom: Look | undefined }>();

export function noteUnmoved(text: CollageText, lookFrom: Look | undefined): void {
  unmoved.set(text, { lookFrom });
}

/** After a change that isn't about its place. Returns `after`. */
export function asUnmovedAs(before: CollageText, after: CollageText): CollageText {
  const known = unmoved.get(before);
  if (known) unmoved.set(after, known);
  return after;
}

export const unmovedText = (text: CollageText) => unmoved.get(text);
