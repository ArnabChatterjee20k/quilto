import type { CanvasSize, CollageText } from "@quilto/engine";
import { changeText, textLimits } from "@quilto/engine";
import { EDGE_MARGIN, placeOnCanvas, SMALLEST_TEXT } from "./text-dragging.ts";
import { textFit, textFrame } from "./text-drawing.ts";
import { hasTextFonts, loadedFileCount } from "./text-fonts.ts";

/** As wide as a text gets by itself, as a share of the canvas's width. Only the person makes it wider. */
export const WIDEST = 0.92;
const MOST_FIRST_LINES = 2;
const SMALLEST_FIRST_SIZE = 0.035;
/** A title in smaller letters than this gets a second line instead. */
const SMALLEST_ONE_LINE = 0.035;
/** Its letters get smaller in steps, so that the photos don't move with every letter that is typed. */
const TITLE_STEP = 0.005;

/**
 * The text with other words. `before` is the text as it was when typing began, so nothing that was typed and taken back
 * leaves a trace. A line that was never broken gets wider until it fills the canvas. A word that is too long makes the text smaller, and isn't cut.
 */
export function withWords(before: CollageText, words: string, canvas: CanvasSize): CollageText {
  if (before.titleAt) return textFit({ ...before, width: WIDEST }).isBroken ? { ...before, words } : withTitleWords(before, words);
  if (usesItsRoom(before)) return onCanvas(before, asWideAsNeeded({ ...before, words }), canvas);
  const text = { ...before, words };
  const widest = Math.max(WIDEST, before.width);
  const { widthForLines } = textFit(text);
  const width = textFit(before).isBroken ? before.width : Math.max(before.width, Math.min(widest, widthForLines));
  return onCanvas(before, withWholeWords({ ...text, width }, widest), canvas);
}

/** The person never made it narrower or wider: its lines are as long as the canvas lets them be. */
function usesItsRoom(text: CollageText): boolean {
  return text.words === "" || Math.abs(asWideAsNeeded(text).width - text.width) < 0.001;
}

/** With as few lines as fit on the canvas, and no wider than they are. */
function asWideAsNeeded(text: CollageText): CollageText {
  const whole = withWholeWords({ ...text, width: WIDEST }, WIDEST);
  return { ...whole, width: Math.max(textLimits.minWidth, textFit(whole).width) };
}

/** Words for a new text. A long one gets smaller, so that it doesn't cover the whole collage, or reach out of it. */
export function withFirstWords(empty: CollageText, words: string, canvas: CanvasSize): CollageText {
  const mostLines = Math.max(MOST_FIRST_LINES, words.split("\n").length);
  let text = withWords(empty, words, canvas);
  if (empty.titleAt) return text;
  const isTooTall = () => textFrame(text, canvas).height > canvas.height - canvas.width * EDGE_MARGIN * 2;
  for (let { size } = empty; ; ) {
    const smallest = isTooTall() ? SMALLEST_TEXT : textFit(text).lineCount > mostLines ? SMALLEST_FIRST_SIZE : size;
    if (size <= smallest) return text;
    size = Math.max(smallest, size * 0.9);
    text = withWords({ ...empty, size }, words, canvas);
  }
}

/** A title fits its strip by itself, so only its size matters: as few lines as possible, and then letters as large as possible. */
function withTitleWords(before: CollageText, words: string): CollageText {
  const text = { ...before, words };
  const { widthForLines } = textFit({ ...text, width: WIDEST });
  if (widthForLines <= WIDEST) return text;
  const size = Math.floor((text.size * WIDEST) / widthForLines / TITLE_STEP) * TITLE_STEP;
  return size >= SMALLEST_ONE_LINE ? { ...text, size } : text;
}

/** The text in another font, with as many lines as before if they fit on the canvas. */
export function withFont(before: CollageText, font: CollageText["font"], canvas: CanvasSize): CollageText {
  if (before.titleAt) return { ...before, font };
  if (usesItsRoom(before)) return onCanvas(before, asWideAsNeeded({ ...before, font }), canvas);
  const { lineCount } = textFit(before);
  const widest = Math.max(WIDEST, before.width);
  const text = { ...before, font };
  let [tooNarrow, width] = [0, Math.min(widest, textFit(text).widthForLines)];
  if (textFit({ ...text, width }).lineCount <= lineCount)
    while (width - tooNarrow > 0.002) {
      const middle = (tooNarrow + width) / 2;
      if (textFit({ ...text, width: middle }).lineCount > lineCount) tooNarrow = middle;
      else width = middle;
    }
  return onCanvas(before, snug(withWholeWords({ ...text, width }, widest), canvas), canvas);
}

