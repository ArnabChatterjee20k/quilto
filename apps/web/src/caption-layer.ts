import { outlineOf } from "@quilto/engine";
import type { PlacedTile, View } from "@quilto/engine";
import { captionInDrag, captionsAsText, cornersOf, drawCaptionAlone, drawCaptions, placeBesideCut, placeCaptions, isTooSmall, SMALLEST_LETTERS } from "./captions.ts";
import type { CaptionsOfPhotos, PlacedCaption } from "./captions.ts";
import { isSizeInVain } from "./caption-strips.ts";
import { clipToCollage } from "./collage-frame.ts";
import { loadedFileCount, loadTextFonts } from "./text-fonts.ts";
import { areaOf } from "./text-place.ts";
import type { Area } from "./text-place.ts";

/** While the collage moves, captions move along as a picture. They are drawn again this long after it stopped. */
const STILL_MS = 200;
/** Until then they are only drawn when some that weren't in sight come into view, and once in this many frames, so that a slow device doesn't draw them all the time. */
const MOVING_FRAMES = 15;

/** A photo in Freeform while it is dragged. */
export interface DraggedPhoto {
  /** In the photos with captions. */
  readonly index: number;
  readonly tile: PlacedTile;
}

export interface CaptionCanvases {
  readonly canvas: HTMLCanvasElement;
  /** Only as large as the caption of the dragged photo. */
  readonly draggedCanvas: HTMLCanvasElement;
  /** For the captions of photos above the dragged one. */
  readonly upperCanvas: HTMLCanvasElement;
}

/** While a slider is dragged, `staysInPlace` keeps them where they are on their photos. The photos must be the same as before then. */
export type ShownCaptions = CaptionsOfPhotos & { readonly staysInPlace: boolean };

export type CaptionProblem = "hidden" | "on next page" | "face" | "cut" | "small";

/** The captions over the photos on screen. */
export interface CaptionLayer {
  /**
   * While a photo is dragged, only its own caption moves, and the others stay as they were before. Call it in every frame. `shown` is the
   * same object until something about it changes. Undefined when there are none, or while they would be in the way.
   */
  show(shown: ShownCaptions | undefined, view: View, dragged?: DraggedPhoto): void;
  /** What a photo's caption lacks: a place where all of it can be seen, one without a face, room for its last words, or letters that can be read in the picture. */
  problemOf(index: number): CaptionProblem | undefined;
  /** Whether the chosen size makes no caption larger than the next smaller one would. */
  readonly hasNoRoomForSize: boolean;
  /** Where captions are now, in canvas pixels. */
  readonly areas: readonly Area[];
  /** The window has another size or pixel ratio. */
  noteResized(): void;
  /** Tries again to load the font. */
  loadFont(): void;
}

