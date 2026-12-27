import { wholeCanvas } from "@quilto/engine";
import { loadFrame } from "./collage-frame.ts";
import { loadShade } from "./later-shades.ts";
import { loadStickers } from "./later-stickers.ts";
import { drawnLight } from "./light-and-shadow.ts";
import type { Picture, PictureSize } from "./picture.ts";
import { createVideoPictures, movingCollage } from "./video-frame.ts";
import type { VideoPictures } from "./video-frame.ts";
import { movement } from "./video-looks.ts";
import type { VideoLook, VideoStill } from "./video-looks.ts";

/** Enough to see how it moves. */
const LEAST_MS_BETWEEN = 1000 / 30;
/** A slow device rests as long as it draws, so that the dialog answers at once. */
const REST_SHARE = 1;
/** Before that, nobody wonders why nothing moves. */
const NOTE_AFTER_MS = 1000;

export interface VideoPreview {
  /** Plays it again and again, with the photos that the screen has. Another call takes its place. */
  play(picture: Picture, look: VideoLook, seconds: number): void;
  stop(): void;
}

/** As long as the dialog shows the same collage in the same size. It holds what lies around and over the photos, which takes longest. */
interface Prepared {
  readonly flat: OffscreenCanvasRenderingContext2D;
  readonly pictures: VideoPictures;
}

/**
 * Until the first picture of the video is there, `drawFromScreen` draws the collage. `drawPhotos` draws the photos and the background,
 * or without a `still` only the background.
 */
export function createVideoPreview(
  element: HTMLCanvasElement, drawFromScreen: (context: CanvasRenderingContext2D) => void, drawPhotos: (size: PictureSize, still: VideoStill | undefined) => Promise<ImageData | undefined>,
): VideoPreview {
  const context = element.getContext("2d", { alpha: false })!;
  const note = element.parentElement!.querySelector("span")!;
  const wantsLessMotion = matchMedia("(prefers-reduced-motion: reduce)");
  let playing: AbortController | undefined;
  /** Until the dialog closes. */
  let shown: { readonly closed: AbortController; readonly size: PictureSize; prepared?: Promise<Prepared> } | undefined;
  let last: Promise<void> = Promise.resolve();
  let noteTimer: ReturnType<typeof setTimeout> | undefined;

  function sizeAt({ collage }: Picture, scale: number): PictureSize {
    const canvas = wholeCanvas(collage);
    const { clientWidth, clientHeight } = element.parentElement!; // Not what it measures while the dialog grows.
    const shown = Math.min(clientWidth / canvas.width, clientHeight / canvas.height);
    return { width: Math.max(1, Math.round(canvas.width * shown * scale)), height: Math.max(1, Math.round(canvas.height * shown * scale)) };
  }

  function showStill(size: PictureSize): void {
    [element.width, element.height] = [size.width, size.height];
    Object.assign(element.style, { width: `${size.width / devicePixelRatio}px`, height: `${size.height / devicePixelRatio}px` });
    context.fillStyle = "white"; // Below a see-through background, as in the video.
    context.fillRect(0, 0, size.width, size.height);
    try {
      drawFromScreen(context);
    } catch (error) {
      console.warn("The preview begins without a picture:", error);
    }
  }

  async function prepare(picture: Picture, size: PictureSize, { signal }: AbortController): Promise<Prepared> {
    const { light } = picture;
    const [shades] = await Promise.all([light ? loadShade(light.kind).catch(() => undefined) : undefined, loadStickers(picture.stickers).catch(() => {}), loadFrame(picture.frame).catch(() => {})]);
    signal.throwIfAborted();
    const flat = new OffscreenCanvas(size.width, size.height).getContext("2d")!;
    const photos = new OffscreenCanvas(size.width, size.height).getContext("2d")!;
    const pictures = await createVideoPictures(flat, picture, light && shades ? drawnLight(light, shades) : undefined, async (still) => {
      const image = await drawPhotos(size, still);
      signal.throwIfAborted();
      if (!image) throw new DOMException("The graphics stopped", "AbortError");
      photos.putImageData(image, 0, 0);
      return (onto) => onto.drawImage(photos.canvas, 0, 0);
    });
    return { flat, pictures };
  }

  async function run(picture: Picture, look: VideoLook, seconds: number, { signal }: AbortController): Promise<void> {
    if (signal.aborted || !shown) return;
    const prepared = await (shown.prepared ??= prepare(picture, shown.size, shown.closed));
    if (signal.aborted) return;
    const { flat, pictures } = prepared;
    const at = movement(look, movingCollage(picture, seconds));
    let startedAt: number | undefined;
    while (!signal.aborted) {
      const begunAt = performance.now();
      startedAt ??= begunAt;
      const isStanding = wantsLessMotion.matches;
      await pictures.draw(at(isStanding ? 0 : ((begunAt - startedAt) / 1000) % seconds)); // It begins with the finished collage.
      if (signal.aborted) return;
      context.drawImage(flat.canvas, 0, 0);
      hideNote();
      if (isStanding) return;
      const tookMs = performance.now() - begunAt;
      await new Promise((resolve) => setTimeout(resolve, tookMs > LEAST_MS_BETWEEN ? tookMs * REST_SHARE : LEAST_MS_BETWEEN - tookMs));
      await new Promise(requestAnimationFrame); // Not while the page is hidden.
    }
  }

  function hideNote(): void {
    clearTimeout(noteTimer);
    note.hidden = true;
  }

  return {
    play(picture, look, seconds) {
      playing?.abort();
      const now = (playing = new AbortController());
      if (!shown) {
        shown = { closed: new AbortController(), size: sizeAt(picture, devicePixelRatio) };
        showStill(shown.size);
      }
      hideNote();
      if (!wantsLessMotion.matches) noteTimer = setTimeout(() => (note.hidden = false), NOTE_AFTER_MS); // Else nothing will move.
      // The one before draws on the same canvas until it stops. What is there stays until then.
      last = last.then(() => run(picture, look, seconds, now)).catch((error: unknown) => {
        if (playing === now) {
          delete shown?.prepared; // Another look tries again.
          hideNote();
        }
        if ((error as Error).name !== "AbortError") console.warn("The preview stopped:", error);
      });
    },
    stop() {
      playing?.abort();
      shown?.closed.abort();
      playing = shown = undefined;
      hideNote();
    },
  };
}
