import { drawPicture, whenSilent } from "./picture-drawing.ts";
import type { PictureSettings } from "../../../crates/imaging/web/picture-encoder.ts";
import { startEncoding } from "./picture-encoding.ts";
import type { PictureEncoding } from "./picture-encoding.ts";
import { openPictureFile } from "./picture-file.ts";
import { MissingFont, MissingPart, MissingSticker, problemOf } from "./picture-problem.ts";
import type { PictureProblem } from "./picture-problem.ts";
import { openTilesOnPage } from "./page-tiles.ts";
import { hasWebGL } from "./picture-tiles.ts";
import type { OpenTiles } from "./picture-tiles.ts";
import { chosenIn, pictureSize } from "./picture.ts";
import { loadPattern } from "./later-patterns.ts";
import { mostPhotosAtOnce, savingMemory } from "./saving-memory.ts";
import type { SavingMemory } from "./saving-memory.ts";
import { tryReadingSmaller } from "./smaller-decoding.ts";
import { loadFrame } from "./collage-frame.ts";
import { laterFrameDrawings } from "./later-frame-drawings.ts";
import { loadStickers } from "./later-stickers.ts";
import { shadeRows } from "./light-and-shadow.ts";
import type { DrawnLight } from "./light-and-shadow.ts";
import { readFontFiles } from "./text-fonts.ts";
import type { Picture, PictureChoices } from "./picture.ts";

export interface PictureRequest extends PictureChoices {
  readonly picture: Picture;
  readonly dpi: number;
  readonly memory: keyof typeof savingMemory;
  /** The ones that the texts are drawn with on screen. */
  readonly fontFiles: ReadonlyMap<string, string>;
  /** Addresses of what the page holds, like those of the fonts. */
  readonly encoderUrl: string;
  readonly adjustingWorkerUrl: string | undefined;
  readonly encodingWorkerUrl: string | undefined;
  /** Unset without a sticker that needs it. */
  readonly stickersUrl: string | undefined;
  /** Unset without light and shadow. */
  readonly shade: DrawnLight | undefined;
  /** Unset without a pattern that has drawings. */
  readonly patternsUrl: string | undefined;
  /** The file on disk that has to go if this worker is stopped. */
  readonly fileName: string;
}

export type PictureNews =
  /** 0 to 1. */
  | { readonly progress: number }
  /** Complete. Without a `file`, it is on disk. */
  | { readonly file: Blob | undefined }
  | { readonly problem: PictureProblem }
  /** The place of a photo whose file doesn't answer any more, as in `chosenIn`. */
  | { readonly silentAt: number }
  /** This worker has no WebGL2. The page draws the tiles that are asked for here. */
  | { readonly tilesPort: MessagePort };

const tell = (news: PictureNews, transfer: Transferable[] = []) => postMessage(news, { transfer });

const openTilesElsewhere: OpenTiles = (request) => {
  const { port1, port2 } = new MessageChannel();
  tell({ tilesPort: port2 }, [port2]);
  return openTilesOnPage(port1, request);
};

/** Each worker saves one picture, so all its memory goes away with it. */
addEventListener("message", async ({ data }: MessageEvent<PictureRequest>) => {
  whenSilent((file) => {
    const silentAt = chosenIn(data.picture).indexOf(file);
    if (silentAt >= 0) tell({ silentAt });
  });
  try {
    tell({ file: await writePicture(data) });
  } catch (error) {
    console.warn("The picture was not saved:", error);
    tell({ problem: problemOf(error) });
  }
}, { once: true });

async function limitsFor(memory: PictureRequest["memory"]): Promise<SavingMemory> {
  const limits = savingMemory[memory];
  return memory === "little" ? { ...limits, mostDecodedPhotos: Math.min(limits.mostDecodedPhotos, mostPhotosAtOnce(await tryReadingSmaller())) } : limits;
}

async function writePicture({ picture, format, scale, dpi, fileName, fontFiles, memory, encoderUrl, adjustingWorkerUrl, encodingWorkerUrl, stickersUrl, patternsUrl, shade }: PictureRequest): Promise<Blob | undefined> {
  const size = pictureSize(picture.collage, scale);
  const module = await WebAssembly.compile(await (await fetch(encoderUrl)).arrayBuffer());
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
  tell({ progress: 0 }); // All files are there. What goes wrong from here on is not for lack of one.
  // JPEG can't be see-through: a clear background comes out white.
  const settings: PictureSettings = format === "png" ? { ...size, dpi, format } : { ...size, dpi, format, quality: 92, background: 0xffffff };
  const limits = await limitsFor(memory);
  const file = await openPictureFile(fileName);
  let encoding: PictureEncoding | undefined;
  try {
    encoding = await startEncoding(module, settings, (bytes) => file.write(bytes), encodingWorkerUrl, limits.mostWaitingBytes);
    const { write, finish } = encoding;
    let top = 0;
    await drawPicture(picture, size, (rgba) => {
      if (shade) shadeRows(rgba, size, top, shade);
      top += rgba.length / 4 / size.width;
      return write(rgba);
    }, (progress) => tell({ progress }), limits, hasWebGL() ? undefined : openTilesElsewhere, adjustingWorkerUrl);
    await finish();
    return await file.finish(`image/${format}`);
  } catch (error) {
    await file.discard();
    throw error;
  } finally {
    encoding?.dispose();
  }
}
