import { isSame } from "@quilto/engine";
import type { Collage, View } from "@quilto/engine";
import { drawFrameAround, frameAsText, isFrameDrawable, loadFrame } from "./collage-frame.ts";
import type { DrawnFrame, Rectangle } from "./collage-frame.ts";
import type { FrameWords } from "./frame-kinds.ts";
import { loadedFileCount, loadTextFonts } from "./text-fonts.ts";

/** The frame around the collage on screen, over the photos and under the texts. */
export interface CollageFrameLayer {
  /** Call it in every frame. It draws only what has changed. */
  show(frame: DrawnFrame | undefined, collage: Collage, view: View): void;
  /** The words that are here in the window. */
  wordsAt(at: { readonly x: number; readonly y: number }): FrameWords["id"] | undefined;
  /** Tries again to load the font. */
  loadFont(): void;
}

/** Beside the words, in CSS pixels. */
const SPARE = 6;

/** `size` gives the pixels of the canvas that the photos are on. */
export function createCollageFrameLayer(canvas: HTMLCanvasElement, size: () => { readonly width: number; readonly height: number }): CollageFrameLayer {
  let shown: DrawnFrame | undefined;
  let drawnFor = "";
  let words: DrawnFrame["words"] | undefined;
  /** Where the words are, in pixels of the whole canvas, and how that is seen now. */
  let areas: { readonly id: FrameWords["id"]; readonly area: Rectangle }[] = [];
  let toWindow = { scale: 1, x: 0, y: 0 };
  let letters: ReturnType<typeof frameAsText> | undefined;

  function loadFont(retries = false): void {
    void loadTextFonts(frameAsText(shown), retries).catch(() => undefined);
  }
  addEventListener("online", () => {
    loadFont(true);
    void loadFrame(shown).catch(() => undefined);
  });

  return {
    show(frame, collage, view) {
      shown = frame;
      canvas.hidden = !frame;
      if (!frame) {
        [drawnFor, letters, words, areas] = ["", undefined, undefined, []];
        canvas.width = canvas.height = 0; // Frees its memory.
        return;
      }
      if (!isFrameDrawable(frame)) void loadFrame(frame).catch(() => undefined); // Asks once at a time, and again in the next frame of the page.
      const next = frameAsText(frame); // The same words have another font in another frame.
      if (!isSame(letters, next)) {
        letters = next;
        loadFont();
      }
      const { width, height } = size();
      const nextFor = JSON.stringify([frame, collage.within, view.scale, view.offsetX, view.offsetY, width, height, devicePixelRatio, isFrameDrawable(frame), next.length > 0 && loadedFileCount()]);
      if (nextFor === drawnFor) return;
      drawnFor = nextFor;
      areas = [];
      const { x, y } = collage.within!;
      toWindow = { scale: view.scale, x: view.offsetX - x * view.scale, y: view.offsetY - y * view.scale };
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      const context = canvas.getContext("2d")!;
      context.clearRect(0, 0, width, height);
      drawFrameAround(context, frame, collage, { scale: view.scale * devicePixelRatio, offsetX: view.offsetX * devicePixelRatio, offsetY: view.offsetY * devicePixelRatio }, (id, area) => areas.push({ id, area }));
    },
    wordsAt({ x, y }) {
      const { scale } = toWindow;
      return areas.find(({ area }) => {
        const [left, top, width, height] = [toWindow.x + area.x * scale, toWindow.y + area.y * scale, area.width * scale, area.height * scale];
        return x > left - SPARE && x < left + width + SPARE && y > top && y < top + height;
      })?.id;
    },
    loadFont: () => loadFont(true),
  };
}
