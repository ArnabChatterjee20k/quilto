import { createLaterFile } from "./later-file.ts";

/** Export, All photos and sorting out. They come right after the start. */
export const { code: sections, ready: sectionsReady, tryNow: trySectionsNow, load: loadSections, later } = createLaterFile(() => import("./sections.ts"));
