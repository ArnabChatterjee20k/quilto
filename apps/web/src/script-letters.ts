import type { Script, TextFont } from "@quilto/engine";
import type { FontsForScripts, WordsInFont } from "./text-fonts.ts";

/** The letters of a script that go with one of our fonts. Lengths are shares of the text's size. */
export interface ScriptFont {
  /** Of its file, too. */
  readonly name: `${Face}-${Script}`;
  readonly size: number;
  /** Beside heavy letters, thin ones look too light. */
  readonly bolder: number;
}

type Face = "plain" | "round" | "serif" | "hand";

const faceFor: Readonly<Record<TextFont, Face>> = {
  montserrat: "plain", oswald: "plain", "courier-prime": "plain", "bebas-neue": "plain",
  "shantell-sans": "round", anton: "round", righteous: "round",
  fraunces: "serif", "cormorant-garamond": "serif", "abril-fatface": "serif",
  caveat: "hand", pacifico: "hand", "dancing-script": "hand", kalam: "hand",
};
const sizes: Readonly<Record<Face, Readonly<Record<Script, number>>>> = {
  plain: { devanagari: 1, bengali: 1 }, round: { devanagari: 1, bengali: 1 }, serif: { devanagari: 1.05, bengali: 1.05 }, hand: { devanagari: 0.98, bengali: 1 },
};
const heavyWithSerifs: readonly TextFont[] = ["fraunces", "abril-fatface"];

/** Rare signs that a face lacks. */
const missing: Partial<Record<ScriptFont["name"], RegExp>> = {
  "plain-devanagari": /[\u0900\u0904\u090e\u0912\u0929\u0934\u093a\u093b\u0946\u094a\u094e\u094f\u0951-\u0957\u095f\u0971\u0973-\u097f]/,
  "hand-devanagari": /[\u0900\u0904\u090e\u0912\u0929\u0934\u093a\u093b\u0946\u094a\u094e\u094f\u0951-\u0957\u095f\u0971\u0973-\u097f]/,
  "plain-bengali": /[\u09f2\u09fc-\u09fe]/,
  "round-bengali": /[\u0980\u09f4-\u09f6\u09fb-\u09fe]/,
  "hand-bengali": /[\u0980\u09fb-\u09fe]/,
};

export function fontInScript(font: TextFont, script: Script): ScriptFont {
  const face = faceFor[font];
  return { name: `${face}-${script}`, size: sizes[face][script], bolder: heavyWithSerifs.includes(font) ? 0.02 : 0 };
}

/** Words that are drawn at once, with the font itself where `letters` is unset. */
export interface WordsPart {
  readonly words: string;
  readonly letters: ScriptFont | undefined;
}

/** Both scripts end a sentence with the same sign, which counts to the letters before it, like the signs that join letters or keep them apart. */
const IN_SCRIPT = /[\u0900-\u0963\u0966-\u097f][\u0900-\u097f\u200c\u200d]*|[\u0980-\u09ff][\u0964\u0965\u0980-\u09ff\u200c\u200d]*|[\u0964\u0965]+/g;

/** Where a face lacks a sign, the device draws the whole word, because letters from two fonts don't join. */
export function partsIn(words: string, font: TextFont): readonly WordsPart[] {
  const parts: WordsPart[] = [];
  const add = (words: string, letters?: ScriptFont) => {
    const last = parts.at(-1);
    if (!letters && last && !last.letters) parts[parts.length - 1] = { words: last.words + words, letters };
    else if (words) parts.push({ words, letters });
  };
  let before: Script | undefined;
  for (const word of words.split(/(\s+)/)) {
    const found = Array.from(word.matchAll(IN_SCRIPT), ({ 0: words, index }) => {
      before = words >= "\u0980" ? "bengali" : /^[\u0964\u0965]/.test(words) ? before : "devanagari";
      return { words, index, letters: before && fontInScript(font, before) };
    });
    let end = 0;
    if (!found.some(({ words, letters }) => letters && missing[letters.name]?.test(words))) {
      for (const { words, index, letters } of found) {
        add(word.slice(end, index));
        add(words, letters);
        end = index + words.length;
      }
    }
    add(word.slice(end));
  }
  return parts;
}

