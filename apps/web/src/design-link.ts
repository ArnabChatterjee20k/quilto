import { DESIGN_START } from "./design-address.ts";
import { charactersIn, isSame, needsDrawing, stickerLimits, textLimits } from "@quilto/engine";
import type { CollageSticker, CollageText, ShapeLayout, WordDrawing } from "@quilto/engine";
import { isTooDeep } from "./collage-file.ts";
import { startingChoices, withoutThings } from "./collage-choices.ts";
import type { CollageChoices } from "./collage-choices.ts";
import { formatFor, isTooNew, readCollage, writtenDown } from "./kept-collage.ts";
import { changesFrom, lookIn, namedOf, newLookId, readLook } from "./saved-looks.ts";
import type { SavedLook } from "./saved-looks.ts";
import { animeStylesIn, canDrawAnime } from "./anime-styles.ts";
import type { AnimeStyleId } from "./anime-styles.ts";

/** Longer ones are cut off by some messengers. */
export const LONGEST_LINK = 8000;
/** What a link can unpack to is far more than any design has. Unpacking stops here. */
const MOST_BYTES = 200_000;

/** Everything about how a collage looks, without its photos. */
export interface Design {
  readonly look: SavedLook;
  readonly size: CollageChoices["size"];
  readonly stickers: CollageChoices["stickers"];
  /** Only when the person who shared it wanted that. */
  readonly texts: CollageChoices["texts"];
  readonly frameWords: CollageChoices["frameWords"];
  /** To be drawn over the photos of whoever opens it. */
  readonly animeStyles: readonly AnimeStyleId[];
  /** What this Quilto can't use of it, in the person's words. */
  readonly lost: readonly string[];
  readonly isFromNewer: boolean;
}

export type OpenedLink = { readonly kind: "design"; readonly design: Design } | { readonly kind: "damaged" };

/** Whether somebody wrote words that are part of the design. */
export function hasWords({ texts, stickers, frameWords, layout }: CollageChoices): boolean {
  return texts.length > 0 || stickers.some(({ words }) => words) || Object.keys(frameWords).length > 0 || (layout.kind === "shape" && Boolean(layout.words));
}


/** The part of the address after the page's own. */
export async function designLink(choices: CollageChoices, withWords: boolean): Promise<string> {
  const { layout, size, frameWords, animeStyles } = choices;
  const { background, ...look } = lookIn(choices);
  const stickers = choices.stickers.map(({ words, ...sticker }, i) => ({ ...sticker, id: `${i}`, ...(words && withWords && { words }) }));
  const written = writtenDown({
    ...look, ...(background.kind !== "image" && { background }), size, stickers,
    texts: withWords ? choices.texts.map((text, i) => ({ ...text, id: `${i}` })) : look.texts,
  } as unknown as CollageChoices);
  const words = withWords && layout.kind === "shape" ? layout.words : undefined;
  const text = JSON.stringify({
    format: formatFor(written), choices: inShort(written), ...(withWords && { withWords }), ...(words && { words }), ...(animeStyles.length > 0 && { animeStyles }), ...(withWords && Object.keys(frameWords).length > 0 && { frameWords }),
  });
  return DESIGN_START + asLetters(await through(new Blob([text]), new CompressionStream("deflate-raw"), Infinity));
}

/** Checks a link as strictly as a file from a stranger. Never throws. Nothing of it is run or fetched. `drawWord` is for letters that only a font can draw: a link has no room for how they look. */
export async function openDesignLink(hash: string, drawWord: (words: string) => Promise<WordDrawing | undefined> = async () => undefined): Promise<OpenedLink> {
  try {
    if (hash.length > LONGEST_LINK) return { kind: "damaged" };
    const bytes = await through(new Blob([fromLetters(hash.slice(DESIGN_START.length))]), new DecompressionStream("deflate-raw"), MOST_BYTES);
    if (isTooDeep(bytes)) return { kind: "damaged" };
    const value: unknown = JSON.parse(new TextDecoder().decode(bytes)), words = wordInShape(value);
    const read = readDesign(value, words !== undefined && needsDrawing(words) ? await drawWord(words).catch(() => undefined) : undefined);
    return read ? { kind: "design", design: read } : { kind: "damaged" };
  } catch {
    return { kind: "damaged" };
  }
}

/** What the photos form, as far as a collage can have it. */
function wordInShape(value: unknown): string | undefined {
  const { withWords, words } = value as Readonly<Record<string, unknown>>;
  return withWords === true && typeof words === "string" ? charactersIn(words).join("") : undefined;
}

