import { loadStickers } from "./later-stickers.ts";
import type { Picture, PictureSize } from "./picture.ts";
import { drawTextsAbove, movingCollage, viewFor } from "./video-frame.ts";
import { videoLooks } from "./video-looks.ts";
import type { VideoLook, VideoStill } from "./video-looks.ts";

/** Enough to see how it moves. */
const LEAST_MS_BETWEEN = 1000 / 30;
/** Of the photos in a close-up. */
const MOST_PIXELS_ACROSS = 720;
/** A slow device rests as long as it draws, so that the dialog answers at once. */
const REST_SHARE = 1;

export interface VideoPreview {
  /** Plays it again and again, with the photos that the screen has. Another call takes its place. */
  play(picture: Picture, look: VideoLook, seconds: number): void;
  stop(): void;
}

/** `drawPhotos` draws all but captions, stickers and texts, without a zoom. */
export function createVideoPreview(element: HTMLCanvasElement, drawPhotos: (size: PictureSize, still: VideoStill) => Promise<ImageData | undefined>): VideoPreview {
  const context = element.getContext("2d", { alpha: false })!;
  const wantsLessMotion = matchMedia("(prefers-reduced-motion: reduce)");
  let playing: AbortController | undefined;

  async function run(picture: Picture, look: VideoLook, seconds: number, { signal }: AbortController): Promise<void> {
    await loadStickers(picture.stickers).catch(() => {});
    if (signal.aborted) return;
    const { canvas } = picture.collage;
    const room = element.parentElement!.getBoundingClientRect();
    const shown = Math.min(room.width / canvas.width, room.height / canvas.height);
    const size = { width: Math.max(1, Math.round(canvas.width * shown * devicePixelRatio)), height: Math.max(1, Math.round(canvas.height * shown * devicePixelRatio)) };
    const above = document.createElement("canvas");
    [above.width, above.height] = [size.width, size.height];
    drawTextsAbove(above.getContext("2d")!, picture);
    const at = videoLooks[look](movingCollage(picture, seconds));
    // A look that begins close needs more pixels than the preview has.
    const sharper = Math.max(1, Math.min(at(0).zoom, MOST_PIXELS_ACROSS / Math.max(size.width, size.height)));
    const drawn = { width: Math.round(size.width * sharper), height: Math.round(size.height * sharper) };
    const photos = Object.assign(document.createElement("canvas"), drawn);
    const photosContext = photos.getContext("2d")!;
    let startedAt: number | undefined;
    while (!signal.aborted) {
      const begunAt = performance.now();
      startedAt ??= begunAt;
      const isStanding = wantsLessMotion.matches;
      const still = at(isStanding ? seconds : ((begunAt - startedAt) / 1000) % seconds);
      const image = await drawPhotos(drawn, still);
      if (signal.aborted || !image) return;
      const tookMs = performance.now() - begunAt;
      photosContext.putImageData(image, 0, 0);
      if (element.width !== size.width || element.height !== size.height) {
        [element.width, element.height] = [size.width, size.height];
        Object.assign(element.style, { width: `${size.width / devicePixelRatio}px`, height: `${size.height / devicePixelRatio}px` });
      }
      const { scale, offsetX, offsetY } = viewFor(picture.collage, size, still);
      const [width, height] = [canvas.width * scale, canvas.height * scale];
      context.globalAlpha = 1;
      context.fillStyle = "white";
      context.fillRect(0, 0, size.width, size.height);
      context.drawImage(photos, offsetX, offsetY, width, height);
      context.globalAlpha = still.textOpacity;
      if (still.textOpacity > 0) context.drawImage(above, 0, 0);
      if (isStanding) return;
      await new Promise((resolve) => setTimeout(resolve, Math.max(LEAST_MS_BETWEEN - tookMs, tookMs > LEAST_MS_BETWEEN ? tookMs * REST_SHARE : 0)));
      await new Promise(requestAnimationFrame); // Not while the page is hidden.
    }
  }

  return {
    play(picture, look, seconds) {
      playing?.abort();
      playing = new AbortController();
      void run(picture, look, seconds, playing);
    },
    stop() {
      playing?.abort();
      playing = undefined;
    },
  };
}
