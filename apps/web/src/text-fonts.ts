import { hasScripts } from "@quilto/engine";
import type { CollageText, TextFont } from "@quilto/engine";
import { createLaterCode } from "./later-code.ts";

/** How a font is drawn. Lengths are shares of the text's size. */
export interface FontShape {
  /** For the panel. */
  readonly name: string;
  readonly weight: number;
  /** Used for letters the font doesn't have. Every device has it, but not the same one everywhere. */
  readonly fallback: "sans-serif" | "serif" | "monospace";
  /** Makes lowercase letters about as tall in every font, so another font doesn't look like another size. */
  readonly size: number;
  readonly lineHeight: number;
  /** From the middle of a line down to where its letters stand. */
  readonly baseline: number;
  /** Makes thin letters bolder inside an outline, which would swallow them. */
  readonly bolder: number;
}

export const fontShapes: Readonly<Record<TextFont, FontShape>> = {
  montserrat: { name: "Montserrat", weight: 700, fallback: "sans-serif", size: 0.96, lineHeight: 1.12, baseline: 0.32, bolder: 0 },
  oswald: { name: "Oswald", weight: 600, fallback: "sans-serif", size: 0.95, lineHeight: 1.18, baseline: 0.36, bolder: 0 },
  fraunces: { name: "Fraunces", weight: 700, fallback: "serif", size: 1.06, lineHeight: 1.2, baseline: 0.33, bolder: 0 },
  "cormorant-garamond": { name: "Cormorant Garamond", weight: 700, fallback: "serif", size: 1.22, lineHeight: 1.2, baseline: 0.33, bolder: 0.03 },
  "shantell-sans": { name: "Shantell Sans", weight: 700, fallback: "sans-serif", size: 0.96, lineHeight: 1.16, baseline: 0.32, bolder: 0 },
  caveat: { name: "Caveat", weight: 700, fallback: "sans-serif", size: 1.25, lineHeight: 1.18, baseline: 0.32, bolder: 0.03 },
  pacifico: { name: "Pacifico", weight: 400, fallback: "sans-serif", size: 0.98, lineHeight: 1.4, baseline: 0.29, bolder: 0.03 },
  "courier-prime": { name: "Courier Prime", weight: 700, fallback: "monospace", size: 1.08, lineHeight: 1.16, baseline: 0.29, bolder: 0 },
  "dancing-script": { name: "Dancing Script", weight: 700, fallback: "sans-serif", size: 1.2, lineHeight: 1.2, baseline: 0.32, bolder: 0.03 },
  kalam: { name: "Kalam", weight: 700, fallback: "sans-serif", size: 0.94, lineHeight: 1.2, baseline: 0.32, bolder: 0 },
  anton: { name: "Anton", weight: 400, fallback: "sans-serif", size: 0.82, lineHeight: 1.14, baseline: 0.34, bolder: 0 },
  "bebas-neue": { name: "Bebas Neue", weight: 400, fallback: "sans-serif", size: 1.05, lineHeight: 1.08, baseline: 0.37, bolder: 0 },
  "abril-fatface": { name: "Abril Fatface", weight: 400, fallback: "sans-serif", size: 1.04, lineHeight: 1.2, baseline: 0.33, bolder: 0 },
  righteous: { name: "Righteous", weight: 400, fallback: "sans-serif", size: 0.96, lineHeight: 1.16, baseline: 0.32, bolder: 0 },
};

/** Which letters are in each file of a font, so only the files that a text needs are read. */
const LETTERS: Readonly<Record<string, string>> = {
  latin: "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD",
  "latin-ext": "U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF",
  cyrillic: "U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116",
  "cyrillic-ext": "U+0460-052F,U+1C80-1C8A,U+20B4,U+2DE0-2DFF,U+A640-A69F,U+FE2E-FE2F",
  vietnamese: "U+0102-0103,U+0110-0111,U+0128-0129,U+0168-0169,U+01A0-01A1,U+01AF-01B0,U+0300-0301,U+0303-0304,U+0308-0309,U+0323,U+0329,U+1EA0-1EF9,U+20AB",
};

/** One font for many words. With the sign, Hindi and Bengali letters go with it, as with `ownLetters`. */
export type FontForAll = TextFont | `${TextFont}+`;
export const fontForAll = (font: TextFont, ownLetters: true | undefined): FontForAll => (ownLetters ? `${font}+` : font);
export const inFont = (font: FontForAll): Pick<WordsInFont, "font" | "ownLetters"> => (font.endsWith("+") ? { font: font.slice(0, -1) as TextFont, ownLetters: true } : { font: font as TextFont });
export const shapesOf = (font: FontForAll) => fontShapes[inFont(font).font];

/** `ownLetters` says that Hindi and Bengali ones go with the font. */
export type WordsInFont = Pick<CollageText, "font" | "words" | "ownLetters">;
type ScriptsCode = typeof import("./script-letters.ts");
type ScriptLetters = ReturnType<ScriptsCode["createScriptLetters"]>;

