import { hasScripts, isSame } from "@quilto/engine";
import type { Background, CollageText } from "@quilto/engine";
import { colorsOf } from "./background-choices.ts";
import { scrollInRow } from "./settings.ts";
import { drawTexts, textFit } from "./text-drawing.ts";
import { loadedFileCount, loadTextFonts } from "./text-fonts.ts";
import { firstWords, hasChosenColor, isBareByChoice, lookNameOf, lookOn, textLooks } from "./text-looks.ts";
import type { TextLookName } from "./text-looks.ts";

/** CSS pixels. */
const TILE = { width: 96, height: 52 };
const PIXELS_PER_CSS_PIXEL = 2;
/** Between dark and light, like most photos. */
const LIKE_A_PHOTO = ["#93a9b3", "#5d7480", "#3f4d52"];
const names = Object.keys(textLooks) as TextLookName[];
export interface TextLookRow {
  /** `background` is what is behind the text, or undefined when that can be a photo. */
  show(text: CollageText, background: Background | undefined): void;
  /** Its section was opened: nothing is drawn or loaded before. This also asks again for fonts that failed. */
  open(): void;
}

/** The looks that a text can get with one tap, each drawn with its own words as they come out on the collage. */
export function createTextLookRow(row: HTMLElementTagNameMap["ui-segmented-control"], isOpen: () => boolean, onChoose: (name: TextLookName) => void): TextLookRow {
  const tiles = names.map((name) => {
    const item = document.createElement("ui-segmented-control-item");
    item.value = name;
    const picture = document.createElement("canvas");
    [picture.width, picture.height] = [TILE.width * PIXELS_PER_CSS_PIXEL, TILE.height * PIXELS_PER_CSS_PIXEL];
    item.append(picture, textLooks[name].name);
    return { name, item, picture };
  });
  row.append(...tiles.map(({ item }) => item));
  row.addEventListener("valuechange", ({ detail }) => onChoose(detail.value as TextLookName));
  let drawnFor = "";
  let wasOpened = false;
  let marked: string | undefined;

  /** As after choosing another look. */
  const lettersOf = (words: string) => (hasScripts(words) ? { ownLetters: true as const } : {});

  function load(words: string, retries: boolean): void {
    void loadTextFonts(names.map((name) => ({ font: textLooks[name].on("photo").font, words, ...lettersOf(words) })), retries).catch(() => undefined); // Until then, and if it fails, in the device's fonts.
  }

  function draw(text: CollageText, words: string, background: Background | undefined): void {
    for (const { name, picture } of tiles) {
      const context = picture.getContext("2d")!;
      const { width, height } = picture;
      const colors = background ? colorsOf(background).map(([red, green, blue]) => `rgb(${red * 255} ${green * 255} ${blue * 255})`) : LIKE_A_PHOTO;
      const behind = context.createLinearGradient(0, 0, width, height);
      colors.forEach((color, i) => behind.addColorStop(colors.length === 1 ? 0 : i / (colors.length - 1), color));
      context.fillStyle = behind;
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.fillRect(0, 0, width, height);
      const sample: CollageText = { ...text, ...lookOn(name, background), words, ...lettersOf(words), x: 0.5, y: 0.5, width: 1.5, size: 0.2, angle: 0, align: "center" };
      // As large as the tile lets it be, but short words no larger than others.
      const size = Math.min(0.2, (0.2 * 0.97) / textFit(sample).widthForLines);
      drawTexts(context, [{ ...sample, size, width: 1 }], picture, { scale: 1, offsetX: 0, offsetY: 0 });
    }
  }

  return {
    show(text, background) {
      const name = isBareByChoice(text, background) ? undefined : lookNameOf(text);
      const isAsHere = !hasChosenColor(text) || (name && isSame(lookOn(name, background).color, text.color));
      const current = isAsHere ? name : undefined; // So it can be chosen again.
      if (row.value !== (current ?? null)) row.value = current ?? null;
      if (!wasOpened || !isOpen()) return;
      if (current !== marked) {
        marked = current;
        if (current) scrollInRow(row, tiles.find(({ name }) => name === current)!.item);
      }
      const words = firstWords(text.words);
      const needed = JSON.stringify([words, background && [background.kind, colorsOf(background)], loadedFileCount()]);
      if (needed === drawnFor) return;
      if (JSON.parse(drawnFor || "[]")[0] !== words) load(words, false);
      drawnFor = needed;
      draw(text, words, background);
    },
    open() {
      wasOpened = true;
      if (drawnFor) load(JSON.parse(drawnFor)[0] as string, true);
      drawnFor = "";
    },
  };
}