function readDesign(value: unknown, drawn: WordDrawing | undefined): Design | undefined {
  const { format, choices, withWords, frameWords, animeStyles: wantedStyles } = value as Readonly<Record<string, unknown>>;
  if (typeof choices !== "object" || choices === null || Array.isArray(choices)) return undefined;
  const { size, stickers, texts, ...look } = { ...usual, ...choices } as Readonly<Record<string, unknown>>;
  const read = readLook({ id: newLookId(), name: "A design from a link", format, choices: { ...look, ...(withWords !== true && texts !== undefined && { texts }) } });
  if (!read) return undefined;
  const words = wordInShape(value);
  // What a look has no part in, read like a kept collage.
  const layout = read.choices.layout;
  const others = readCollage({ format: 1, choices: {
    ...startingChoices, ...(size !== undefined && { size }), ...(stickers !== undefined && { stickers }), ...(withWords === true && { texts, frameWords: frameWords ?? {} }),
    ...(withWords === true && layout?.kind === "shape" && { layout: { ...layout, words, drawn } }),
  } }, new Set());
  if (others.kind !== "collage") return undefined;
  const { choices: found } = others, ownWords = found.layout.kind === "shape" ? found.layout.words : undefined;
  const animeStyles = animeStylesIn(wantedStyles).filter(canDrawAnime);
  const isNewer = typeof format === "number" && isTooNew(format);
  const lost = [...read.lost, ...(layout?.kind === "shape" && words && needsDrawing(words) && !drawn ? ["word"] : []), ...(Array.isArray(stickers) && found.stickers.length < stickers.length ? ["some stickers"] : []), ...(withWords === true && Array.isArray(texts) && found.texts.length < texts.length ? ["some texts"] : []), ...(Array.isArray(wantedStyles) && animeStyles.length < wantedStyles.length ? ["some anime styles"] : [])];
  return {
    look: ownWords ? { ...read, choices: { ...read.choices, layout: { ...(layout as ShapeLayout), words: ownWords, ...(drawn && { drawn }) } } } : read,
    size: found.size, stickers: found.stickers, texts: withWords === true ? found.texts : [], frameWords: found.frameWords, animeStyles, lost, isFromNewer: isNewer,
  };
}

const FROM_DESIGN = "design";
/** The id tells which words it came with. With others, it is the person's own by now. */
const markFor = (words: string) => `${FROM_DESIGN}-${Array.from(words).reduce((sum, letter) => (Math.imul(sum, 31) + letter.codePointAt(0)!) >>> 0, 7).toString(36)}-`;
const wordsOf = ({ words = "" }: { readonly words?: string | { readonly text: string } }) => (typeof words === "string" ? words : words.text);
const asFromDesign = <Thing extends CollageText | CollageSticker>(thing: Thing): Thing => ({ ...thing, id: markFor(wordsOf(thing)) + crypto.randomUUID() });
const isFromDesign = (thing: CollageText | CollageSticker) => thing.id.startsWith(markFor(wordsOf(thing)));

/** What changes when a collage gets this design. What came with another one goes, and so nothing is there twice when it is the same. Its own texts and stickers stay under the new ones. The small things of a preset only lie on what they came with. */
export function changesFromDesign({ look, size, texts, stickers, frameWords }: Design, current: CollageChoices, photoCount: number): Partial<CollageChoices> {
  const own = current.texts.filter((text) => !isFromDesign(text)), next = { ...current, size, texts: own };
  const changes = changesFrom(look, next, photoCount), { keepLayout, keepBackground } = current;
  return {
    ...changes, size, presetId: null,
    texts: [...(changes.texts ?? own), ...texts.map(asFromDesign)].slice(0, textLimits.texts),
    stickers: [...(keepLayout && keepBackground ? current.stickers : withoutThings(current.stickers)).filter((sticker) => !isFromDesign(sticker)), ...(keepLayout || keepBackground ? withoutThings(stickers) : stickers).map(asFromDesign)].slice(0, stickerLimits.stickers),
    frameWords: { ...current.frameWords, ...frameWords },
  };
}

/** The lost parts, for a sentence. */
export const lostOf = ({ lost }: Design): readonly string[] => namedOf(lost);

/** What a link leaves out. If a later Quilto starts otherwise, this has to stay as it is, or older links would look different. */
const usual: Readonly<Record<string, unknown>> = { ...lookIn(startingChoices), size: startingChoices.size, stickers: startingChoices.stickers };

/** Without what is usual. Colors and lengths have no more digits than the eye can tell. */
function inShort(choices: CollageChoices): unknown {
  const short = Object.fromEntries(Object.entries(choices).filter(([part, value]) => value !== undefined && !isSame(value, usual[part])));
  return JSON.parse(JSON.stringify(short, (_, value: unknown) => (typeof value === "number" ? Number(value.toPrecision(5)) : value)));
}

/** Stops with an error once there are more than `most` bytes. */
async function through(blob: Blob, change: CompressionStream | DecompressionStream, most: number): Promise<Uint8Array<ArrayBuffer>> {
  const reader = blob.stream().pipeThrough(change as unknown as TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>).getReader();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  for (let count = 0; ; ) {
    const { done, value } = await reader.read();
    if (done) return new Uint8Array(await new Blob(parts).arrayBuffer());
    count += value.length;
    if (count > most) {
      void reader.cancel().catch(() => undefined);
      throw new RangeError("Too large");
    }
    parts.push(value);
  }
}

const asLetters = (bytes: Uint8Array) => btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join("")).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
const fromLetters = (letters: string) => Uint8Array.from(atob(letters.replaceAll("-", "+").replaceAll("_", "/")), (letter) => letter.charCodeAt(0));