/** Only looked up when a text needs one: tests outside the browser have no such list. */
const files = () => import.meta.glob<string>("./fonts/text/*.woff2", { query: "?url&no-inline", import: "default", eager: true });

/** The page's or the worker's fonts. */
const known: FontFaceSet = "document" in globalThis ? document.fonts : (globalThis as unknown as { fonts: FontFaceSet }).fonts;
/** By font and by letters, as in `LETTERS`. */
const faces = new Map<string, FontFace>();

/** Goes up when letters that were drawn with the device's fonts can be drawn with ours, also when another file fails. */
export const loadedFileCount = () => Array.from(faces.values()).filter(({ status }) => status === "loaded").length;

/** Words that get this font. */
export const wordsIn = (font: TextFont, words: string): WordsInFont => ({ font, words, ownLetters: hasScripts(words) || undefined });

/** Whether these texts are drawn with our fonts now, as far as those have their letters. The browser isn't asked, because Safari also says so when a file could not be read. */
export function hasTextFonts(texts: readonly WordsInFont[]): boolean {
  return texts.every((text) => !text.ownLetters || (scripts && scriptsOf(text).every(isScriptThere))) && texts.every(({ font, words }) => faces.has(`${font} latin`) && Object.entries(LETTERS).every(([letters, unicodeRange]) => {
    const face = faces.get(`${font} ${letters}`);
    return !face || face.status === "loaded" || !Array.from(words).some((letter) => isInRange(letter, unicodeRange));
  }));
}

/** Whether a file that one of these texts needs could not be read, and nothing asks for it now. */
export const isFontMissing = (texts: readonly WordsInFont[]): boolean => texts.some((text) => text.ownLetters && (scripts ? scriptsOf(text).some((name) => faces.get(`${name} script`)?.status === "error") : scriptsFailedAfter === comeBacks)) || texts.some(({ font, words }) => Object.entries(LETTERS).some(([letters, unicodeRange]) =>
  faces.get(`${font} ${letters}`)?.status === "error" && Array.from(words).some((letter) => isInRange(letter, unicodeRange))));

/** The files that these texts can be drawn with now, or without `texts` all that are here, for `readFontFiles`. */
export function loadedFontFiles(texts?: readonly WordsInFont[]): readonly string[] {
  const fonts = texts && new Set<string>(texts.flatMap((text) => [text.font, ...scriptsOf(text)]));
  return Array.from(faces).filter(([name, { status }]) => status === "loaded" && (!fonts || fonts.has(name.split(" ")[0]!))).map(([name]) => name);
}

/** The address of one of `loadedFontFiles`. */
export function fontAddress(name: string): string {
  const [font, letters] = name.split(" ") as [string, string];
  return letters === "script" ? scripts!.addressOf(font) : files()[`./fonts/text/${font}-${letters}.woff2`]!;
}

/**
 * For the worker that saves: reads exactly the files that the page has, so texts come out as on screen, also those whose
 * font could not be loaded there.
 * `addresses` are by the names from `loadedFontFiles`.
 */
export async function readFontFiles(addresses: ReadonlyMap<string, string>): Promise<void> {
  await Promise.all(Array.from(addresses, async ([name, address]) => {
    const [font, letters] = name.split(" ") as [TextFont, string];
    const response = await fetch(address);
    if (!response.ok) throw new Error("A font file could not be read");
    const file = await response.arrayBuffer();
    const face = letters === "script" ? new FontFace(familyOfScript(font), file) : new FontFace(familyOf(font), file, { weight: `${fontShapes[font].weight}`, unicodeRange: LETTERS[letters]! });
    known.add(await face.load());
    faces.set(name, face);
  }));
}

/** The CSS font for a text size of 100 pixels. The family name is our own, so a font of that name on the device is never used instead. */
export function cssFont(font: TextFont): string {
  const { weight, fallback, size } = fontShapes[font];
  return `${weight} ${size * 100}px ${familyOf(font)}, ${fallback}`;
}

const familyOf = (font: TextFont) => `quilto-${font}`;
/** For a part of the page that shows these words. */
export const familiesFor = (text: WordsInFont): string => [familyOf(text.font), ...scriptsOf(text).map(familyOfScript), fontShapes[text.font].fallback].join(", ");
const familyOfScript = (name: string) => `quilto-script-${name}`;

/** How Hindi and Bengali letters are drawn. The page only gets it when a text has some. */
let scripts: ScriptLetters | undefined;
let scriptsFailedAfter: number | undefined;
const importScripts = createLaterCode(() => import("./script-letters.ts"));
/** A worker brings the code along. */
export function useScripts(code: ScriptsCode): void {
  scripts = code.createScriptLetters(forScripts);
}

const isScriptThere = (name: string): boolean => faces.get(`${name} script`)?.status === "loaded";
const scriptsOf = (text: WordsInFont): readonly string[] => (text.ownLetters && scripts?.facesOf(text)) || [];
/** Unset where the font alone draws all letters, or the device those that it lacks. */
export const scriptLettersFor = ({ ownLetters }: Pick<CollageText, "ownLetters">): ScriptLetters | undefined => (ownLetters ? scripts : undefined);

