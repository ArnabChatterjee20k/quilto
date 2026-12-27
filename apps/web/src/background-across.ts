import type { Collage, PageAmong } from "@quilto/engine";
import type { CollageChoices } from "./collage-choices.ts";

/** Which part of the background is behind this page, when one goes on across all of them. */
export function pageAmongOf({ isBackgroundAcross, pages, pageAmong }: CollageChoices): PageAmong | undefined {
  if (!isBackgroundAcross) return undefined;
  return pages ? { index: pages.before.length, count: pages.before.length + 1 + pages.after.length } : pageAmong;
}

/** Whether it can be told from one that begins again on each page. */
export const showsAcross = ({ background, patternOnTop }: Pick<Collage, "background"> & { readonly patternOnTop?: unknown }): boolean =>
  Boolean(patternOnTop) || ("kind" in background && background.kind !== "solid" && background.kind !== "transparent");
