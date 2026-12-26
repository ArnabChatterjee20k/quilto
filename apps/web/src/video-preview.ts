import { wholeCanvas } from "@quilto/engine";
import { loadFrame } from "./collage-frame.ts";
import { loadShade } from "./later-shades.ts";
import { loadStickers } from "./later-stickers.ts";
import { drawnLight } from "./light-and-shadow.ts";
import type { Picture, PictureSize } from "./picture.ts";
import { createVideoPictures, movingCollage, viewFor } from "./video-frame.ts";
import { CLOSEST_AT, movement } from "./video-looks.ts";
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

/** `drawPhotos` draws the photos and the background without a zoom, or without a `still` only the background. */
export function createVideoPreview(element: HTMLCanvasElement, drawPhotos: (size: PictureSize, still: VideoStill | undefined) => Promise<ImageData | undefined>): VideoPreview {
  const context = element.getContext("2d", { alpha: false })!;
  const wantsLessMotion = matchMedia("(prefers-reduced-motion: reduce)");
  let playing: AbortController | undefined;

  async function run(picture: Picture, look: VideoLook, seconds: number, { signal }: AbortController): Promise<void> {
    const [shades] = await Promise.all([picture.light ? loadShade(picture.light.kind).catch(() => undefined) : undefined, loadStickers(picture.stickers).catch(() => {}), loadFrame(picture.frame).catch(() => {})]);
    if (signal.aborted) return;
    const { collage, light } = picture;
    const canvas = wholeCanvas(collage);
    const room = element.parentElement!.getBoundingClientRect();
    const shown = Math.min(room.width / canvas.width, room.height / canvas.height);
    const sizeAt = (scale: number) => ({ width: Math.max(1, Math.round(canvas.width * shown * scale)), height: Math.max(1, Math.round(canvas.height * shown * scale)) });
    const size = sizeAt(devicePixelRatio);
    const at = movement(look, movingCollage(picture, seconds));
    // A look that begins close needs more pixels than the preview has.
    const drawn = sizeAt(devicePixelRatio * Math.max(1, Math.min(at(CLOSEST_AT).zoom, MOST_PIXELS_ACROSS / Math.max(size.width, size.height))));
    const photos = new OffscreenCanvas(drawn.width, drawn.height).getContext("2d")!;
    const flat = new OffscreenCanvas(size.width, size.height).getContext("2d")!;
    const pictures = await createVideoPictures(flat, picture, light && shades ? drawnLight(light, shades) : undefined, async (still) => {
      const image = await drawPhotos(drawn, still);
      signal.throwIfAborted();
      if (!image) throw new DOMException("The graphics stopped", "AbortError");
      photos.putImageData(image, 0, 0);
      const usual = viewFor(collage, size, { zoom: 1, fixed: { x: 0, y: 0 } }), { scale, offsetX, offsetY } = still ? viewFor(collage, size, still) : usual;
      const zoom = scale / usual.scale;
      return (onto) => onto.drawImage(photos.canvas, offsetX - usual.offsetX * zoom, offsetY - usual.offsetY * zoom, size.width * zoom, size.height * zoom);
    });
    let startedAt: number | undefined;
    while (!signal.aborted) {
      const begunAt = performance.now();
      startedAt ??= begunAt;
      const isStanding = wantsLessMotion.matches;
      await pictures.draw(at(isStanding ? 0 : ((begunAt - startedAt) / 1000) % seconds)); // It begins with the finished collage.
      if (signal.aborted) return;
      if (element.width !== size.width || element.height !== size.height) {
        [element.width, element.height] = [size.width, size.height];
        Object.assign(element.style, { width: `${size.width / devicePixelRatio}px`, height: `${size.height / devicePixelRatio}px` });
      }
      context.drawImage(flat.canvas, 0, 0);
      if (isStanding) return;
      const tookMs = performance.now() - begunAt;
      await new Promise((resolve) => setTimeout(resolve, tookMs > LEAST_MS_BETWEEN ? tookMs * REST_SHARE : LEAST_MS_BETWEEN - tookMs));
      await new Promise(requestAnimationFrame); // Not while the page is hidden.
    }
  }

  return {
    play(picture, look, seconds) {
      playing?.abort();
      playing = new AbortController();
      run(picture, look, seconds, playing).catch((error: unknown) => {
        if ((error as Error).name !== "AbortError") console.warn("The preview stopped:", error);
      });
    },
    stop() {
      playing?.abort();
      playing = undefined;
    },
  };
}
