import { stage } from "./stage-log.ts";
import { PictureEncoder } from "../../../crates/imaging/web/picture-encoder.ts";
import imagingUrl from "../../../crates/imaging/web/quilto_imaging.wasm?url";
import { drawPicture } from "./picture-drawing.ts";
import { openPictureFile } from "./picture-file.ts";
import { MissingFont, MissingSticker, problemOf } from "./picture-problem.ts";
import type { PictureProblem } from "./picture-problem.ts";
import { openTilesOnPage } from "./page-tiles.ts";
import { hasWebGL } from "./picture-tiles.ts";
import type { OpenTiles } from "./picture-tiles.ts";
import { pictureSize } from "./picture.ts";
import { savingMemory } from "./saving-memory.ts";
import { loadStickers } from "./later-stickers.ts";
import { readFontFiles } from "./text-fonts.ts";
import type { Picture, PictureChoices } from "./picture.ts";

export interface PictureRequest extends PictureChoices {
  readonly picture: Picture;
  readonly dpi: number;
  readonly memory: keyof typeof savingMemory;
  /** The ones that the texts are drawn with on screen. */
  readonly fontFiles: readonly string[];
  /** The file on disk that has to go if this worker is stopped. */
  readonly fileName: string;
}

export type PictureNews =
  /** 0 to 1. */
  | { readonly progress: number }
  /** Complete. Without a `file`, it is on disk. */
  | { readonly file: Blob | undefined }
  | { readonly problem: PictureProblem }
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
  stage(`worker has the request, stub: ${String(self.Worker).includes("alive")}`);
  try {
    tell({ file: await writePicture(data) });
    stage("worker done");
  } catch (error) {
    console.warn("The picture was not saved:", error);
    stage(`problem ${String(error)}`);
    tell({ problem: problemOf(error) });
  }
}, { once: true });

async function writePicture({ picture, format, scale, dpi, fileName, fontFiles, memory }: PictureRequest): Promise<Blob | undefined> {
  const size = pictureSize(picture.collage, scale);
  const module = await WebAssembly.compile(await (await fetch(imagingUrl)).arrayBuffer());
  stage("encoder compiled");
  await readFontFiles(fontFiles).catch((cause: unknown) => {
    throw new MissingFont("A font can't be read", { cause });
  });
  await loadStickers(picture.stickers).catch((cause: unknown) => {
    throw new MissingSticker("A sticker can't be read", { cause });
  });
  stage("fonts and stickers read");
  tell({ progress: 0 }); // All files are there. What goes wrong from here on is not for lack of one.
  // JPEG can't be see-through: a clear background comes out white.
  const encoder = await PictureEncoder.create(module, format === "png" ? { ...size, dpi, format } : { ...size, dpi, format, quality: 92, background: 0xffffff });
  stage("encoder made");
  const file = await openPictureFile(fileName);
  stage("file open");
  try {
    await drawPicture(picture, size, (rgba) => file.write(encoder.writeStrip(rgba)), (progress) => tell({ progress }), savingMemory[memory], hasWebGL() ? undefined : openTilesElsewhere);
    stage("drawn");
    file.write(encoder.finish());
    return await file.finish(`image/${format}`);
  } catch (error) {
    await file.discard();
    throw error;
  }
}

stage("worker script ran");