const files = () => import.meta.glob<string>("./fonts/scripts/*.woff2", { query: "?url&no-inline", import: "default", eager: true });
const addressOf = (name: string): string => files()[`./fonts/scripts/${name}.woff2`]!;

/** The names of the files that these words need, if they go with the font. */
const facesOf = ({ words, font, ownLetters }: WordsInFont): readonly string[] => (ownLetters ? partsIn(words, font).flatMap(({ letters }) => letters?.name ?? []) : []);

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type Reach = Pick<TextMetrics, "width" | "actualBoundingBoxLeft" | "actualBoundingBoxRight" | "actualBoundingBoxAscent" | "actualBoundingBoxDescent">;

/** It gets what it needs from `text-fonts.ts`, because importing that from here would make a file more for everybody. */
export function createScriptLetters({ addFace, cssFont, failedBeforeComeBack, familyOfScript, isScriptThere }: FontsForScripts) {
  /** Fails when one can't be read, which is asked for again only with `retries` or when the person came back since. */
  async function loadFaces(texts: readonly WordsInFont[], retries: boolean): Promise<void> {
    await Promise.all(Array.from(new Set(texts.flatMap(facesOf)), (name) =>
      addFace(`${name} script`, familyOfScript(name), {}, (face) => failedBeforeComeBack(face) || (retries && face.status === "error"), (texts) => texts.some((text) => facesOf(text).includes(name))).load()));
  }

  /** The letters of these scripts are never joined with others, so parts beside each other are as wide as together. Until a file is there, the device draws its letters. */
  function eachPart(context: Context, words: string, font: TextFont, use: (words: string, bolder: number) => void): void {
    for (const { words: part, letters } of partsIn(words, font)) {
      const own = letters && isScriptThere(letters.name) ? letters : undefined;
      context.font = own ? `400 ${own.size * 100}px ${familyOfScript(own.name)}` : cssFont(font);
      use(part, own ? own.bolder * 100 : 0);
    }
    context.font = cssFont(font);
  }

  /** As `measureText`, for a context that is prepared for this font. */
  function measureInParts(context: Context, words: string, font: TextFont): Reach {
    let width = 0;
    const reach = { left: -Infinity, right: -Infinity, up: -Infinity, down: -Infinity };
    eachPart(context, words, font, (part, bolder) => {
      const letters = context.measureText(part), more = bolder / 2;
      reach.left = Math.max(reach.left, letters.actualBoundingBoxLeft - width + more);
      reach.right = Math.max(reach.right, letters.actualBoundingBoxRight + width + more);
      reach.up = Math.max(reach.up, letters.actualBoundingBoxAscent + more);
      reach.down = Math.max(reach.down, letters.actualBoundingBoxDescent + more);
      width += letters.width;
    });
    if (reach.left === -Infinity) return context.measureText(words);
    return { width, actualBoundingBoxLeft: reach.left, actualBoundingBoxRight: reach.right, actualBoundingBoxAscent: reach.up, actualBoundingBoxDescent: reach.down };
  }

  /** As `fillText` or `strokeText` with `x` as the context's alignment says. */
  function writeInParts(context: Context, how: "fillText" | "strokeText", words: string, x: number, y: number, font: TextFont): void {
    const { lineWidth, strokeStyle, lineJoin, textAlign } = context;
    if (textAlign === "center" || textAlign === "right") x -= measureInParts(context, words, font).width * (textAlign === "center" ? 0.5 : 1);
    context.textAlign = "left";
    eachPart(context, words, font, (part, bolder) => {
      if (bolder > 0) {
        context.lineWidth = how === "strokeText" ? lineWidth + bolder : bolder;
        if (how === "fillText") [context.strokeStyle, context.lineJoin] = [context.fillStyle, "round"];
        context.strokeText(part, x, y);
        [context.lineWidth, context.strokeStyle, context.lineJoin] = [lineWidth, strokeStyle, lineJoin];
      }
      if (bolder === 0 || how === "fillText") context[how](part, x, y);
      x += context.measureText(part).width;
    });
    context.textAlign = textAlign;
  }

  return { addressOf, facesOf, loadFaces, measureInParts, writeInParts };
}