/** The text in another size. Its lines stay the same until it fills the canvas, and then break earlier. `before` is from when the slider was pressed. */
export function withSize(before: CollageText, size: number, canvas: CanvasSize): CollageText {
  if (before.titleAt) return { ...before, size };
  if (usesItsRoom(before)) return onCanvas(before, asWideAsNeeded({ ...before, size }), canvas);
  const width = Math.min(Math.max(WIDEST, before.width), (before.width * size) / before.size);
  const text = { ...before, size, width };
  return onCanvas(before, { ...text, width: Math.max(width, textFit(text).widthForWords) }, canvas);
}

/** The text moved back onto the canvas if it is larger than `before`. A title has its place already. */
export function onCanvas(before: CollageText, text: CollageText, canvas: CanvasSize): CollageText {
  if (text.titleAt) return text;
  return { ...text, ...placeOnCanvas(textFrame(before, canvas), canvas, textFrame(text, canvas), canvas) };
}

/** The texts for another canvas. A text takes more of the height of a flatter one. The same list if none has to move. */
export function onOtherCanvas(texts: readonly CollageText[], before: CanvasSize, canvas: CanvasSize): readonly CollageText[] {
  return texts.reduce((all, text) => changeText(all, text.id, placeOnCanvas(textFrame(text, before), before, textFrame(text, canvas), canvas)), texts);
}

/** The text with a frame just as wide as its lines, so that the handles are at the letters. Nothing moves. */
export function snug(text: CollageText, canvas: CanvasSize): CollageText {
  const width = Math.min(Math.max(textFit(text).width, textLimits.minWidth), textLimits.maxWidth);
  const lost = text.width - width;
  if (text.align === "center" || lost === 0) return { ...text, width };
  const by = (text.align === "left" ? -lost : lost) / 2;
  const turn = (text.angle * Math.PI) / 180;
  return { ...text, width, x: text.x + by * Math.cos(turn), y: text.y + (by * Math.sin(turn) * canvas.width) / canvas.height };
}

/** Texts whose size and width were chosen while another font could stand in for theirs. */
const fittedOnScreen = new Set<string>();
const shapeOf = ({ id, words, font, size, width }: CollageText) => JSON.stringify([id, words, font, size, width]);
const onScreen = new WeakMap<CollageText, { readonly key: string; readonly text: CollageText }>();

/** From now on, `withWordsWhole` makes room for its words as long as nobody changes its shape. What is kept stays as it is. */
export function fitOnScreen(text: CollageText): void {
  fittedOnScreen.add(shapeOf(text));
}

/** The text as it is drawn: with room for its longest word, which another font could have made shorter. The same one until its font arrives. */
export function withWordsWhole(text: CollageText, canvas: CanvasSize): CollageText {
  if (fittedOnScreen.size === 0 || text.titleAt) return text;
  const key = [canvas.width, canvas.height, loadedFileCount(), fittedOnScreen.size].join(" ");
  const last = onScreen.get(text);
  if (last?.key === key) return last.text;
  let fitted = text;
  if (fittedOnScreen.has(shapeOf(text)) && hasTextFonts([text])) {
    const whole = withWholeWords(text, Math.max(WIDEST, text.width));
    if (whole !== text) fitted = onCanvas(text, whole, canvas);
  }
  onScreen.set(text, { key, text: fitted });
  return fitted;
}

/** The text made wide enough for its longest word, or smaller when that is too wide. */
export function withWholeWords(text: CollageText, widest: number): CollageText {
  const { widthForWords } = textFit(text);
  if (widthForWords <= text.width + 1e-9) return text; // Sizes are rounded.
  const width = Math.min(widest, widthForWords);
  return { ...text, width, size: Math.max(textLimits.minSize, (text.size * width) / widthForWords) };
}
