import { createPictureTiles } from "./picture-tiles.ts";
import type { PictureTiles, TilesPicture, TilesRequest } from "./picture-tiles.ts";

/** Small, so the page draws one between two frames. */
const MOST_PIXELS_PER_SIDE = 512;

type PageRequest =
  | { readonly task: "open"; readonly tiles: TilesRequest }
  | { readonly task: "set picture"; readonly picture: TilesPicture }
  | { readonly task: "draw"; readonly x: number; readonly y: number; readonly level: number }
  | { readonly task: "check" };

/** `done` is what the task gives: the largest side for "open" and a bitmap for "draw". */
type PageAnswer = { readonly done: unknown } | { readonly problem: string };

/** For a worker without WebGL2: the page at the other end of the port draws the tiles, one at a time. */
export async function openTilesOnPage(port: MessagePort, request: TilesRequest): Promise<PictureTiles> {
  const ask = (pageRequest: PageRequest, transfer: Transferable[] = []) => new Promise<unknown>((resolve, reject) => {
    port.onmessage = ({ data }: MessageEvent<PageAnswer>) => ("problem" in data ? reject(new Error(data.problem)) : resolve(data.done));
    port.postMessage(pageRequest, transfer);
  });
  const width = Math.min(MOST_PIXELS_PER_SIDE, request.width), height = Math.min(MOST_PIXELS_PER_SIDE, request.height);
  const mostPixelsPerSide = (await ask({ task: "open", tiles: { ...request, width, height } })) as number;
  return {
    width, height, mostPixelsPerSide,
    async setPicture(picture) {
      await ask({ task: "set picture", picture }, [picture.bitmap]);
    },
    async draw(context, from, toX, toY) {
      const bitmap = (await ask({ task: "draw", ...from })) as ImageBitmap;
      context.drawImage(bitmap, toX, toY);
      bitmap.close();
    },
    async checkDrawn() {
      await ask({ task: "check" });
    },
    dispose: () => port.close(),
  };
}

/** The page's end. Returns what ends it. */
export function drawTilesFor(port: MessagePort): () => void {
  let tiles: PictureTiles | undefined;
  let size = { width: 0, height: 0 };

  async function answerTo(request: PageRequest): Promise<unknown> {
    if (request.task === "open") {
      size = request.tiles;
      tiles = createPictureTiles(document.createElement("canvas"), request.tiles);
      return tiles.mostPixelsPerSide;
    }
    if (request.task === "set picture") return tiles!.setPicture(request.picture);
    if (request.task === "check") return tiles!.checkDrawn();
    // In ordinary memory, and copied from there: see `copyForGraphicsCard`.
    const copy = new OffscreenCanvas(size.width, size.height);
    await tiles!.draw(copy.getContext("2d", { willReadFrequently: true })!, request, 0, 0);
    return createImageBitmap(copy);
  }

  port.onmessage = async ({ data }: MessageEvent<PageRequest>) => {
    try {
      const done = await answerTo(data);
      port.postMessage({ done } satisfies PageAnswer, done instanceof ImageBitmap ? [done] : []);
    } catch (error) {
      port.postMessage({ problem: String(error) } satisfies PageAnswer);
    }
  };
  return () => {
    port.close();
    tiles?.dispose();
    tiles = undefined;
  };
}
