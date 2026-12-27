import { loadFrame } from "./collage-frame.ts";
import { laterFrameDrawings } from "./later-frame-drawings.ts";
import { loadPattern } from "./later-patterns.ts";
import { loadStickers } from "./later-stickers.ts";
import type { DrawnLight } from "./light-and-shadow.ts";
import { MissingFont, MissingPart, MissingSticker } from "./picture-problem.ts";
import type { Picture } from "./picture.ts";
import * as scriptLetters from "./script-letters.ts";
import { readFontFiles, useScripts } from "./text-fonts.ts";

/** What a worker can't find by itself. The addresses are of what the page holds. */
export interface PictureParts {
  /** The ones that the texts are drawn with on screen. */
  readonly fontFiles: ReadonlyMap<string, string>;
  /** Unset without a sticker that needs it. */
  readonly stickersUrl: string | undefined;
  /** Unset without a pattern that has drawings. */
  readonly patternsUrl: string | undefined;
  /** Unset without light and shadow. */
  readonly shade: DrawnLight | undefined;
}

/** In a worker, before it draws the picture or the video. What can't be read is a problem to tell, so that nothing is just left out. */
export async function openPictureParts(picture: Picture, { fontFiles, stickersUrl, patternsUrl }: PictureParts): Promise<void> {
  useScripts(scriptLetters);
  await readFontFiles(fontFiles).catch((cause: unknown) => {
    throw new MissingFont("A font can't be read", { cause });
  });
  await loadStickers(picture.stickers, stickersUrl).catch((cause: unknown) => {
    throw new MissingSticker("A sticker can't be read", { cause });
  });
  await loadPattern(picture.collage.patternOnTop, patternsUrl).catch((cause: unknown) => {
    throw new MissingPart("The pattern can't be read", { cause });
  });
  await loadFrame(picture.frame, async () => laterFrameDrawings);
}
