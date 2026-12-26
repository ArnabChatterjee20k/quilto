import { wholeCanvas } from "@quilto/engine";
import { loadFrame } from "./collage-frame.ts";
import { loadShade } from "./later-shades.ts";
import { loadStickers } from "./later-stickers.ts";
import { drawnLight } from "./light-and-shadow.ts";
import type { Picture, PictureSize } from "./picture.ts";
import { createVideoPictures, movingCollage, viewFor } from "./video-frame.ts";
import type { VideoPictures } from "./video-frame.ts";
import { closestIn, movement } from "./video-looks.ts";
import type { VideoLook, VideoStill } from "./video-looks.ts";

/** Enough to see how it moves. */
const LEAST_MS_BETWEEN = 1000 / 30;
/** Of the photos in a close-up. */
const MOST_PIXELS_ACROSS = 720;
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
  readonly size: PictureSize;
  readonly flat: OffscreenCanvasRenderingContext2D;
  readonly pictures: VideoPictures;
  /** Asked for with each picture. */
  photosOf: { readonly drawn: PictureSize; readonly photos: OffscreenCanvasRenderingContext2D };
}

const canvasFor = (drawn: PictureSize) => ({ drawn, photos: new OffscreenCanvas(drawn.width, drawn.height).getContext("2d")! });

/**
 * Until the first picture of the video is there, `drawFromScreen` draws the collage. `drawPhotos` draws the photos and the background
 * without a zoom, or without a `still` only the background.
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
    const { collage, light } = picture;
    const [shades] = await Promise.all([light ? loadShade(light.kind).catch(() => undefined) : undefined, loadStickers(picture.stickers).catch(() => {}), loadFrame(picture.frame).catch(() => {})]);
    signal.throwIfAborted();
    const flat = new OffscreenCanvas(size.width, size.height).getContext("2d")!;
    const prepared = { size, flat, photosOf: canvasFor(size) };
    const pictures = await createVideoPictures(flat, picture, light && shades ? drawnLight(light, shades) : undefined, async (still) => {
      const { drawn, photos } = prepared.photosOf;
      const image = await drawPhotos(drawn, still);
      signal.throwIfAborted();
      if (!image) throw new DOMException("The graphics stopped", "AbortError");
      photos.putImageData(image, 0, 0);
      const usual = viewFor(collage, size, { zoom: 1, fixed: { x: 0, y: 0 } }), { scale, offsetX, offsetY } = still ? viewFor(collage, size, still) : usual;
      const zoom = scale / usual.scale;
      return (onto) => onto.drawImage(photos.canvas, offsetX - usual.offsetX * zoom, offsetY - usual.offsetY * zoom, size.width * zoom, size.height * zoom);
    });
    return Object.assign(prepared, { pictures });
  }

  async function run(picture: Picture, look: VideoLook, seconds: number, { signal }: AbortController): Promise<void> {
    if (signal.aborted || !shown) return;
    const prepared = await (shown.prepared ??= prepare(picture, shown.size, shown.closed));
    if (signal.aborted) return;
    const { size, flat, pictures } = prepared;
    const at = movement(look, movingCollage(picture, seconds));
    // A look that begins close needs more pixels than the preview has.
    const drawn = sizeAt(picture, devicePixelRatio * Math.max(1, Math.min(closestIn(at, seconds), MOST_PIXELS_ACROSS / Math.max(size.width, size.height))));
    prepared.photosOf = canvasFor(drawn);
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
