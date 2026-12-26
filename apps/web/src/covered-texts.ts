import { changeText, isSame } from "@quilto/engine";
import type { CollageText } from "@quilto/engine";
import { canvasOf, textsOf } from "./collage-choices.ts";
import type { CollageChoices } from "./collage-choices.ts";
import type { PhotoPlaces } from "./other-canvas.ts";
import { textFrame } from "./text-drawing.ts";
import { asUnmovedAs, unmovedText } from "./unmoved-texts.ts";
import { lookWhereItLands, partBesidePhotos } from "./unreadable-texts.ts";

/** Texts that photos came under, as they were beside them. */
const uncovered = new WeakMap<CollageText, CollageText>();

const isBesidePhotos = (text: CollageText, { size }: CollageChoices, { placements, angles }: PhotoPlaces) => partBesidePhotos(textFrame(text, canvasOf(size)), placements, angles) === 1;

/**
 * The choices after photos moved, for example with another layout. A text that they came under looks as if it had been put on them, and as before once it is
 * beside them again. Not when a person chose its look: that never changes by itself.
 */
export function withCoveredTextsReadable(after: CollageChoices, before: CollageChoices, placesOf: (choices: CollageChoices) => PhotoPlaces): CollageChoices {
  const isLookNobodyChose = (text: CollageText) => !text.titleAt && (text.followsBackground || unmovedText(text)?.lookFrom !== undefined);
  if (after.photoIds.length === 0 || !after.texts.some((text) => uncovered.has(text) || isLookNobodyChose(text))) return after;
  const placesAfter = placesOf(after);
  let placesBefore: PhotoPlaces | undefined;
  const wasBeside = (id: string) => {
    const text = textsOf(before).find((one) => one.id === id);
    return text !== undefined && isBesidePhotos(text, before, (placesBefore ??= placesOf(before)));
  };
  const besides = after.texts.map((text) => uncovered.get(text) ?? text);
  const drawn = textsOf({ ...after, texts: besides });
  const texts = after.texts.map((text, i) => {
    const beside = besides[i]!;
    if (beside === text && !isLookNobodyChose(text)) return text;
    if (isBesidePhotos(drawn[i]!, after, placesAfter)) return beside;
    if (beside === text && !wasBeside(text.id)) return text;
    const look = lookWhereItLands(unmovedText(beside)?.lookFrom ?? drawn[i]!, false, after.background);
    if (isSame([text.color, text.backing, text.followsBackground], [look.color, look.backing, undefined])) return text;
    const covered = asUnmovedAs(beside, changeText([beside], beside.id, look)[0]!);
    uncovered.set(covered, beside);
    return covered;
  });
  return texts.every((text, i) => text === after.texts[i]) ? after : { ...after, texts };
}