export function createCaptionLayer({ canvas, draggedCanvas, upperCanvas }: CaptionCanvases, collage: HTMLElement, requestFrame: () => void): CaptionLayer {
  let shown: CaptionsOfPhotos | undefined;
  let placed: readonly PlacedCaption[] = [];
  let inVain: { readonly placed: readonly PlacedCaption[]; readonly is: boolean } | undefined;
  /** The font files that were there. */
  let drawnFor = -1;
  let drawnView: View = { scale: 1, offsetX: 0, offsetY: 0 };
  let framesSince = 0;
  let isStill = false;
  let draggedIndex: number | undefined;
  /** Fitted for a tile of this size, so it can move without fitting it again. */
  let fitted: { readonly from: PlacedCaption; readonly tile: PlacedTile; readonly caption: PlacedCaption | undefined } | undefined;
  /** What the dragged caption was drawn for. */
  let draggedLook = "";
  /** In CSS pixels. Kept, because reading it in every frame can make the browser lay out the page again. */
  let room: { readonly width: number; readonly height: number } | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** The words whose fonts were asked for. */
  let fontFor: string | undefined;

  function draw(view: View): void {
    room ??= { width: collage.clientWidth, height: collage.clientHeight };
    const [width, height] = [Math.round(room.width * devicePixelRatio), Math.round(room.height * devicePixelRatio)];
    const inPixels = { scale: view.scale * devicePixelRatio, offsetX: view.offsetX * devicePixelRatio, offsetY: view.offsetY * devicePixelRatio };
    const drawOn = (layer: HTMLCanvasElement, captions: readonly PlacedCaption[]) => {
      if (layer.width !== width) layer.width = width;
      if (layer.height !== height) layer.height = height;
      const context = layer.getContext("2d")!;
      context.clearRect(0, 0, width, height);
      context.save();
      clipToCollage(context, shown!.collage, inPixels);
      drawCaptions(context, captions, shown!.captionFont, inPixels, SMALLEST_LETTERS * devicePixelRatio);
      context.restore();
      layer.style.transform = "";
    };
    const dragged = draggedIndex ?? Infinity;
    drawOn(canvas, placed.filter(({ index }) => index < dragged));
    const upper = placed.filter(({ index }) => index > dragged);
    upperCanvas.hidden = upper.length === 0;
    if (upper.length > 0) drawOn(upperCanvas, upper);
    [drawnView, framesSince, isStill] = [view, 0, false];
    clearTimeout(timer);
  }

  /** Without drawing them again, if that can wait. */
  function moveAlong(view: View): void {
    const { scale, offsetX, offsetY } = drawnView;
    if (view.scale === scale && view.offsetX === offsetX && view.offsetY === offsetY && canvas.style.transform === "") return;
    if (isStill || (++framesSince >= MOVING_FRAMES && isMoreInSight(view))) return draw(view);
    const zoomed = view.scale / scale;
    const transform = `matrix(${zoomed}, 0, 0, ${zoomed}, ${view.offsetX - offsetX * zoomed}, ${view.offsetY - offsetY * zoomed})`;
    if (canvas.style.transform === transform) return;
    for (const layer of [canvas, upperCanvas]) layer.style.transform = transform;
    clearTimeout(timer);
    timer = setTimeout(() => {
      isStill = true;
      requestFrame();
    }, STILL_MS);
  }

  function draggedCaption({ index, tile }: DraggedPhoto): PlacedCaption | undefined {
    const from = placed.find((caption) => caption.index === index);
    if (!from) return undefined;
    if (fitted?.from !== from || fitted.tile.width !== tile.width || fitted.tile.height !== tile.height || fitted.tile.angle !== tile.angle)
      fitted = { from, tile, caption: captionInDrag(shown!, from, tile) };
    const { tile: before, caption } = fitted;
    return caption && { ...caption, x: caption.x + tile.x - before.x, y: caption.y + tile.y - before.y };
  }

  function showDragged(dragged: DraggedPhoto | undefined, view: View): void {
    const caption = dragged && draggedCaption(dragged);
    const { width: canvasWidth, height: canvasHeight } = shown!.collage.canvas;
    // Where the collage ends, its photos end too.
    draggedCanvas.hidden = !caption || caption.x < 0 || caption.y < 0 || caption.x > canvasWidth || caption.y > canvasHeight;
    if (dragged && placed.some((lower) => lower.index < dragged.index && mayLieOn(dragged.tile, lower))) {
      const { width, height } = room!;
      const corners = cornersOf(dragged.tile, outlineOf(shown!.collage)).map(([x, y]) => `${x * drawnView.scale + drawnView.offsetX} ${y * drawnView.scale + drawnView.offsetY}`);
      canvas.style.clipPath = `path(evenodd, "M0 0H${width}V${height}H0ZM${corners.join("L")}Z")`; // It lies on the lower captions there.
    } else if (canvas.style.clipPath) canvas.style.clipPath = "";
    if (!caption || draggedCanvas.hidden) return;
    const [width, height] = [caption.width, caption.height].map((side) => Math.ceil(side * view.scale) + 2) as [number, number];
    const look = JSON.stringify([caption.lines.map(({ words }) => words), caption.size, caption.width, caption.height, caption.isOnPaper, caption.ink, shown!.captionFont, view.scale, devicePixelRatio, loadedFileCount()]);
    if (look !== draggedLook) {
      draggedLook = look;
      draggedCanvas.width = Math.round(width * devicePixelRatio);
      draggedCanvas.height = Math.round(height * devicePixelRatio);
      draggedCanvas.style.width = `${width}px`;
      draggedCanvas.style.height = `${height}px`;
      drawCaptionAlone(draggedCanvas.getContext("2d")!, caption, shown!.captionFont, view.scale * devicePixelRatio, SMALLEST_LETTERS * devicePixelRatio);
    }
    const [x, y] = [caption.x * view.scale + view.offsetX, caption.y * view.scale + view.offsetY];
    draggedCanvas.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) rotate(${caption.angle}deg)`;
  }

  /** Whether there is a part of the collage in the window now that was outside of it when the captions were drawn. */
  function isMoreInSight(view: View): boolean {
    const { width, height } = shown!.collage.canvas;
    const seen = ({ scale, offsetX, offsetY }: View) => [
      Math.max(0, -offsetX / scale), Math.max(0, -offsetY / scale), -Math.min(width, (room!.width - offsetX) / scale), -Math.min(height, (room!.height - offsetY) / scale),
    ];
    const before = seen(drawnView);
    return seen(view).some((edge, i) => edge < before[i]! - 1 / view.scale);
  }

  function loadFont(retries = false): void {
    if (!shown) return;
    const texts = captionsAsText(shown);
    fontFor = JSON.stringify(texts);
    void loadTextFonts(texts, retries).catch(() => undefined);
  }
  addEventListener("online", () => loadFont(true));

  return {
    show(next, view, dragged) {
      canvas.hidden = next === undefined;
      if (!next) {
        for (const layer of [draggedCanvas, upperCanvas]) layer.hidden = true;
        [shown, drawnFor, fontFor] = [undefined, -1, undefined];
        return clearTimeout(timer);
      }
      const fileCount = loadedFileCount();
      const isOther = next !== shown || drawnFor !== fileCount;
      if (next !== shown) {
        shown = next;
        if (fontFor !== JSON.stringify(captionsAsText(next))) loadFont();
      }
      const isOtherDragged = dragged?.index !== draggedIndex;
      draggedIndex = dragged?.index;
      if (isOther) placed = placeCaptions(next, next.staysInPlace ? placed : []);
      drawnFor = fileCount;
      if (isOther || isOtherDragged || !room) draw(view);
      else moveAlong(view);
      showDragged(dragged, view);
    },
    get areas() {
      return shown ? placed.map(({ x, y, width, height, angle }) => areaOf(x, y, width, height, angle)) : [];
    },
    problemOf(index) {
      if (!shown?.captions[index]) return undefined;
      const caption = placed.find((one) => one.index === index);
      if (!caption && placeBesideCut(shown, index, shown.captions[index])?.caption) return "on next page";
      return !caption ? "hidden" : caption.hidesFace ? "face" : isTooSmall(caption, shown.collage) ? "small" : caption.isCut ? "cut" : undefined;
    },
    get hasNoRoomForSize() {
      if (!shown) return false;
      if (inVain?.placed !== placed) inVain = { placed, is: isSizeInVain(shown, placed) }; // The panel asks in every frame.
      return inVain.is;
    },
    noteResized() {
      room = undefined;
    },
    loadFont: () => loadFont(true),
  };
}

/** Whether the circles around both touch. */
function mayLieOn(tile: PlacedTile, caption: PlacedCaption): boolean {
  return Math.hypot(tile.x - caption.x, tile.y - caption.y) < (Math.hypot(tile.width, tile.height) + Math.hypot(caption.width, caption.height)) / 2;
}
