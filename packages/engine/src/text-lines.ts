/** One line of a text, as it is drawn. */
export interface TextLine {
  /** Without the space at which the line was broken. */
  readonly words: string;
  /** In the unit of `measureWords`. */
  readonly width: number;
  /** The direction of the paragraph it belongs to, as for Arabic and Hebrew. */
  readonly rightToLeft: boolean;
}

/** Spaces that a line can break at. A no-break space is not one of them. */
const SPACE = /^[ \u1680\u2000-\u2006\u2008-\u200b\u205f\u3000]$/;
const HYPHEN = /^[-\u2010\u2012-\u2014]$/;
/** Chinese and Japanese have no spaces: a line can break between any two characters. So it can beside an emoji. */
const BREAKS_AROUND = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Bopomofo}\p{Script=Yi}\u3000-\u303f\uff00-\uff65\p{Emoji_Presentation}\ufe0f]/u;
const NEVER_FIRST = /^[)\]}»”’!?.,:;%…‥、。，．・：；！？）］｝〕〉》」』】〙〗〟ーぁぃぅぇぉっゃゅょゎゕゖァィゥェォッャュョヮヵヶ々〻ゝゞヽヾ〜～ๆฯ]/u;
/** Marks that stay with the word before them even after a space, as French writes them. Quotes are left out, because they can open too. */
const ENDS_PREVIOUS = /^[)\]}!?:;！？：；）］｝]/;
const NEVER_LAST = /[([{«“‘（［｛〔〈《「『【〘〖〝$€£¥￥]$/u;
const JOINS = /[\u00a0\u202f\u2007\u2060\ufeff]/;
/** Languages without spaces, where only a dictionary knows the words. */
const NEEDS_DICTIONARY = /[\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;
const RIGHT_TO_LEFT = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Adlam}\p{Script=Samaritan}\p{Script=Mandaic}\p{Script=Hanifi_Rohingya}]/u;

const MOST_EVEN_LINES = 4;

const characters = new Intl.Segmenter("und", { granularity: "grapheme" });
const dictionary = new Intl.Segmenter("und", { granularity: "word" });

/**
 * Breaks words into lines no wider than `room`. Our own rules, because browsers don't tell where they would break, and
 * the same lines are needed on screen and in the saved picture. A word that is too long for a line is broken anywhere.
 */
export function breakLines(words: string, room: number, measureWords: (words: string) => number): TextLine[] {
  const widths = new Map<string, number>();
  const measure = (words: string) => {
    const known = widths.get(words) ?? measureWords(words);
    widths.set(words, known);
    return known;
  };
  const usableRoom = room > 0 ? room : 0;
  return words.split("\n").flatMap((paragraph) => {
    const rightToLeft = RIGHT_TO_LEFT.test(paragraph.match(/\p{L}/u)?.[0] ?? "");
    return linesOf(paragraph, usableRoom, measure).map((line) => ({ words: line, width: measure(line), rightToLeft }));
  });
}

/** How wide a line has to be for no word to be broken, and for no paragraph to be. */
export function widthsNeeded(words: string, measureWords: (words: string) => number): { readonly word: number; readonly paragraph: number } {
  const needed = { word: 0, paragraph: 0 };
  for (const paragraph of words.split("\n")) {
    needed.paragraph = Math.max(needed.paragraph, measureWords(withoutEnd(paragraph)));
    for (const word of unbreakable(paragraph)) needed.word = Math.max(needed.word, measureWords(word));
  }
  return needed;
}

function unbreakable(paragraph: string): string[] {
  const places = [...breakPlaces(paragraph), paragraph.length];
  return places.map((place, i) => withoutEnd(paragraph.slice(places[i - 1] ?? 0, place)));
}

/** Lines of about the same length, so that no word is left alone on the last one. Long paragraphs fill their lines. */
function linesOf(paragraph: string, room: number, measure: (words: string) => number): string[] {
  const places = [...breakPlaces(paragraph), paragraph.length];
  const filled = filledLines(paragraph, places, room, measure);
  if (filled.length < 2 || filled.length > MOST_EVEN_LINES) return filled;
  let tooNarrow = Math.max(...unbreakable(paragraph).map(measure));
  if (tooNarrow > room) return filled; // A word is broken already.
  let lines = filled;
  let wideEnough = room;
  while (wideEnough - tooNarrow > room / 200) {
    const middle = (tooNarrow + wideEnough) / 2;
    const narrower = filledLines(paragraph, places, middle, measure);
    if (narrower.length > filled.length) tooNarrow = middle;
    else [lines, wideEnough] = [narrower, middle];
  }
  return lines;
}

function filledLines(paragraph: string, places: readonly number[], room: number, measure: (words: string) => number): string[] {
  const lines: string[] = [];
  const fits = (from: number, to: number) => measure(withoutEnd(paragraph.slice(from, to))) <= room;
  let start = 0;
  let end = 0; // The last place that fitted.
  for (const place of places) {
    if (fits(start, place)) {
      end = place;
      continue;
    }
    if (end > start) {
      lines.push(withoutEnd(paragraph.slice(start, end)));
      start = end;
    }
    if (!fits(start, place)) {
      for (const { index, segment } of characters.segment(paragraph.slice(end, place))) {
        const [from, to] = [end + index, end + index + segment.length];
        if (from > start && !SPACE.test(segment) && !fits(start, to)) {
          lines.push(withoutEnd(paragraph.slice(start, from)));
          start = from;
        }
      }
    }
    end = place;
  }
  lines.push(withoutEnd(paragraph.slice(start)));
  return lines;
}

/** Where a new line may start, as indexes in the paragraph. */
function breakPlaces(paragraph: string): number[] {
  const wordStarts = NEEDS_DICTIONARY.test(paragraph) ? new Set(Array.from(dictionary.segment(paragraph), ({ index }) => index)) : undefined;
  const places: number[] = [];
  let beforePrevious = " ";
  let previous = "";
  for (const { index, segment } of characters.segment(paragraph)) {
    if (previous && canBreak(beforePrevious, previous, segment, wordStarts?.has(index) ?? false)) places.push(index);
    beforePrevious = previous || " ";
    previous = segment;
  }
  return places;
}

function canBreak(beforePrevious: string, previous: string, next: string, startsWord: boolean): boolean {
  if (SPACE.test(next)) return false; // Spaces stay at the end of their line, where they don't count.
  if (SPACE.test(previous)) return !ENDS_PREVIOUS.test(next);
  if (JOINS.test(previous) || JOINS.test(next) || NEVER_FIRST.test(next) || NEVER_LAST.test(previous)) return false;
  if (HYPHEN.test(previous)) return !SPACE.test(beforePrevious) && /^\p{L}/u.test(next);
  if (NEEDS_DICTIONARY.test(previous) && NEEDS_DICTIONARY.test(next)) return startsWord;
  return BREAKS_AROUND.test(previous) || BREAKS_AROUND.test(next);
}

function withoutEnd(line: string): string {
  let end = line.length;
  while (end > 0 && SPACE.test(line[end - 1]!)) end--;
  return line.slice(0, end);
}
