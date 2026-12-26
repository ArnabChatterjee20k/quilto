import { needsDrawings } from "@quilto/renderer";
import { captionsAsText } from "./captions.ts";
import { frameAsText } from "./collage-frame.ts";
import { loadPattern } from "./later-patterns.ts";
import { loadShade } from "./later-shades.ts";
import { needsLaterStickers } from "./later-stickers.ts";
import { drawnLight } from "./light-and-shadow.ts";
import type { PictureParts } from "./opened-parts.ts";
import { fontPart, laterStickers, patternDrawings } from "./parts.ts";
import { MissingFont, MissingSticker } from "./picture-problem.ts";
import type { Picture } from "./picture.ts";
import { wordsOnStickers } from "./sticker-drawing.ts";
import { loadedFontFiles } from "./text-fonts.ts";

/** Reads on the page what a worker needs to draw this picture, for a file or a video. */
export async function readPictureParts(picture: Picture): Promise<PictureParts> {
  const { light, collage: { patternOnTop } } = picture;
  const fonts = loadedFontFiles([...picture.texts, ...captionsAsText(picture), ...frameAsText(picture.frame), ...wordsOnStickers(picture.stickers)]);
  const readingFonts = Promise.all(fonts.map(async (name) => [name, await fontPart(name).load()] as const)).catch((cause: unknown) => {
    throw new MissingFont("A font can't be read", { cause });
  });
  const readingStickers = needsLaterStickers(picture.stickers) ? laterStickers.load().catch((cause: unknown) => {
    throw new MissingSticker("The stickers can't be read", { cause });
  }) : undefined;
  const drawingShade = light ? loadShade(light.kind).then((sheet) => drawnLight(light, sheet)) : undefined;
  // The page needs them too, where it draws for the worker.
  const readingPattern = patternOnTop && needsDrawings(patternOnTop) ? patternDrawings.load().then((address) => loadPattern(patternOnTop, address).then(() => address)) : undefined;
  const [fontFiles, stickersUrl, patternsUrl, shade] = await Promise.all([readingFonts, readingStickers, readingPattern, drawingShade]);
  return { fontFiles: new Map(fontFiles), stickersUrl, patternsUrl, shade };
}