async function loadScripts(texts: readonly WordsInFont[], retries: boolean): Promise<void> {
  if (!scripts) {
    if (scriptsFailedAfter === comeBacks && !retries) throw new Error("Letters can't be loaded");
    const askedAfter = comeBacks;
    try {
      useScripts(await importScripts());
    } catch (error) {
      scriptsFailedAfter = askedAfter;
      onFontFile(() => false);
      throw error;
    }
  }
  await scripts!.loadFaces(texts, retries);
}

/**
 * Reads the font files that these texts need. Before that, they are drawn with the device's fonts.
 * It fails when a file can't be read. That file is asked for again only with `retries`, for something the person does
 * about it or a connection that is back, or when `noteComeBack` was called since.
 */
export async function loadTextFonts(texts: readonly WordsInFont[], retries = false): Promise<void> {
  const inScripts = texts.filter(({ ownLetters }) => ownLetters);
  const words = new Map<TextFont, string>();
  for (const text of texts) words.set(text.font, (words.get(text.font) ?? "") + text.words);
  await Promise.all([inScripts.length > 0 && loadScripts(inScripts, retries), ...Array.from(words, async ([font, words]) => {
    addFaces(font, (face) => failedBeforeComeBack(face) || (retries && face.status === "error"));
    for (const face of facesOf(font)) if (face.status !== "loading") askedAfter.set(face, comeBacks);
    // Each file is asked for once more at most for each time the person came back, so this ends.
    for (let isThere = false; !isThere; ) {
      const asked = facesOf(font);
      const canAskAgain = () => facesOf(font).some((face) => failedBeforeComeBack(face) || !asked.includes(face)); // Another call can already have asked again.
      isThere = await known.load(cssFont(font), words).then(() => true, async (error: unknown) => {
        if (canAskAgain()) return false;
        // Another file can still be on its way since before the person came back, and fail only now.
        await Promise.allSettled(facesOf(font).filter((face) => face.status === "loading" && askedAfter.get(face)! < comeBacks).map((face) => face.loaded));
        if (!canAskAgain()) throw error;
        return false;
      });
      addFaces(font, failedBeforeComeBack);
    }
  })]);
}

/** Whether any of these texts has a letter that is drawn from the file. */
type HasLettersIn = (texts: readonly WordsInFont[]) => boolean;
let onFontFile = (_hasLettersIn: HasLettersIn) => {};
/** `run` is called each time a file has arrived, also when others of its font are missing or still on their way, and when one has failed, which no text has letters in. */
export function listenForFontFiles(run: (hasLettersIn: HasLettersIn) => void): void {
  onFontFile = run;
}

function isInRange(letter: string, unicodeRange: string): boolean {
  const code = letter.codePointAt(0)!;
  return unicodeRange.split(",").some((range) => {
    const [from, to = from] = range.slice("U+".length).split("-").map((hex) => parseInt(hex, 16)) as [number, number?];
    return code >= from && code <= to;
  });
}

let comeBacks = 0;
/** How often the person had come back when a file was asked for. */
const askedAfter = new WeakMap<FontFace, number>();
const failedBeforeComeBack = (face: FontFace) => face.status === "error" && askedAfter.get(face)! < comeBacks;
const facesOf = (font: TextFont) => Object.keys(LETTERS).flatMap((letters) => faces.get(`${font} ${letters}`) ?? []);

/** The person is back at the texts, or the connection is back. A file that is still on its way and fails after this is asked for once more. */
export function noteComeBack(): void {
  comeBacks++;
}

/** Those that aren't there, and new ones instead of those that are `replaced`. */
function addFaces(font: TextFont, replaced: (face: FontFace) => boolean): void {
  for (const [letters, unicodeRange] of Object.entries(LETTERS)) {
    if (!fontAddress(`${font} ${letters}`)) continue;
    addFace(`${font} ${letters}`, familyOf(font), { weight: `${fontShapes[font].weight}`, unicodeRange }, replaced, (texts) => texts.some((text) => text.font === font && Array.from(text.words).some((letter) => letter !== "\n" && isInRange(letter, unicodeRange))));
  }
}

/** One file, unless it is there. */
function addFace(name: string, family: string, descriptors: FontFaceDescriptors, replaced: (face: FontFace) => boolean, hasLettersIn: HasLettersIn): FontFace {
  const added = faces.get(name);
  if (added && !replaced(added)) return added;
  if (added) known.delete(added); // It never tries again.
  const face = new FontFace(family, `url(${JSON.stringify(fontAddress(name))})`, descriptors);
  known.add(face);
  void face.loaded.then(() => onFontFile(hasLettersIn), () => onFontFile(() => false));
  askedAfter.set(face, comeBacks);
  faces.set(name, face);
  return face;
}

const forScripts = { addFace, cssFont, failedBeforeComeBack, familyOfScript, isScriptThere };
export type FontsForScripts = typeof forScripts;
