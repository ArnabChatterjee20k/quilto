import { lettersOf, splitLetters } from "@quilto/engine";
import type { ShapeLayout } from "@quilto/engine";
import { newestShape } from "./collage-choices.ts";
import type { CollageChoices } from "./collage-choices.ts";

/** With fewer photos for each heart, star or letter, it is hard to tell what they form. */
const PHOTOS_FOR_EACH = 5;
/** A star or letters have narrow parts, where fewer photos become strips of faces. */
const LEAST_WHERE_NARROW = 10;

/** From how many photos on a shape looks good. */
export function photosFor(shape: ShapeLayout): number {
  const figures = shape.form === "letters" ? splitLetters(lettersOf(shape)).length : 1;
  return Math.max(shape.form === "letters" || shape.form === "star" ? LEAST_WHERE_NARROW : 0, figures * PHOTOS_FOR_EACH);
}

/** What to say when there are fewer. */
export function noteForFew({ layout }: Pick<CollageChoices, "layout">, photoCount: number): string | undefined {
  if (layout.kind !== "shape" || photoCount === 0 || photoCount >= photosFor(layout)) return undefined;
  return `${layout.form === "letters" ? `“${lettersOf(layout)}”` : `A${layout.form === "arrow" ? "n" : ""} ${layout.form}`} looks best with ${photosFor(layout)} photos or more.`;
}

/** As somebody chose it last, see `noteShape`. */
let last: ShapeLayout = { kind: "shape", form: "heart", isTall: true };
let lastWords: Pick<ShapeLayout, "words" | "drawn"> = {};

/** Call it with every change. */
export function noteShape({ layout }: Pick<CollageChoices, "layout">): void {
  if (layout.kind !== "shape") return;
  const { order, ...shape } = layout;
  last = shape;
  if (layout.words !== undefined) lastWords = { words: layout.words, drawn: layout.drawn };
}

/** As it was the last time. */
export const shapeToStart = (): ShapeLayout => ({ ...last, ...newestShape(last.form) });

/** What the person wrote before, if anything. */
export const wordsToStart = () => lastWords;

/** Letters that come with a preset say what the person wrote before, if anything. */
export function withOwnLetters(choices: CollageChoices): CollageChoices {
  const { layout } = choices;
  return layout.kind === "shape" && layout.form === "letters" && layout.words === undefined && lastWords.words ? { ...choices, layout: { ...layout, ...lastWords } } : choices;
}
