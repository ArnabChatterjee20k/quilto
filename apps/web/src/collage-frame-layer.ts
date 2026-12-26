import { isSame } from "@quilto/engine";
import type { Collage, View } from "@quilto/engine";
import { drawFrameAround, frameAsText, isFrameDrawable, loadFrame } from "./collage-frame.ts";
import type { DrawnFrame } from "./collage-frame.ts";
import { loadedFileCount, loadTextFonts } from "./text-fonts.ts";

/** The frame around the collage on screen, over the photos and under the texts. */
export interface CollageFrameLayer {
  /** Call it in every frame. It draws only what has changed. */
  show(frame: DrawnFrame | undefined, collage: Collage, view: View): void;
  /** Tries again to load the font. */
  loadFont(): void;
}

/** `size` gives the pixels of the canvas that the photos are on. */
export function createCollageFrameLayer(canvas: HTMLCanvasElement, size: () => { readonly width: number; readonly height: number }): CollageFrameLayer {
  let shown: DrawnFrame | undefined;
  let drawnFor = "";
  let words: DrawnFrame["words"] | undefined;

  function loadFont(retries = false): void {
    void loadTextFonts(frameAsText(shown), retries).catch(() => undefined);
  }
  addEventListener("online", () => loadFont(true));

  return {
    show(frame, collage, view) {
      shown = frame;
      canvas.hidden = !frame;
      if (!frame) {
        [drawnFor, words] = ["", undefined];
        canvas.width = canvas.height = 0; // Frees its memory.
        return;
      }
      if (!isFrameDrawable(frame)) void loadFrame(frame).catch(() => undefined); // Asks once at a time, and again in the next frame of the page.
      if (!isSame(words, frame.words)) {
        words = frame.words;
        loadFont();
      }
      const { width, height } = size();
      const next = JSON.stringify([frame, collage.within, view.scale, view.offsetX, view.offsetY, width, height, devicePixelRatio, isFrameDrawable(frame), frameAsText(frame).length > 0 && loadedFileCount()]);
      if (next === drawnFor) return;
      drawnFor = next;
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      const context = canvas.getContext("2d")!;
      context.clearRect(0, 0, width, height);
      drawFrameAround(context, frame, collage, { scale: view.scale * devicePixelRatio, offsetX: view.offsetX * devicePixelRatio, offsetY: view.offsetY * devicePixelRatio });
    },
    loadFont: () => loadFont(true),
  };
}
