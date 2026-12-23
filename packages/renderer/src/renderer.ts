import type { Collage, Placements, View } from "@quilto/engine";

/** Longest side of a thumbnail, in pixels. 1,000 of these take about 64 MB of GPU memory. */
export const THUMBNAIL_SIZE = 128;

export interface RendererStats {
  readonly drawCalls: number;
  readonly thumbnailCount: number;
  readonly textureBytes: number;
  /** Main-thread time of the last draw, in ms. Not GPU time. */
  readonly drawMs: number;
  /** The GPU name the browser reports, to tell software rendering apart. */
  readonly gpuName: string;
}

export interface Renderer {
  /**
   * Copies an upright thumbnail (aspect ratio kept, longest side at most THUMBNAIL_SIZE) to the GPU.
   * The caller still owns the bitmap and closes it. Replaces an earlier thumbnail for the same photo.
   */
  setThumbnail(photoId: string, thumbnail: ImageBitmap): void;
  /** Frees the photo's space for reuse. */
  removeThumbnail(photoId: string): void;
  /** `photoIds[i]` is drawn at `placements` index i. Photos without a thumbnail draw as a placeholder. */
  setCollage(collage: Collage, photoIds: readonly string[], placements: Placements): void;
  setView(view: View): void;
  /** CSS size and device pixel ratio of the canvas element. */
  resize(width: number, height: number, pixelRatio: number): void;
  /** Draws now. The caller decides when, once per animation frame at most. */
  draw(): void;
  readonly stats: RendererStats;
  dispose(): void;
}

/** Throws when WebGL2 is unavailable. Restores itself after a lost context, calling `onRestored` so the caller can redraw. */
export function createRenderer(_element: HTMLCanvasElement, _options: { onRestored(): void }): Renderer {
  throw new Error("not implemented");
}
